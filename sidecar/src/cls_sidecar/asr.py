"""Speech-to-text with word-level timestamps: Parakeet TDT 0.6B v3 via onnx-asr, or whisper.cpp (asr_whisper.py).

onnx-asr handles at most ~20-30 s per call, so long audio is cut at its quietest
points into chunks of <= MAX_CHUNK_S, each chunk is transcribed with token
timestamps, and tokens are merged into words with absolute times.

Either way the words are set right by the sound at the end (word_times.py).

Run:  uv run python -m cls_sidecar.asr path\\to\\audio_16k.wav [--out words.json] [--cpu] [--engine whisper]
"""

from __future__ import annotations

import argparse
import json
import re
import os
import subprocess
import sys
import time
import wave
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np

import cls_sidecar  # noqa: F401  (sets cache locations before model downloads)
from cls_sidecar.paths import MODELS_DIR
from cls_sidecar.word_times import settle

MODEL_NAME = "nemo-parakeet-tdt-0.6b-v3"
MODEL_REPO = "istupakov/parakeet-tdt-0.6b-v3-onnx"
COMMON_FILES = ["config.json", "vocab.txt"]
MODEL_FILES = {
    None: ["encoder-model.onnx", "encoder-model.onnx.data", "decoder_joint-model.onnx"],  # fp32, ~2.5 GB
    "int8": ["encoder-model.int8.onnx", "decoder_joint-model.int8.onnx"],  # ~0.65 GB
}
# Plain files, not the Hugging Face cache: ONNX Runtime >= 1.31 rejects a model whose external
# weights (.onnx.data) resolve outside the model's own folder, which the HF cache's blob links do.
MODEL_DIR = MODELS_DIR / "parakeet-tdt-0.6b-v3-onnx"
SAMPLE_RATE = 16_000
MAX_CHUNK_S = 24.0  # stay under the model's comfortable window
MIN_CHUNK_S = 12.0  # don't search for a cut before this point
FRAME_S = 0.02  # energy frame for finding quiet cut points


@dataclass
class Word:
    text: str
    start: float  # seconds from the start of the file
    end: float


def _resample_audio(audio: np.ndarray, orig_sr: int, target_sr: int) -> np.ndarray:
    """Resample 1D float32 audio from orig_sr to target_sr with an anti-aliased Hann-sinc low-pass filter."""
    if orig_sr == target_sr or len(audio) == 0:
        return audio.astype(np.float32, copy=False)
    x = audio.astype(np.float64, copy=False)
    if orig_sr > target_sr:
        cutoff = 0.45 * (target_sr / orig_sr)
        taps = 65
        n = np.arange(taps, dtype=np.float64) - (taps - 1) / 2.0
        # sin(2*pi*c*n) / (pi*n) == 2c * sinc(2c*n), and np.sinc handles n == 0 itself (np.where evaluated the
        # division at n == 0 too and warned "divide by zero").
        sinc = 2.0 * cutoff * np.sinc(2.0 * cutoff * n)
        win = 0.5 - 0.5 * np.cos(2.0 * np.pi * np.arange(taps, dtype=np.float64) / (taps - 1))
        kernel = sinc * win
        kernel /= np.sum(kernel)
        x = np.convolve(x, kernel, mode="same")
    if orig_sr > target_sr and orig_sr % target_sr == 0:
        return x[:: orig_sr // target_sr].astype(np.float32)
    out_len = max(1, int(round(len(x) * target_sr / orig_sr)))
    pos = np.linspace(0.0, max(0, len(x) - 1), out_len, dtype=np.float64)
    return np.interp(pos, np.arange(len(x), dtype=np.float64), x).astype(np.float32)


def read_wav_mono16k(path: Path) -> np.ndarray:
    """Read an uncompressed PCM WAV (8/16/32-bit, any channel count or rate) as 16 kHz mono float32 in [-1, 1]."""
    with wave.open(str(path), "rb") as wf:
        if wf.getcomptype() != "NONE":
            raise ValueError(f"{path} must be uncompressed PCM WAV (got compression={wf.getcomptype()!r})")
        sr = wf.getframerate()
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        raw = wf.readframes(wf.getnframes())
    if sw == 2:
        audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    elif sw == 4:
        audio = np.frombuffer(raw, dtype=np.int32).astype(np.float32) / 2147483648.0
    elif sw == 1:
        audio = (np.frombuffer(raw, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    else:
        raise ValueError(f"{path} has unsupported PCM sample width {sw} bytes (expected 1, 2, or 4)")
    if ch > 1:
        audio = audio.reshape(-1, ch).mean(axis=1).astype(np.float32)
    return _resample_audio(audio, sr, SAMPLE_RATE)


def find_cuts(audio: np.ndarray) -> list[int]:
    """Sample indices where to cut so every chunk is <= MAX_CHUNK_S, preferring the quietest 20 ms."""
    frame = int(FRAME_S * SAMPLE_RATE)
    n_frames = len(audio) // frame
    rms = np.sqrt(np.mean(audio[: n_frames * frame].reshape(n_frames, frame) ** 2, axis=1))
    cuts, start = [0], 0
    max_len, min_len = int(MAX_CHUNK_S / FRAME_S), int(MIN_CHUNK_S / FRAME_S)
    while n_frames - start > max_len:
        window = rms[start + min_len : start + max_len]
        quietest = start + min_len + int(np.argmin(window))
        cuts.append(quietest * frame)
        start = quietest
    cuts.append(len(audio))
    return cuts


# The recogniser writes a spoken number without the space before it ("set the count to10"). After an everyday word that
# is always two words; names such as mp4, utf8 or Python3 are left alone because they are not in this list.
_WORDS_BEFORE_NUMBERS = frozenset(
    "a about above add after all and are around as at be been before below but by chapter count counts do does down episode equals every "
    "exactly for from get gets go goes had has have here hits hit if in into is it its just last least less level like line lines make "
    "makes maybe minus month more most nearly need next no not now number of off on one only or out over page part past plus reach "
    "reaches roughly runs run row say says season set step steps subtract than that the them then these they this those through till "
    "times to total under until up was were when with within you".split()
)


def tokens_to_words(tokens: list[str], times: list[float], offset: float, chunk_end: float) -> list[Word]:
    """Merge SentencePiece-style tokens into words. A token that starts with a space begins a new word."""
    words: list[Word] = []
    for i, (tok, t) in enumerate(zip(tokens, times)):
        begins_word = tok.startswith((" ", "▁")) or not words
        if not begins_word and tok[:1].isdigit() and words[-1].text.lower().strip("'\"(") in _WORDS_BEFORE_NUMBERS:
            begins_word = True
        piece = tok.replace("▁", " ")
        if begins_word:
            text = piece.strip()
            if not text:
                continue
            words.append(Word(text, offset + t, offset + t))
        else:
            words[-1].text += piece
        # A word ends where the next token starts (or the chunk ends).
        nxt = times[i + 1] if i + 1 < len(times) else chunk_end - offset
        words[-1].end = max(words[-1].start, offset + nxt)
    # Cap absurdly long "ends" that swallow a pause: words rarely exceed 1.2 s.
    for w in words:
        w.end = min(w.end, w.start + 1.2)
    # The model's vocabulary has no plus sign: "C<unk>" is C++. Any other unknown piece is left out.
    for w in words:
        if "<unk>" in w.text:
            w.text = re.sub(r"\bC(<unk>)+", "C++", w.text).replace("<unk>", "").strip()
    return [w for w in words if w.text]


class ModelMissingError(RuntimeError):
    """Raised when Parakeet weights are absent and silent auto-downloading is disabled."""

    code = "MODEL_MISSING"
    pack_id = "speech"

    def __init__(self, message: str, missing_files: list[str] | None = None) -> None:
        super().__init__(message)
        self.missing_files = missing_files or []


def _is_truthy_env(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in ("1", "true", "yes", "on")


def auto_download_allowed(explicit: bool | None = None) -> bool:
    """Return True only when silent/CLI Hugging Face downloads are permitted."""
    if explicit is not None:
        return explicit
    return not any(
        _is_truthy_env(k)
        for k in ("CLS_NO_AUTO_DOWNLOAD", "CLS_OFFLINE", "HF_HUB_OFFLINE", "CLS_PACKAGED")
    )


def has_local_model(quantization: str | None = None) -> bool:
    files = COMMON_FILES + MODEL_FILES[quantization]
    return all((MODEL_DIR / f).is_file() for f in files)


def ensure_model(quantization: str | None = None, *, allow_download: bool | None = None) -> Path:
    """Return MODEL_DIR when present locally, or fail fast unless explicit downloads are permitted."""
    files = COMMON_FILES + MODEL_FILES[quantization]
    missing = [f for f in files if not (MODEL_DIR / f).is_file()]
    if not missing:
        return MODEL_DIR
    if not auto_download_allowed(allow_download):
        variant = "int8 (~640 MB)" if quantization == "int8" else "fp32 (~2.5 GB)"
        raise ModelMissingError(
            f"Speech-to-Text model weights ({MODEL_NAME} {variant}) are not installed in {MODEL_DIR}. "
            "Install the Speech-to-Text pack first instead of downloading silently.",
            missing_files=missing,
        )
    from huggingface_hub import snapshot_download

    snapshot_download(MODEL_REPO, local_dir=MODEL_DIR, allow_patterns=files)
    return MODEL_DIR


def is_force_cpu() -> bool:
    """True when CLS_FORCE_CPU=1 simulates a CPU-only laptop."""
    return os.environ.get("CLS_FORCE_CPU", "").strip().lower() in ("1", "true", "yes")


def _has_nvidia_gpu() -> bool:
    if is_force_cpu() or os.environ.get("CUDA_VISIBLE_DEVICES", "").strip() == "-1":
        return False
    try:
        r = subprocess.run(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"], capture_output=True, text=True, timeout=3)
        return r.returncode == 0 and bool(r.stdout.strip())
    except Exception:
        return False


def resolve_device(use_gpu: bool | None = None, quantization: str | None = None) -> tuple[bool, str | None, str]:
    """Choose GPU vs CPU and quantization automatically unless explicitly overridden.
    Pass quantization='fp32' to force fp32, 'int8' for int8, or None for auto (fp32 on GPU, int8 on CPU).
    """
    import onnxruntime as ort

    explicit_fp32 = quantization == "fp32"
    explicit_q = None if explicit_fp32 else quantization
    if is_force_cpu() or use_gpu is False:
        q = None if explicit_fp32 else (explicit_q or "int8")
        return False, q, ("cpu-int8" if q == "int8" else "cpu-fp32")
    has_cuda = "CUDAExecutionProvider" in ort.get_available_providers() and _has_nvidia_gpu()
    if has_cuda:
        return True, explicit_q, ("gpu-int8" if explicit_q == "int8" else "gpu-fp32")
    # CPU-only laptop: automatically select the ~4x smaller int8 model unless --fp32 was requested.
    q = None if explicit_fp32 else (explicit_q or "int8")
    return False, q, ("cpu-int8" if q == "int8" else "cpu-fp32")


def load_model(use_gpu: bool | None = None, quantization: str | None = None, *, allow_download: bool | None = None):
    import onnx_asr
    import onnxruntime as ort

    want_gpu, eff_quant, device = resolve_device(use_gpu, quantization)
    if eff_quant is None and not has_local_model(None) and has_local_model("int8"):
        eff_quant = "int8"
        device = "gpu-int8" if want_gpu else "cpu-int8"
    model_dir = ensure_model(eff_quant, allow_download=allow_download)
    if want_gpu:
        try:
            if hasattr(ort, "preload_dlls"):
                ort.preload_dlls()
            # Grow the GPU memory pool only as needed instead of in doubling chunks.
            providers: list = [("CUDAExecutionProvider", {"arena_extend_strategy": "kSameAsRequested"}), "CPUExecutionProvider"]
            model = onnx_asr.load_model(MODEL_NAME, model_dir, quantization=eff_quant, providers=providers)
            return model.with_timestamps(), [p if isinstance(p, str) else p[0] for p in providers], eff_quant, device
        except Exception as exc:
            print(f"[asr] CUDA load failed ({exc}); falling back to CPU int8", file=sys.stderr)
            eff_quant = eff_quant or "int8"
            device = "cpu-int8" if eff_quant == "int8" else "cpu-fp32"
            model_dir = ensure_model(eff_quant, allow_download=allow_download)
    providers = ["CPUExecutionProvider"]
    model = onnx_asr.load_model(MODEL_NAME, model_dir, quantization=eff_quant, providers=providers)
    return model.with_timestamps(), providers, eff_quant, device


def transcribe(
    path: Path,
    use_gpu: bool | None = None,
    quantization: str | None = None,
    *,
    script: list[dict] | str | None = None,
    ocr: list[dict] | None = None,
    project_dir: Path | None = None,
    allow_download: bool | None = None,
    engine: str = "parakeet",
    whisper_cli: str | None = None,
    whisper_model: str | None = None,
) -> dict:
    audio = read_wav_mono16k(path)
    if len(audio) == 0:
        return {
            "model": MODEL_NAME if engine == "parakeet" else "whisper.cpp", "device": "none", "quantization": quantization or "fp32", "providers": [],
            "audio_seconds": 0.0, "chunks": 0, "inference_seconds": 0.0,
            "real_time_factor": 0.0, "text": "", "words": [],
        }
    if engine == "whisper":
        from cls_sidecar.asr_whisper import transcribe_whisper

        return _with_names(transcribe_whisper(path, audio, use_gpu=use_gpu, cli=whisper_cli, model=whisper_model), script, ocr, project_dir)
    model, providers, eff_quant, device = load_model(use_gpu, quantization, allow_download=allow_download)
    cuts = find_cuts(audio)
    words: list[Word] = []
    t0 = time.perf_counter()
    for a, b in zip(cuts[:-1], cuts[1:]):
        result = model.recognize(audio[a:b], sample_rate=SAMPLE_RATE)
        words += tokens_to_words(list(result.tokens), list(result.timestamps), a / SAMPLE_RATE, b / SAMPLE_RATE)
        print(f"[asr] Parakeet: {round(100 * b / len(audio))} %", file=sys.stderr, flush=True)
    elapsed = time.perf_counter() - t0
    duration = len(audio) / SAMPLE_RATE
    settle(words, audio, SAMPLE_RATE)
    out = {
        "model": MODEL_NAME,
        "device": device,
        "quantization": eff_quant or "fp32",
        "providers": providers,
        "audio_seconds": round(duration, 2),
        "chunks": len(cuts) - 1,
        "inference_seconds": round(elapsed, 2),
        "real_time_factor": round(elapsed / duration, 3),
        "text": " ".join(w.text for w in words),
        "words": [asdict(w) | {"start": round(w.start, 3), "end": round(w.end, 3)} for w in words],
    }
    return _with_names(out, script, ocr, project_dir)


def _with_names(out: dict, script: list[dict] | str | None, ocr: list[dict] | None, project_dir: Path | None) -> dict:
    """Names and technical words as they are written on the screen or in the script."""
    if script is None and ocr is None and project_dir is None:
        return out
    from cls_sidecar.vocab import restore_asr_result

    return restore_asr_result(out, script=script, ocr=ocr, project_dir=project_dir)


def peak_commit_gb() -> float | None:
    """Peak committed (private) memory of this process: what pushes Windows to grow its pagefile."""
    import psutil

    info = psutil.Process().memory_info()
    peak = getattr(info, "peak_pagefile", None) or getattr(info, "peak_wset", None)
    return round(peak / 1024**3, 2) if peak else None


def _emit_cli_error(exc: BaseException) -> None:
    payload = {
        "code": getattr(exc, "code", type(exc).__name__),
        "packId": getattr(exc, "pack_id", None),
        "message": str(exc).strip() or type(exc).__name__,
    }
    print(f"CLS_ERROR_JSON:{json.dumps(payload, ensure_ascii=False)}", file=sys.stderr)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("wav", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--cpu", action="store_true", help="force CPU inference (defaults to int8)")
    ap.add_argument("--gpu", action="store_true", help="prefer CUDA GPU inference")
    ap.add_argument("--int8", action="store_true", help="use the int8-quantized model (~4x smaller)")
    ap.add_argument("--fp32", action="store_true", help="force the fp32 model even on CPU")
    ap.add_argument("--no-download", action="store_true", help="refuse downloading missing weights from Hugging Face")
    ap.add_argument("--engine", choices=["parakeet", "whisper"], default=os.environ.get("CLS_ASR_ENGINE", "parakeet") or "parakeet")
    ap.add_argument("--whisper-cli", help="whisper-cli of whisper.cpp, or the folder it is in")
    ap.add_argument("--whisper-model", help="a ggml-*.bin model file (default: the best one next to the program)")
    args = ap.parse_args()
    use_gpu: bool | None = False if args.cpu else (True if args.gpu else None)
    quant: str | None = "int8" if args.int8 else ("fp32" if args.fp32 else None)
    proj_dir = args.out.parent if args.out else (args.wav.parent.parent if args.wav.parent.name in ("media", "analysis") else None)
    allow_dl = False if args.no_download else None
    try:
        result = transcribe(args.wav, use_gpu=use_gpu, quantization=quant, project_dir=proj_dir, allow_download=allow_dl, engine=args.engine, whisper_cli=args.whisper_cli, whisper_model=args.whisper_model)
    except Exception as exc:
        if _is_truthy_env("CLS_DEBUG_TRACEBACK"):
            raise
        _emit_cli_error(exc)
        sys.exit(2)
    result["peak_commit_gb"] = peak_commit_gb()
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding="utf-8")
    summary = {k: v for k, v in result.items() if k != "words"}
    print(json.dumps(summary, indent=1, ensure_ascii=False))
    print("first words:", result["words"][:8])


if __name__ == "__main__":
    main()

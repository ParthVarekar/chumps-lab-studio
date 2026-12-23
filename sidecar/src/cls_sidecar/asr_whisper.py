"""Speech-to-text with whisper.cpp, next to Parakeet: the program and OpenAI's models are both under the MIT licence.

Nothing is installed or downloaded here. It uses a whisper.cpp that is on the computer already: `whisper-cli` and a model file
(`ggml-*.bin`), named in the settings, in CLS_WHISPER_CLI and CLS_WHISPER_MODEL, or in <models folder>/whisper.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path

import numpy as np

from cls_sidecar.paths import MODELS_DIR
from cls_sidecar.word_times import settle, silences

# Best first. A model that only knows English is better at it than a larger one of the next smaller kind.
ORDER = ["large-v3-turbo", "large-v3", "large-v2", "large-v1", "medium.en", "medium", "small.en", "small", "base.en", "base", "tiny.en", "tiny"]
# The models for which whisper.cpp knows which of their attention heads follow the sound.
ALIGNED = {name: name.replace("large-v3-turbo", "large.v3.turbo").replace("large-v", "large.v") for name in ORDER}
NOT_SPEECH = re.compile(r"^\W*(\[[^\]]*\]|\([^)]*\)|♪.*♪?|\*[^*]*\*)\W*$")
WHERE = (
    "whisper.cpp: github.com/ggml-org/whisper.cpp/releases (whisper-bin-x64.zip). "
    "A model: huggingface.co/ggerganov/whisper.cpp, for example ggml-large-v3-turbo.bin."
)


class WhisperMissingError(RuntimeError):
    """The program or a model file is not where it was said to be."""

    code = "WHISPER_MISSING"
    pack_id = None


def model_name(file: Path) -> str:
    """ggml-large-v3-q5_0.bin → large-v3"""
    return re.sub(r"-q\d\w*$", "", file.stem.removeprefix("ggml-"))


def _models(folder: Path) -> list[Path]:
    # (whisper.cpp comes with tiny test models that know nothing.)
    found = [f for f in folder.glob("ggml-*.bin") if "for-tests" not in f.name and f.stat().st_size > 20_000_000]
    rank = {n: i for i, n in enumerate(ORDER)}
    return sorted(found, key=lambda f: (rank.get(model_name(f), 99), "-q" in f.stem))


def find_whisper(cli: str | None = None, model: str | None = None) -> tuple[Path, Path]:
    """The program and the model to use. `cli` may be the program or the folder it is in."""
    name = "whisper-cli.exe" if os.name == "nt" else "whisper-cli"
    wanted = (cli or os.environ.get("CLS_WHISPER_CLI", "")).strip().strip('"')
    program: Path | None = None
    if wanted:
        base = Path(wanted)
        options = [base] if base.is_file() else [base / name, base / "Release" / name, base / "bin" / name, base / "build" / "bin" / "Release" / name]
        program = next((p for p in options if p.is_file()), None)
        if program is None:
            raise WhisperMissingError(f"There is no {name} in {wanted}. {WHERE}")
    else:
        own = MODELS_DIR / "whisper"
        program = next((p for p in (own / name, own / "Release" / name) if p.is_file()), None)
        if program is None and (found := shutil.which("whisper-cli")):
            program = Path(found)
        if program is None:
            raise WhisperMissingError(f"whisper.cpp was not found. Name its folder in the settings, or put it into {own}. {WHERE}")
    wanted = (model or os.environ.get("CLS_WHISPER_MODEL", "")).strip().strip('"')
    if wanted:
        file = Path(wanted)
        if not file.is_file():
            raise WhisperMissingError(f"The Whisper model {wanted} does not exist. {WHERE}")
        return program, file
    for folder in (program.parent, program.parent / "models", program.parent.parent / "models", MODELS_DIR / "whisper"):
        if folder.is_dir() and (files := _models(folder)):
            return program, files[0]
    raise WhisperMissingError(f"whisper.cpp is there ({program}), but no model file (ggml-*.bin) beside it. {WHERE}")


def read_result(data: dict, late: float, audio: np.ndarray | None = None, rate: int = 16_000) -> list:
    """The words in what `whisper-cli --output-json-full` wrote."""
    from cls_sidecar.asr import Word

    still = (silences(audio, rate) or []) if audio is not None else []
    words: list[Word] = []
    said: list[str] = []
    for seg in data.get("transcription", []):
        text = seg.get("text", "").strip()
        a, b = seg["offsets"]["from"] / 1000, seg["offsets"]["to"] / 1000
        if not text or NOT_SPEECH.match(text):
            continue
        # Where nobody speaks, Whisper likes to hear a goodbye; and once it repeats itself, it goes on doing so.
        quiet = sum(max(0.0, min(b, s[1]) - max(a, s[0])) for s in still)
        if b - a > 0.3 and quiet > (b - a) * 0.95:
            continue
        said.append(text.lower())
        if len(said) >= 4 and len(set(said[-4:])) == 1:
            continue
        spelled = text.split()  # letters outside of English can be spread over several tokens, so words are read from the text
        parts: list[list] = []
        for tok in seg.get("tokens", []):
            t = tok["text"]
            if t.startswith("[_") or t.startswith("<|") or not t.strip():
                continue
            at = tok["t_dtw"] / 100 if tok.get("t_dtw", -1) >= 0 else tok["offsets"]["from"] / 1000 + late
            if t.startswith(" ") or not parts:
                parts.append([t.strip(), at, tok["offsets"]["to"] / 1000])
            else:
                parts[-1][0] += t
                parts[-1][2] = tok["offsets"]["to"] / 1000
        if len(parts) == len(spelled):
            for p, s in zip(parts, spelled):
                p[0] = s
        for t, start, stop in parts:
            # A lone sign belongs to the word before it.
            if words and not any(c.isalnum() for c in t):
                words[-1].text += t
                continue
            start = max(start, words[-1].start + 0.02) if words else start
            words.append(Word(t, start, max(stop, start + 0.02)))
    for w, nxt in zip(words, words[1:]):
        w.end = min(w.end if w.end > w.start else nxt.start, nxt.start)
    return words


def transcribe_whisper(path: Path, audio: np.ndarray, *, use_gpu: bool | None = None, cli: str | None = None, model: str | None = None) -> dict:
    program, weights = find_whisper(cli, model)
    name, rate = model_name(weights), 16_000
    aligned, late = ALIGNED.get(name), 0.06 if name.startswith("large") else 0.09
    with tempfile.TemporaryDirectory(prefix="cls-whisper-") as tmp:
        # The program reads 16 kHz mono; what we were given may be anything.
        wav, out = Path(tmp) / "voice.wav", Path(tmp) / "words"
        with wave.open(str(wav), "wb") as f:
            f.setnchannels(1)
            f.setsampwidth(2)
            f.setframerate(rate)
            f.writeframes((np.clip(audio, -1, 1) * 32767).astype(np.int16).tobytes())
        args = [str(program), "-m", str(weights), "-f", str(wav), "-t", str(max(2, min(8, (os.cpu_count() or 4) // 2))), "-l", "en" if name.endswith(".en") else "auto", "-ojf", "-of", str(out), "-pp", "-sns"]
        if aligned:
            args += ["-dtw", aligned, "-nfa"]
        if use_gpu is False:
            args.append("-ng")
        t0, tail = time.perf_counter(), []
        flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        with subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace", creationflags=flags) as p:
            for line in p.stderr or []:
                tail = [*tail[-12:], line.strip()]
                if m := re.search(r"progress = +(\d+)%", line):
                    print(f"[asr] Whisper: {m.group(1)} %", file=sys.stderr, flush=True)
        done = out.with_suffix(".json")
        if p.returncode != 0 or not done.is_file():
            raise RuntimeError(f"whisper.cpp stopped with code {p.returncode}: {' | '.join(tail[-4:])[:600]}")
        data = json.loads(done.read_text(encoding="utf-8", errors="replace"))
        elapsed = time.perf_counter() - t0
    info, seconds = data.get("systeminfo", ""), len(audio) / rate
    gpu = use_gpu is not False and bool(re.search(r"\b(CUDA|VULKAN|METAL)\b[^|]*= 1", info, re.I) or any("using " in x.lower() and "backend" in x.lower() and "cpu" not in x.lower() for x in tail))
    words = settle(read_result(data, late, audio, rate), audio, rate, late)
    return {
        "model": f"whisper.cpp {name}",
        "language": data.get("result", {}).get("language"),
        "device": "gpu" if gpu else "cpu",
        "quantization": m.group(1) if (m := re.search(r"-(q\d\w*)$", weights.stem)) else "fp16",
        "providers": [],
        "audio_seconds": round(seconds, 2),
        "chunks": len(data.get("transcription", [])),
        "inference_seconds": round(elapsed, 2),
        "real_time_factor": round(elapsed / seconds, 3) if seconds else 0.0,
        "text": " ".join(w.text for w in words),
        "words": [{"text": w.text, "start": round(w.start, 3), "end": round(w.end, 3)} for w in words],
    }

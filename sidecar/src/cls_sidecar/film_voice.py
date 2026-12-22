r"""Narration for a film plan: one WAV per line (local Kokoro TTS) and a time for every word of the script.

The film compiler lands type, camera moves and sounds on spoken words, so the timings must follow the *script*: the
line is transcribed (Parakeet, local) and its words are aligned to the script's words; words the recogniser wrote
differently ("LUFS" / "loofs") take their time from their neighbours.

    python -m cls_sidecar.film_voice lines.json out_dir [--voice af_heart] [--speed 1.06] [--jobs 3]

lines.json: {"voice": "...", "speed": 1.06, "lines": [{"id": "h1", "say": "An AI edited this video.", "spoken": "optional phonetic text"}]}
Writes out_dir/<id>-<hash>.wav and out_dir/voice.json. A line whose text, voice and speed did not change is reused.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import wave
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

VERSION = "4"


def trim(audio: np.ndarray, sr: int, thresh_db: float = -44.0, pad_s: float = 0.03) -> np.ndarray:
    """Cut leading and trailing silence, keeping a short natural pad."""
    win = max(1, int(sr * 0.01))
    env = np.sqrt(np.convolve(audio.astype(np.float64) ** 2, np.ones(win) / win, mode="same"))
    loud = np.where(env > 10 ** (thresh_db / 20))[0]
    if len(loud) == 0:
        return audio
    return audio[max(0, loud[0] - int(pad_s * sr)) : min(len(audio), loud[-1] + int(pad_s * 2.5 * sr))]


def polish(audio: np.ndarray, sr: int, rms_db: float = -19.0, peak_db: float = -1.5) -> np.ndarray:
    """A little presence, the same speech level on every line, and a soft ceiling instead of clipped peaks."""
    x = np.asarray(audio, dtype=np.float64)
    spec, freq = np.fft.rfft(x), np.fft.rfftfreq(len(x), 1 / sr)
    shape = 1.0 / (1.0 + (75.0 / np.maximum(freq, 1.0)) ** 4)  # rumble out
    shape *= 1.0 + 0.22 * np.exp(-(((np.log2(np.maximum(freq, 1.0) / 3600.0)) / 0.8) ** 2))  # clarity
    shape *= 1.0 - 0.14 * np.exp(-(((np.log2(np.maximum(freq, 1.0) / 260.0)) / 0.7) ** 2))  # less mud
    x = np.fft.irfft(spec * shape, len(x))
    voiced = x[np.abs(x) > 1e-3]
    rms = float(np.sqrt(np.mean(voiced**2))) if len(voiced) else 1e-3
    ceil = 10 ** (peak_db / 20)
    return (np.tanh(x * (10 ** (rms_db / 20) / max(rms, 1e-6)) / ceil) * ceil).astype(np.float32)


def write_wav(path: Path, audio: np.ndarray, sr: int) -> None:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((np.clip(audio, -1, 1) * 32767).astype(np.int16).tobytes())


def loudness(path: Path, per_second: int = 30) -> list[float]:
    """How loud the voice is, `per_second` values a second from 0 to 1 (drives drawn waveforms)."""
    with wave.open(str(path)) as w:
        sr, x = w.getframerate(), np.frombuffer(w.readframes(w.getnframes()), np.int16) / 32768
    hop = sr // per_second
    rms = np.array([np.sqrt(np.mean(x[i : i + hop] ** 2)) for i in range(0, max(1, len(x) - hop // 2), hop)])
    return [round(float(min(1.0, v / max(1e-6, np.percentile(rms, 96)))), 3) for v in rms]


def norm(word: str) -> str:
    return re.sub(r"[^a-z0-9]", "", word.lower())


_NUM = {"zero": "0", "one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9", "ten": "10"}


def _alike(a: str, b: str) -> float:
    a, b = _NUM.get(a, a), _NUM.get(b, b)
    if a == b:
        return 2.0
    if a and b and (a.startswith(b) or b.startswith(a)):
        return 1.2
    same = len(set(a) & set(b)) / max(1, len(set(a) | set(b)))
    return 0.6 if same > 0.6 else -0.8


def align(script: list[str], heard: list[dict], duration: float) -> list[dict]:
    """A start and end for every script word: match against the recogniser's words, fill the gaps between matches."""
    s, h = [norm(w) for w in script], [norm(w["text"]) for w in heard]
    n, m = len(s), len(h)
    score = np.zeros((n + 1, m + 1))
    score[:, 0], score[0, :] = -0.5 * np.arange(n + 1), -0.5 * np.arange(m + 1)
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            score[i, j] = max(score[i - 1, j - 1] + _alike(s[i - 1], h[j - 1]), score[i - 1, j] - 0.5, score[i, j - 1] - 0.5)
    hit: dict[int, int] = {}
    i, j = n, m
    while i > 0 and j > 0:
        gain = _alike(s[i - 1], h[j - 1])
        if abs(score[i, j] - (score[i - 1, j - 1] + gain)) < 1e-9:
            if gain > 0:
                hit[i - 1] = j - 1
            i, j = i - 1, j - 1
        elif abs(score[i, j] - (score[i - 1, j] - 0.5)) < 1e-9:
            i -= 1
        else:
            j -= 1
    out: list[dict] = [{"text": w, "start": None, "end": None} for w in script]
    for a, b in hit.items():
        out[a]["start"], out[a]["end"] = heard[b]["start"], heard[b]["end"]
    k = 0
    while k < n:
        if out[k]["start"] is not None:
            k += 1
            continue
        e = k
        while e < n and out[e]["start"] is None:
            e += 1
        t0 = out[k - 1]["end"] if k else 0.0
        t1 = out[e]["start"] if e < n else duration
        weight = [max(1, len(norm(out[q]["text"]))) for q in range(k, e)]
        acc = 0.0
        for q, w in zip(range(k, e), weight):
            out[q]["start"] = round(t0 + (t1 - t0) * acc / sum(weight), 3)
            acc += w
            out[q]["end"] = round(t0 + (t1 - t0) * acc / sum(weight), 3)
        k = e
    return out


_TTS = None


def _speak(job: tuple[str, str, str, float, str]) -> tuple[str, float]:
    global _TTS
    lid, text, voice, speed, out = job
    if _TTS is None:
        os.environ.setdefault("ONNX_PROVIDER", "CPUExecutionProvider")
        from kokoro_onnx import Kokoro

        from .tts import KOKORO_DIR

        _TTS = Kokoro(str(KOKORO_DIR / "kokoro-v1.0.onnx"), str(KOKORO_DIR / "voices-v1.0.bin"))
    audio, sr = _TTS.create(text, voice=voice, speed=speed, lang="en-us")
    audio = polish(trim(np.asarray(audio, dtype=np.float32), sr), sr)
    write_wav(Path(out), audio, sr)
    return lid, len(audio) / sr


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("lines")
    ap.add_argument("out")
    ap.add_argument("--voice")
    ap.add_argument("--speed", type=float)
    ap.add_argument("--jobs", type=int, default=3)
    a = ap.parse_args()
    spec = json.loads(Path(a.lines).read_text(encoding="utf-8"))
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    index = out / "voice.json"
    old = json.loads(index.read_text(encoding="utf-8")).get("lines", {}) if index.exists() else {}
    done = {Path(v["file"]).stem.rsplit("-", 1)[-1]: v for v in old.values()}
    jobs, lines = [], {}
    for l in spec["lines"]:
        voice, speed = l.get("voice") or a.voice or spec.get("voice", "af_heart"), l.get("speed") or a.speed or spec.get("speed", 1.06)
        spoken = l.get("spoken") or l["say"]
        key = hashlib.sha256(json.dumps([VERSION, spoken, l["say"], voice, speed]).encode()).hexdigest()[:10]
        name = f"{l['id']}-{key}.wav"
        prev = done.get(key)  # the same words in the same voice, whatever the line was called
        if prev and prev.get("words") and (out / prev["file"]).exists():
            lines[l["id"]] = prev
            continue
        lines[l["id"]] = {"file": name, "say": l["say"], "duration": 0.0, "words": []}
        jobs.append((l["id"], spoken, voice, float(speed), str(out / name)))
    if jobs:
        with ProcessPoolExecutor(max_workers=max(1, min(a.jobs, len(jobs)))) as pool:
            for lid, dur in pool.map(_speak, jobs):
                lines[lid]["duration"] = round(dur, 3)
        from .asr import transcribe

        for lid, *_ in jobs:
            heard = transcribe(out / lines[lid]["file"], use_gpu=False)["words"]
            lines[lid]["words"] = align(lines[lid]["say"].split(), heard, lines[lid]["duration"])
            print(f"{lid}: {lines[lid]['duration']:.2f}s  {' '.join(w['text'] for w in heard)[:90]}", flush=True)
    for line in lines.values():
        line.setdefault("levels", loudness(out / line["file"]))
    index.write_text(json.dumps({"lines": lines}, indent=1, ensure_ascii=False), encoding="utf-8")
    total = sum(v["duration"] for v in lines.values())
    print(f"{len(jobs)} new of {len(lines)} lines, {total:.1f} s of speech -> {index}")


if __name__ == "__main__":
    sys.exit(main())

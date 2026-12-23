"""How close are word times to the sound, and how many words are right? For each speech engine, on speech whose times are known.

    .venv/Scripts/python.exe tests/measure_word_times.py D:/ChumpsLabStudio/tmp/word-times [--engine whisper --whisper-model …]

Phrases of a synthetic voice (Kokoro, from the creator pack) are trimmed and put at known times, 0.12 to 0.8 s apart, over room noise
and hum. The first word of each phrase must begin where the phrase was put, the last one must end where it ends.
"""

import argparse
import difflib
import json
import os
import re
import sys
import wave
from pathlib import Path

import numpy as np

import cls_sidecar  # noqa: F401
from cls_sidecar.asr import transcribe

PHRASES = """Loops repeat|a block of code|until the condition|is false|Open the terminal|and type npm install|Then press enter|this takes a while|Python is easy to read|but not always fast|First we need|a new file|call it main|Now the interesting part|we send the request|and wait for the answer|If it fails|try again|three times at most|Save everything|close the window|that was the whole trick|Six fingers|on the keyboard|Pictures say more|than words can|Choose a colour|any colour you like|Function names|should be short|Check the output|it prints forty two|Great|let's move on|The browser|shows an error|because the port|is already in use|Change the number|and start it once more""".split("|")
VOICES = {"am_michael": 1.0, "af_heart": 1.12, "bm_george": 0.95}
RATE = 16_000


def make(folder: Path) -> list[Path]:
    os.environ.setdefault("ONNX_PROVIDER", "CPUExecutionProvider")
    from kokoro_onnx import Kokoro

    from cls_sidecar.tts import KOKORO_DIR

    speak, rng, files = None, np.random.default_rng(5), []
    for voice, speed in VOICES.items():
        file = folder / f"{voice}.wav"
        files.append(file)
        if file.exists():
            continue
        speak = speak or Kokoro(str(KOKORO_DIR / "kokoro-v1.0.onnx"), str(KOKORO_DIR / "voices-v1.0.bin"))
        at, parts, truth = 0.6, [], []
        for text in PHRASES:
            a, sr = speak.create(text, voice=voice, speed=speed, lang="en-us")
            a = np.interp(np.arange(0, len(a), sr / RATE), np.arange(len(a)), np.asarray(a, np.float32)).astype(np.float32)
            loud = np.sqrt((a[: len(a) // 80 * 80].reshape(-1, 80) ** 2).mean(1))
            on = np.flatnonzero(loud > loud.max() * 10 ** (-38 / 20))
            a = a[on[0] * 80 : (on[-1] + 1) * 80]
            truth.append((text, round(at, 3), round(at + len(a) / RATE, 3)))
            parts.append((at, a))
            at += len(a) / RATE + float(rng.uniform(0.12, 0.8))
        out = np.zeros(int((at + 0.5) * RATE), np.float32)
        for t, a in parts:
            out[int(t * RATE) : int(t * RATE) + len(a)] += a
        out = out / np.abs(out).max() * 0.6
        room = np.convolve(rng.normal(0, 1, len(out)), np.ones(6) / 6, "same")
        out += (room / np.abs(room).max() * 0.6 * 10 ** (-44 / 20) + 0.0012 * np.sin(2 * np.pi * 100 * np.arange(len(out)) / RATE)).astype(np.float32)
        with wave.open(str(file), "wb") as f:
            f.setnchannels(1), f.setsampwidth(2), f.setframerate(RATE)
            f.writeframes((np.clip(out, -1, 1) * 32767).astype(np.int16).tobytes())
        file.with_suffix(".json").write_text(json.dumps(truth), encoding="utf-8")
    return files


SAME = {"42": "fortytwo", "3": "three", "6": "six", "color": "colour"}
bare = lambda s: SAME.get(re.sub(r"[^a-z0-9]", "", s.lower()), re.sub(r"[^a-z0-9]", "", s.lower()))  # noqa: E731


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", type=Path)
    ap.add_argument("--engine", default="parakeet")
    ap.add_argument("--whisper-cli")
    ap.add_argument("--whisper-model")
    ap.add_argument("--cpu", action="store_true")
    o = ap.parse_args()
    o.folder.mkdir(parents=True, exist_ok=True)
    starts, ends, wrong, total, took, name = [], [], 0, 0, 0.0, ""
    for file in make(o.folder):
        truth = json.loads(file.with_suffix(".json").read_text(encoding="utf-8"))
        got = transcribe(file, use_gpu=False if o.cpu else None, engine=o.engine, whisper_cli=o.whisper_cli, whisper_model=o.whisper_model, allow_download=False)
        name, took = f"{got['model']} ({got['device']})", took + got["real_time_factor"]
        want = [(bare(w), i, j == 0, j == len(t.split()) - 1) for i, (t, _, _) in enumerate(truth) for j, w in enumerate(t.split())]
        heard = [bare(w["text"]) for w in got["words"]]
        m, hits = difflib.SequenceMatcher(None, [x[0] for x in want], heard, autojunk=False), 0
        for b in m.get_matching_blocks():
            for k in range(b.size):
                _, i, first, last = want[b.a + k]
                w = got["words"][b.b + k]
                hits += 1
                if first:
                    starts.append(w["start"] - truth[i][1])
                if last:
                    ends.append(w["end"] - truth[i][2])
        wrong, total = wrong + max(len(want), len(heard)) - hits, total + len(want)
    ms = lambda v, q: np.percentile(np.abs(v), q) * 1000  # noqa: E731
    print(f"{name}: word starts off by {ms(starts, 50):.0f} ms (90 % within {ms(starts, 90):.0f}, worst {ms(starts, 100):.0f}), ends off by {ms(ends, 50):.0f} (90 % within {ms(ends, 90):.0f}); {100 * wrong / total:.1f} % of {total} words wrong; {took / len(VOICES):.2f}x the length", file=sys.stdout)


if __name__ == "__main__":
    main()

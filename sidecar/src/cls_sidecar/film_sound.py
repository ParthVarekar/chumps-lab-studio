r"""Music and sound for a film plan, written to the picture. Everything is synthesised here, so there is no licence to clear.

    python -m cls_sidecar.film_sound music  sections.json out.wav     (sections: [{"mood","start","end"}], "duration", "voice": [[start,end],…])
    python -m cls_sidecar.film_sound sounds out_dir                   (one WAV per sound role, two takes each)

120 BPM, so a beat is exactly 0.5 s and the film's cuts (rounded to half beats) fall on the music. The bed is a soft
electronic pulse: a warm bass, muted plucks, a pad and light drums. Moods change which layers play; the harmony keeps
one key, so a chapter can start on any beat without a jolt. No bells, no risers under speech.
"""
from __future__ import annotations

import argparse
import json
import wave
from pathlib import Path

import numpy as np

SR = 48000
BEAT = 0.5
RNG = np.random.default_rng(20)


# ------------------------------------------------------------------ building blocks
def hz(midi: float) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)


def t_(sec: float) -> np.ndarray:
    return np.arange(max(1, int(sec * SR))) / SR


def env(n: int, a: float, d: float, s: float = 0.0, r: float = 0.05, hold: float | None = None) -> np.ndarray:
    """Attack, exponential decay to `s`, short release at the end (seconds)."""
    t = np.arange(n) / SR
    e = np.minimum(1.0, t / max(a, 1e-4)) * (s + (1 - s) * np.exp(-np.maximum(0.0, t - a - (hold or 0)) / max(d, 1e-3)))
    k = min(n, int(r * SR))
    if k:
        e[-k:] *= np.linspace(1, 0, k) ** 1.5
    return e


def fft_filter(x: np.ndarray, low: float | None = None, high: float | None = None, order: int = 2) -> np.ndarray:
    """Zero-phase filter: keep above `low` and below `high` (Hz)."""
    n = len(x)
    size = 1 << int(np.ceil(np.log2(n + 2048)))
    f = np.fft.rfftfreq(size, 1 / SR)
    g = np.ones_like(f)
    if low:
        g *= 1 / np.sqrt(1 + (low / np.maximum(f, 1e-3)) ** (2 * order))
    if high:
        g *= 1 / np.sqrt(1 + (f / high) ** (2 * order))
    if x.ndim == 1:
        return np.fft.irfft(np.fft.rfft(x, size) * g, size)[:n]
    return np.stack([np.fft.irfft(np.fft.rfft(x[:, c], size) * g, size)[:n] for c in range(x.shape[1])], axis=1)


def saw(freq: float, sec: float, phase: float = 0.0, harmonics: int = 24, tilt: float = 1.0) -> np.ndarray:
    """Band-limited saw with a gentle roll-off (`tilt` > 1 is darker)."""
    t = t_(sec)
    out = np.zeros_like(t)
    for k in range(1, harmonics + 1):
        if freq * k > 15000:
            break
        out += np.sin(2 * np.pi * freq * k * t + phase * k) / k**tilt
    return out


def pluck(note: float, sec: float = 0.5, bright: float = 1.0) -> np.ndarray:
    """A muted electric pluck: every partial fades faster than the one below it."""
    t = t_(sec)
    f = hz(note)
    out = np.zeros_like(t)
    for k in range(1, 12):
        if f * k > 12000:
            break
        out += np.sin(2 * np.pi * f * k * t) * (bright ** (k - 1)) / k**1.25 * np.exp(-t * (5.0 + 5.5 * k))
    return out * np.minimum(1, t / 0.002)


def stereo(x: np.ndarray, pan: float = 0.0) -> np.ndarray:
    a = (pan + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)], axis=1) * np.sqrt(2)


def room(x: np.ndarray, sec: float = 1.1, mix: float = 0.2, dark: float = 4200, seed: int = 1) -> np.ndarray:
    """A short, dark, wide room made of decaying noise."""
    rng = np.random.default_rng(seed)
    n = int(sec * SR)
    ir = rng.standard_normal((n, 2)) * np.exp(-np.arange(n) / SR * 5.2 / sec)[:, None]
    ir[: int(0.006 * SR)] = 0
    ir = fft_filter(ir, 220, dark)
    ir /= np.sqrt((ir**2).sum(axis=0, keepdims=True))
    size = 1 << int(np.ceil(np.log2(len(x) + n)))
    wet = np.stack([np.fft.irfft(np.fft.rfft(x[:, c], size) * np.fft.rfft(ir[:, c], size), size)[: len(x)] for c in range(2)], axis=1)
    return x * (1 - mix * 0.4) + wet * mix


def add(bus: np.ndarray, x: np.ndarray, at: float, gain: float = 1.0) -> None:
    i = int(round(at * SR))
    if i >= len(bus) or i + len(x) <= 0:
        return
    j = max(0, -i)
    n = min(len(x) - j, len(bus) - max(i, 0))
    bus[max(i, 0) : max(i, 0) + n] += (x[j : j + n] if x.ndim == 2 else stereo(x[j : j + n])) * gain


def write(path: Path, x: np.ndarray, peak: float | None = None) -> None:
    if x.ndim == 1:
        x = stereo(x)
    if peak is not None:
        x = x / max(1e-9, np.abs(x).max()) * 10 ** (peak / 20)
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())


# ------------------------------------------------------------------ drums
def kick(punch: float = 1.0) -> np.ndarray:
    t = t_(0.34)
    f = 46 + 92 * np.exp(-t * 34)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 11)
    click = fft_filter(np.random.default_rng(3).standard_normal(len(t)), 1800, 7000) * np.exp(-t * 420) * 0.22
    return np.tanh((body + click * punch) * 1.35) * 0.8


def hat(open_: bool = False, seed: int = 5) -> np.ndarray:
    t = t_(0.22 if open_ else 0.055)
    return fft_filter(np.random.default_rng(seed).standard_normal(len(t)), 7600, 14500) * np.exp(-t * (15 if open_ else 95)) * 0.42


def clap() -> np.ndarray:
    t = t_(0.24)
    n = fft_filter(np.random.default_rng(9).standard_normal(len(t)), 900, 5200)
    e = sum(np.where(t >= d, np.exp(-(t - d) * 160), 0) for d in (0.0, 0.010, 0.021)) + np.where(t >= 0.028, np.exp(-(t - 0.028) * 26), 0) * 0.8
    return n * e * 0.34


def rim() -> np.ndarray:
    t = t_(0.07)
    return (np.sin(2 * np.pi * 1720 * t) * 0.5 + np.sin(2 * np.pi * 860 * t)) * np.exp(-t * 95) * 0.4


def shaker(seed: int) -> np.ndarray:
    t = t_(0.09)
    return fft_filter(np.random.default_rng(seed).standard_normal(len(t)), 5200, 11000) * np.sin(np.pi * np.minimum(1, t / 0.09)) ** 2 * 0.2


# ------------------------------------------------------------------ the bed
# D minor, two bars a chord: Dm9 · Bbmaj7 · F · C(add9). Roots in the bass, colour tones in the pad.
CHORDS = [(38, (57, 60, 64, 65)), (34, (57, 60, 62, 65)), (41, (57, 60, 64, 67)), (36, (55, 60, 62, 64))]
MOODS: dict[str, dict[str, float]] = {
    #          pad   bass  pluck kick  hat   clap  shaker rim   bright
    "open": dict(pad=0.55, bass=0.55, pluck=0.55, kick=0.75, hat=0.35, clap=0.0, shaker=0.25, rim=0.35, bright=0.50),
    "drive": dict(pad=0.60, bass=0.90, pluck=0.80, kick=1.00, hat=0.75, clap=0.60, shaker=0.45, rim=0.0, bright=0.62),
    "light": dict(pad=0.55, bass=0.70, pluck=0.75, kick=0.70, hat=0.45, clap=0.0, shaker=0.40, rim=0.45, bright=0.52),
    "tense": dict(pad=0.35, bass=0.50, pluck=0.0, kick=0.45, hat=0.0, clap=0.0, shaker=0.0, rim=0.55, bright=0.36),
    "rapid": dict(pad=0.50, bass=1.00, pluck=0.90, kick=1.05, hat=0.95, clap=0.80, shaker=0.60, rim=0.25, bright=0.68),
    "reveal": dict(pad=1.00, bass=0.75, pluck=0.55, kick=0.60, hat=0.30, clap=0.0, shaker=0.30, rim=0.0, bright=0.50),
    "warm": dict(pad=0.95, bass=0.60, pluck=0.50, kick=0.45, hat=0.20, clap=0.0, shaker=0.30, rim=0.30, bright=0.44),
    "close": dict(pad=0.95, bass=0.80, pluck=0.80, kick=0.85, hat=0.55, clap=0.40, shaker=0.40, rim=0.0, bright=0.58),
}


def music(spec: dict) -> np.ndarray:
    dur = float(spec["duration"])
    n = int((dur + 2.5) * SR)
    pad, low, keys, drums = (np.zeros((n, 2)) for _ in range(4))
    beats = int(np.ceil(dur / BEAT))
    sections = spec["sections"]

    def level(layer: str, at: float) -> float:
        """Layer level at a time: the section's, eased over a beat at each change."""
        i = next((k for k, s in enumerate(sections) if s["start"] <= at + 1e-6 < s["end"]), len(sections) - 1)
        s = sections[i]
        now = MOODS[s.get("mood", "light")][layer]
        if i and at - s["start"] < BEAT * 2 and layer in ("pad", "bright"):
            q = (at - s["start"]) / (BEAT * 2)
            now = MOODS[sections[i - 1].get("mood", "light")][layer] * (1 - q) + now * q
        return now

    chord_at = lambda b: CHORDS[(b // 8) % 4]  # noqa: E731
    k_, c_, r_, h_, ho = kick(), clap(), rim(), [hat(seed=s) for s in range(5, 9)], hat(True)
    sh = [shaker(s) for s in range(20, 24)]
    riff = [0, 2, 1, 3, 2, 1, 3, 2]  # which chord tone each eighth plays
    for b in range(beats):
        at = b * BEAT
        root, tones = chord_at(b)
        last = b >= beats - 2
        start_of = any(abs(s["start"] - at) < 1e-6 for s in sections)
        # drums: four on the floor, but a section always breathes in on its first beat
        kv = level("kick", at)
        if kv and not last:
            add(drums, k_, at, 0.62 * kv)
        if (cv := level("clap", at)) and b % 2 == 1 and not last:
            add(drums, c_, at, 0.5 * cv)
        if rv := level("rim", at):
            if b % 4 in (1, 3):
                add(drums, stereo(r_, 0.25), at + (BEAT / 2 if b % 4 == 3 else 0), 0.24 * rv)
        if (hv := level("hat", at)) and not last:
            add(drums, stereo(h_[b % 4], -0.2), at + BEAT / 2, 0.34 * hv)
            if b % 8 == 7:
                add(drums, stereo(ho, -0.15), at + BEAT / 2, 0.17 * hv)
            if hv > 0.7:
                add(drums, stereo(h_[(b + 1) % 4], 0.25), at + BEAT * 0.75, 0.15 * hv)
        if sv := level("shaker", at):
            for q in range(4):
                add(drums, stereo(sh[(b + q) % 4], 0.35), at + q * BEAT / 4 + (0.012 if q % 2 else 0), 0.24 * sv * (1.0 if q % 2 else 0.55))
        # bass: root on the beat, a push before the change
        if bv := level("bass", at):
            for off, note, length in ((0.0, root, 0.36), (0.75, root + (12 if b % 4 == 2 else 0), 0.16)) if b % 2 == 0 else ((0.5, root, 0.22),):
                x = saw(hz(note), length * BEAT * 2, harmonics=9, tilt=1.55) * env(int(length * BEAT * 2 * SR), 0.006, 0.28, 0.35, 0.04)
                add(low, x, at + off * BEAT, 0.30 * bv)
            add(low, np.sin(2 * np.pi * hz(root) * t_(0.42)) * env(int(0.42 * SR), 0.01, 0.3, 0.3, 0.08), at, 0.32 * bv)
        # plucks: eighths over the chord, one octave up on the off-beats
        if pv := level("pluck", at):
            for e in range(2):
                i = (b * 2 + e) % 8
                if (b * 2 + e) % 16 in (5, 13):
                    continue
                note = tones[riff[i]] + (12 if e else 0)
                add(keys, stereo(pluck(note, 0.55, level("bright", at)), 0.38 * (1 if e else -1)), at + e * BEAT / 2, 0.20 * pv * (0.75 + 0.25 * ((b * 7 + e * 3) % 5) / 4))
        # pad: one chord every two bars
        if b % 8 == 0:
            length = min(8 * BEAT + 0.9, dur + 1.5 - at)
            if length > 0.5:
                voices = np.zeros((int(length * SR), 2))
                for j, m in enumerate((*tones, tones[0] + 12)):
                    for d, p in ((-0.055, -0.6), (0.05, 0.6)):
                        x = saw(hz(m + d), length, phase=RNG.uniform(0, 6.28), harmonics=10, tilt=1.7)
                        voices[:, 0] += x * (1 - p) / 2
                        voices[:, 1] += x * (1 + p) / 2
                g = np.minimum(1, np.arange(len(voices)) / SR / 0.7) * np.minimum(1, (len(voices) - np.arange(len(voices))) / SR / 0.9)
                lv = np.interp(np.arange(len(voices)) / SR + at, [at + q * BEAT for q in range(10)], [level("pad", min(dur - 0.01, at + q * BEAT)) for q in range(10)])
                add(pad, voices * (g * lv)[:, None], at, 0.036)
        del start_of
    pad = fft_filter(pad, 160, 2600)
    keys = room(fft_filter(keys, 180, 6800), 1.0, 0.30, 5200, seed=4)
    # The kick makes room for itself: everything tonal dips under it.
    duck = np.ones(n)
    shape = 1 - 0.34 * np.exp(-np.arange(int(0.3 * SR)) / SR * 13) * np.minimum(1, np.arange(int(0.3 * SR)) / SR / 0.004)
    for b in range(beats):
        kv = level("kick", b * BEAT)
        i = int(b * BEAT * SR)
        m = min(len(shape), n - i)
        duck[i : i + m] = np.minimum(duck[i : i + m], 1 - (1 - shape[:m]) * min(1, kv))
    mix = pad * duck[:, None] * 1.0 + low * duck[:, None] + keys * (0.35 + 0.65 * duck)[:, None] + room(drums, 0.5, 0.10, 7000, seed=8)
    # Leave the voice its own space: a wide, shallow dip where speech lives.
    size = 1 << int(np.ceil(np.log2(n)))
    f = np.fft.rfftfreq(size, 1 / SR)
    dip = 1 - 0.30 * np.exp(-((np.log2(np.maximum(f, 1) / 1900) / 1.15) ** 2))
    mix = np.stack([np.fft.irfft(np.fft.rfft(mix[:, c], size) * dip, size)[:n] for c in range(2)], axis=1)
    mix = np.tanh(mix * 1.15) / 1.15
    mix = mix[: int((dur + 1.2) * SR)]
    tail = int(1.6 * SR)
    mix[-tail:] *= np.linspace(1, 0, tail)[:, None] ** 1.4
    mix[: int(0.02 * SR)] *= np.linspace(0, 1, int(0.02 * SR))[:, None]
    return mix


# ------------------------------------------------------------------ sounds
def swell(sec: float, f0: float, f1: float, peak: float, q: float = 0.75, seed: int = 11, fall: float = 9.0) -> np.ndarray:
    """Air moving past: noise through a band that travels from f0 to f1 and is loudest at `peak` (share of the length)."""
    n = int(sec * SR)
    noise = np.random.default_rng(seed).standard_normal((n, 2))
    t = np.linspace(0, 1, n)
    out = np.zeros((n, 2))
    hop, win = 512, 2048
    w = np.hanning(win)
    f = np.fft.rfftfreq(win, 1 / SR)
    for i in range(0, n - win, hop):
        c = f0 * (f1 / f0) ** t[i + win // 2]
        g = np.exp(-((np.log2(np.maximum(f, 20) / c) / q) ** 2))
        for ch in range(2):
            out[i : i + win, ch] += np.fft.irfft(np.fft.rfft(noise[i : i + win, ch] * w) * g, win)
    e = np.where(t < peak, (t / peak) ** 2.2, np.exp(-(t - peak) * fall))
    e *= np.minimum(1, (1 - t) / 0.08)
    return out * e[:, None]


def thump(f: float = 52, sec: float = 0.4, drop: float = 60, decay: float = 10) -> np.ndarray:
    t = t_(sec)
    return np.sin(2 * np.pi * np.cumsum(f + drop * np.exp(-t * 30)) / SR) * np.exp(-t * decay) * np.minimum(1, t / 0.003)


def tap(f: float, decay: float, sec: float = 0.12, noise: float = 0.25, seed: int = 2) -> np.ndarray:
    """A small wooden tap: two inharmonic partials and a grain of noise."""
    t = t_(sec)
    x = np.sin(2 * np.pi * f * t) + 0.45 * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-t * decay * 1.4)
    g = fft_filter(np.random.default_rng(seed).standard_normal(len(t)), 1500, 8000) * np.exp(-t * decay * 5)
    return (x * np.exp(-t * decay) + g * noise * 3) * np.minimum(1, t / 0.0006)


def join(*parts: tuple[np.ndarray, float, float]) -> np.ndarray:
    """Layer sounds: (sound, start seconds, gain)."""
    n = max(int(at * SR) + len(x) for x, at, _ in parts)
    out = np.zeros((n, 2))
    for x, at, g in parts:
        add(out, x / max(1e-9, np.abs(x).max()), at, g)
    return out


def sounds() -> dict[str, tuple[list[np.ndarray], float]]:
    """role → takes and their peak level (dBFS). Quiet, dry and tactile."""
    return {
        "dive": ([join((swell(1.15, 260, 1500, 0.62, 0.85, s), 0, 1.0), (thump(44, 0.6, 46, 7), 0.66, 0.75)) for s in (11, 12)], -9),
        "slide": ([join((swell(0.42, 500, 1900, 0.42, 0.7, s, 11), 0, 1.0)) for s in (21, 22)], -15),
        "zoom": ([join((swell(0.62, 320, 1300, 0.5, 0.8, s, 8), 0, 1.0), (thump(58, 0.25, 30, 14), 0.3, 0.28)) for s in (31, 32)], -13),
        "fly": ([join((swell(0.72, 240, 3400, 0.86, 0.9, s, 22), 0, 1.0), (thump(48, 0.45, 60, 9), 0.6, 0.7)) for s in (41, 42)], -9),
        "cut": ([join((swell(0.16, 5200, 1700, 0.18, 0.55, s, 20), 0, 1.0), (tap(1900, 90, 0.08, 0.5, s), 0.02, 0.5), (thump(66, 0.24, 80, 16), 0.09, 0.6)) for s in (51, 52)], -10),
        "land": ([join((thump(50, 0.42, 58, 11), 0, 1.0), (tap(420, 60, 0.1, 0.3, s), 0, 0.35)) for s in (61, 62)], -11),
        "mark": ([join((tap(f, 62, 0.13, 0.18, s), 0, 1.0)) for s, f in ((71, 690), (72, 775))], -16),
        "switch": ([join((tap(1250, 150, 0.06, 0.5, s), 0, 0.7), (tap(620, 95, 0.09, 0.3, s + 1), 0.045, 1.0)) for s in (81, 83)], -15),
        "click": ([join((tap(2300, 240, 0.03, 0.9, s), 0, 0.8), (tap(1500, 220, 0.035, 0.7, s + 1), 0.062, 0.6)) for s in (91, 93)], -15),
        "tick": ([join((tap(980, 70, 0.11, 0.25, 101), 0, 1.0), (thump(70, 0.16, 20, 22), 0, 0.5)), join((tap(840, 70, 0.11, 0.25, 102), 0, 1.0), (thump(64, 0.16, 20, 22), 0, 0.5))], -10),
        "time": ([join((thump(41, 0.9, 40, 5), 0, 1.0), (saw(hz(38), 0.5, harmonics=7, tilt=1.6) * env(int(0.5 * SR), 0.004, 0.16, 0.0, 0.1), 0, 0.4), (tap(300, 40, 0.16, 0.6, 111), 0, 0.5))], -7),
        "send": ([join((swell(0.3, 700, 2600, 0.5, 0.6, s, 14), 0, 1.0), (tap(1100, 140, 0.06, 0.3, s), 0, 0.5)) for s in (121, 122)], -16),
        "key": ([join((tap(f, 210, 0.05, 1.1, s), 0, 1.0), (tap(f * 0.55, 170, 0.05, 0.4, s + 9), 0.006, 0.5)) for s, f in ((131, 1450), (132, 1330), (133, 1580), (134, 1400), (135, 1510))], -21),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("what", choices=["music", "sounds"])
    ap.add_argument("a")
    ap.add_argument("out", nargs="?")
    a = ap.parse_args()
    if a.what == "music":
        spec = json.loads(Path(a.a).read_text(encoding="utf-8"))
        x = music(spec)
        write(Path(a.out), x, peak=-3.0)
        rms = 20 * np.log10(np.sqrt(np.mean(x**2)) / np.abs(x).max() + 1e-9)
        print(f"{len(x) / SR:.1f} s of music, crest {-rms:.1f} dB -> {a.out}")
        return
    out = Path(a.a)
    index = {}
    for role, (takes, peak) in sounds().items():
        for i, x in enumerate(takes):
            name = f"{role}-{i + 1}.wav"
            write(out / name, fft_filter(x, 35, 15000), peak=peak)
            index.setdefault(role, []).append({"file": name, "duration": round(len(x) / SR, 3)})
    (out / "sounds.json").write_text(json.dumps(index, indent=1), encoding="utf-8")
    print(f"{sum(len(v) for v in index.values())} sounds in {len(index)} roles -> {out}")


if __name__ == "__main__":
    main()

"""Deterministic procedural CC0-1.0 foley synthesizer for Chumps Lab Studio.

Generates 48 kHz mono 16-bit PCM WAV files into D:\\ChumpsLabStudio\\library\\sfx\\generated\\
for every SFX role missing from the existing library, updates catalog.json idempotently,
and records their CC0 provenance in LICENSES.md.
"""
from __future__ import annotations

import json
import math
import os
import pathlib
import wave
from typing import Callable

import numpy as np
from scipy.signal import butter, filtfilt, sosfilt

SR = 48000
PEAK_LINEAR = 10.0 ** (-1.0 / 20.0)  # -1.0 dBFS peak headroom


def _sfx_root() -> pathlib.Path:
	return pathlib.Path(os.environ.get("CLS_STUDIO_ROOT", r"D:\ChumpsLabStudio")) / "library" / "sfx"


def _rng(seed: int) -> np.random.Generator:
	return np.random.default_rng(seed)


def _fade(x: np.ndarray, in_ms: float = 4.0, out_ms: float = 12.0) -> np.ndarray:
	y = x.copy()
	nin = min(len(y) // 2, max(1, int(SR * in_ms / 1000.0)))
	nout = min(len(y) // 2, max(1, int(SR * out_ms / 1000.0)))
	y[:nin] *= np.linspace(0.0, 1.0, nin)
	y[-nout:] *= np.linspace(1.0, 0.0, nout)
	return y


def _normalize(x: np.ndarray, peak: float = PEAK_LINEAR) -> np.ndarray:
	mx = float(np.max(np.abs(x)))
	if mx < 1e-8:
		return x
	return (x / mx) * peak


def _band(x: np.ndarray, lo: float, hi: float, order: int = 3) -> np.ndarray:
	nyq = 0.5 * SR
	sos = butter(order, [max(1e-4, lo / nyq), min(0.999, hi / nyq)], btype="band", output="sos")
	return sosfilt(sos, x)


def _low(x: np.ndarray, hi: float, order: int = 3) -> np.ndarray:
	sos = butter(order, min(0.999, hi / (0.5 * SR)), btype="low", output="sos")
	return sosfilt(sos, x)


def _high(x: np.ndarray, lo: float, order: int = 3) -> np.ndarray:
	sos = butter(order, max(1e-4, lo / (0.5 * SR)), btype="high", output="sos")
	return sosfilt(sos, x)


def _swept_band_noise(n: int, f_start: float, f_end: float, q: float, seed: int) -> np.ndarray:
	"""Time-varying resonator sweep simulated via multi-band crossfaded filtered noise."""
	noise = _rng(seed).standard_normal(n)
	u = np.linspace(0.0, 1.0, n)
	bands = 8
	out = np.zeros(n, dtype=np.float64)
	centers = np.geomspace(max(80.0, f_start), max(80.0, f_end), bands)
	for i, fc in enumerate(centers):
		bw = max(60.0, fc / q)
		bn = _band(noise, max(40.0, fc - bw), min(18000.0, fc + bw), order=2)
		pos = i / (bands - 1)
		w = np.exp(-0.5 * ((u - pos) / 0.22) ** 2)
		out += bn * w
	return out


# ------------------------------------------------------------------ Generators
def gen_riser(dur: float = 0.65, seed: int = 101) -> np.ndarray:
	n = int(SR * dur)
	u = np.linspace(0.0, 1.0, n)
	air = _swept_band_noise(n, 280.0, 4800.0, 2.2, seed)
	freq = 160.0 * (2.0 ** (u * 2.1))
	phase = 2.0 * math.pi * np.cumsum(freq) / SR
	tonal = 0.55 * np.sin(phase) + 0.25 * np.sin(2.0 * phase)
	env = (u ** 1.8) * (1.0 - np.maximum(0.0, (u - 0.94) / 0.06) ** 2)
	return _fade(_normalize((0.65 * air + 0.45 * tonal) * env), 8.0, 18.0)


def gen_bloom(dur: float = 0.58, seed: int = 201) -> np.ndarray:
	n = int(SR * dur)
	t = np.linspace(0.0, dur, n)
	u = t / dur
	env = np.sin(math.pi * u) ** 1.35 * np.exp(-1.1 * u)
	shimmer = _band(_rng(seed).standard_normal(n), 1800.0, 6200.0, 2) * 0.16
	tones = (
		0.50 * np.sin(2 * math.pi * 523.25 * t)
		+ 0.35 * np.sin(2 * math.pi * 783.99 * t + 0.4)
		+ 0.28 * np.sin(2 * math.pi * 1046.5 * t + 0.9)
		+ 0.18 * np.sin(2 * math.pi * 1318.5 * t + 1.3)
	)
	return _fade(_normalize((tones + shimmer) * env), 12.0, 40.0)


def gen_chime(dur: float = 0.50, root_hz: float = 1046.5, seed: int = 301) -> np.ndarray:
	n = int(SR * dur)
	t = np.linspace(0.0, dur, n)
	ratios = [(1.0, 1.0, 7.5), (1.5, 0.55, 8.5), (2.25, 0.35, 10.5), (3.0, 0.18, 14.0)]
	sig = np.zeros(n, dtype=np.float64)
	for mul, amp, dec in ratios:
		sig += amp * np.sin(2 * math.pi * (root_hz * mul) * t) * np.exp(-dec * t)
	attack_tick = _band(_rng(seed).standard_normal(n), 2800.0, 7500.0) * np.exp(-180.0 * t) * 0.25
	return _fade(_normalize(sig + attack_tick), 1.5, 35.0)


def gen_knock(dur: float = 0.13, root_hz: float = 290.0, seed: int = 401) -> np.ndarray:
	n = int(SR * dur)
	t = np.linspace(0.0, dur, n)
	pitch = root_hz * (1.0 + 0.45 * np.exp(-85.0 * t))
	body = np.sin(2 * math.pi * np.cumsum(pitch) / SR) * np.exp(-32.0 * t)
	overtone = 0.38 * np.sin(2 * math.pi * (root_hz * 2.42) * t) * np.exp(-62.0 * t)
	transient = _band(_rng(seed).standard_normal(n), 900.0, 3400.0) * np.exp(-150.0 * t) * 0.45
	return _fade(_normalize(body + overtone + transient), 0.5, 12.0)


def gen_tock(dur: float = 0.065, freq_hz: float = 780.0, seed: int = 501) -> np.ndarray:
	n = int(SR * dur)
	t = np.linspace(0.0, dur, n)
	tone = (
		np.sin(2 * math.pi * freq_hz * t) * np.exp(-95.0 * t)
		+ 0.35 * np.sin(2 * math.pi * freq_hz * 1.92 * t) * np.exp(-140.0 * t)
	)
	click = _high(_rng(seed).standard_normal(n), 2400.0) * np.exp(-260.0 * t) * 0.22
	return _fade(_normalize(tone + click), 0.4, 6.0)


def gen_blip(dur: float = 0.10, base_hz: float = 880.0) -> np.ndarray:
	n = int(SR * dur)
	t = np.linspace(0.0, dur, n)
	u = t / dur
	freq = base_hz * (1.0 + 0.38 * (u ** 0.7))
	phase = 2 * math.pi * np.cumsum(freq) / SR
	fm = np.sin(phase + 0.55 * np.sin(2 * phase) * np.exp(-35.0 * t))
	env = (1.0 - np.exp(-400.0 * t)) * np.exp(-26.0 * t)
	return _fade(_normalize(fm * env), 1.0, 12.0)


def gen_mouse_click(dur: float = 0.055, pitch_mul: float = 1.0, seed: int = 701) -> np.ndarray:
	"""Dual-transient mechanical mouse microswitch: press snap + release spring tick."""
	n = int(SR * dur)
	t = np.linspace(0.0, dur, n)
	noise = _rng(seed).standard_normal(n)
	press_thump = np.sin(2 * math.pi * 1650.0 * pitch_mul * t) * np.exp(-280.0 * t)
	press_crack = _high(noise, 3200.0) * np.exp(-360.0 * t) * 1.15
	rel_t = np.maximum(0.0, t - 0.022)
	rel_mask = (t >= 0.022).astype(np.float64)
	release = rel_mask * (
		0.52 * np.sin(2 * math.pi * 2350.0 * pitch_mul * rel_t) * np.exp(-320.0 * rel_t)
		+ 0.45 * _high(noise, 4100.0) * np.exp(-390.0 * rel_t)
	)
	return _fade(_normalize(0.55 * press_thump + press_crack + release), 0.2, 4.0)


def gen_camera_shutter(dur: float = 0.20, pitch_mul: float = 1.0, seed: int = 801) -> np.ndarray:
	"""DSLR mechanical shutter: mirror flip + first/second curtain metallic snaps."""
	n = int(SR * dur)
	t = np.linspace(0.0, dur, n)
	rng = _rng(seed)
	n1 = _band(rng.standard_normal(n), 900.0 * pitch_mul, 6800.0)
	n2 = _band(rng.standard_normal(n), 1400.0 * pitch_mul, 8200.0)
	mirror = np.sin(2 * math.pi * 220.0 * pitch_mul * t) * np.exp(-110.0 * t) * 0.7
	curtain1 = n1 * np.exp(-190.0 * t)
	t2 = np.maximum(0.0, t - 0.048)
	curtain2 = (t >= 0.048).astype(np.float64) * (n2 * np.exp(-210.0 * t2) * 0.8 + 0.35 * np.sin(2 * math.pi * 310.0 * t2) * np.exp(-140.0 * t2))
	return _fade(_normalize(mirror + curtain1 + curtain2), 0.3, 10.0)


def gen_glitch_stutter(dur: float = 0.32, slices: int = 7, seed: int = 901) -> np.ndarray:
	n = int(SR * dur)
	rng = _rng(seed)
	out = np.zeros(n, dtype=np.float64)
	chunk = max(1, n // slices)
	for i in range(slices):
		a = i * chunk
		b = min(n, (i + 1) * chunk)
		if i % 3 == 2 and i < slices - 1:
			continue  # brief silent gap creates crisp stutter
		m = b - a
		tt = np.linspace(0.0, m / SR, m)
		f = 180.0 + (i * 217) % 1400
		tone = np.sign(np.sin(2 * math.pi * f * tt)) * 0.45 + 0.55 * _band(rng.standard_normal(m), 1200.0, 9000.0)
		# Gentle sample-rate decimation for digital crunch
		step = 4 + (i % 4) * 3
		dec = np.repeat(tone[::step], step)[:m]
		out[a:b] = dec * np.linspace(1.0, 0.5, m)
	env = np.linspace(1.0, 0.25, n) ** 0.7
	return _fade(_normalize(out * env), 1.0, 12.0)


def gen_stamp_hit(dur: float = 0.30, low_hz: float = 115.0, seed: int = 1001) -> np.ndarray:
	n = int(SR * dur)
	t = np.linspace(0.0, dur, n)
	sweep = low_hz * (0.45 + 1.45 * np.exp(-42.0 * t))
	sub = np.sin(2 * math.pi * np.cumsum(sweep) / SR) * np.exp(-13.0 * t)
	slap = _band(_rng(seed).standard_normal(n), 450.0, 4200.0) * np.exp(-95.0 * t) * 0.85
	wood = 0.35 * np.sin(2 * math.pi * 340.0 * t) * np.exp(-48.0 * t)
	return _fade(_normalize(sub + slap + wood), 0.3, 15.0)


def gen_whoosh_out(dur: float = 0.25, seed: int = 1101) -> np.ndarray:
	n = int(SR * dur)
	u = np.linspace(0.0, 1.0, n)
	air = _swept_band_noise(n, 3600.0, 320.0, 2.0, seed)
	env = np.sin(math.pi * u) ** 1.1 * (1.0 - 0.35 * u)
	return _fade(_normalize(air * env), 5.0, 18.0)


SPECS: list[tuple[str, str, Callable[[], np.ndarray]]] = [
	("riser-gen01-short", "riser", lambda: gen_riser(0.65, 101)),
	("riser-gen02-reveal", "riser", lambda: gen_riser(1.15, 102)),
	("bloom-gen01-warm", "bloom", lambda: gen_bloom(0.58, 201)),
	("bloom-gen02-bright", "bloom", lambda: gen_bloom(0.85, 202)),
	("chime-gen01-soft", "chime", lambda: gen_chime(0.48, 1046.5, 301)),
	("chime-gen02-bright", "chime", lambda: gen_chime(0.62, 1318.5, 302)),
	("knock-gen01-wood", "knock", lambda: gen_knock(0.13, 290.0, 401)),
	("knock-gen02-tight", "knock", lambda: gen_knock(0.17, 240.0, 402)),
	("tock-gen01-counter", "tock", lambda: gen_tock(0.065, 780.0, 501)),
	("tock-gen02-crisp", "tock", lambda: gen_tock(0.080, 920.0, 502)),
	("blip-gen01-ui", "blip", lambda: gen_blip(0.10, 880.0)),
	("blip-gen02-toast", "blip", lambda: gen_blip(0.12, 1040.0)),
	("mouse_click-gen01-crisp", "mouse_click", lambda: gen_mouse_click(0.055, 1.0, 701)),
	("mouse_click-gen02-soft", "mouse_click", lambda: gen_mouse_click(0.068, 0.85, 702)),
	("camera_shutter-gen01-dslr", "camera_shutter", lambda: gen_camera_shutter(0.19, 1.0, 801)),
	("camera_shutter-gen02-snap", "camera_shutter", lambda: gen_camera_shutter(0.23, 1.15, 802)),
	("glitch_stutter-gen01-burst", "glitch_stutter", lambda: gen_glitch_stutter(0.30, 7, 901)),
	("glitch_stutter-gen02-heavy", "glitch_stutter", lambda: gen_glitch_stutter(0.42, 10, 902)),
	("stamp_hit-gen01-heavy", "stamp_hit", lambda: gen_stamp_hit(0.28, 115.0, 1001)),
	("stamp_hit-gen02-thud", "stamp_hit", lambda: gen_stamp_hit(0.36, 95.0, 1002)),
	("whoosh_out-gen01-soft", "whoosh_out", lambda: gen_whoosh_out(0.24, 1101)),
	("whoosh_out-gen02-air", "whoosh_out", lambda: gen_whoosh_out(0.32, 1102)),
]


def _write_wav16(path: pathlib.Path, samples: np.ndarray) -> float:
	path.parent.mkdir(parents=True, exist_ok=True)
	pcm = np.clip(np.round(samples * 32767.0), -32768, 32767).astype(np.int16)
	with wave.open(str(path), "wb") as w:
		w.setnchannels(1)
		w.setsampwidth(2)
		w.setframerate(SR)
		w.writeframes(pcm.tobytes())
	return round(len(samples) / SR, 3)


def generate_all() -> list[dict]:
	root = _sfx_root()
	gen_dir = root / "generated"
	cat_path = root / "catalog.json"
	lic_path = root / "LICENSES.md"

	existing = json.loads(cat_path.read_text(encoding="utf-8")) if cat_path.exists() else []
	gen_ids = {cid for cid, _, _ in SPECS}
	kept = [e for e in existing if e.get("id") not in gen_ids]

	added: list[dict] = []
	for cid, role, fn in SPECS:
		samples = fn()
		rel = f"generated/{cid}.wav"
		dur = _write_wav16(gen_dir / f"{cid}.wav", samples)
		entry = {
			"id": cid,
			"role": role,
			"file": rel,
			"duration": dur,
			"source": {
				"pack": "Generated Procedural Foley",
				"author": "Chumps Lab Studio (procedural)",
				"url": "local://sidecar/src/cls_sidecar/foley.py",
				"licence": "CC0-1.0",
			},
		}
		added.append(entry)

	merged = kept + added
	cat_path.write_text(json.dumps(merged, indent=1) + "\n", encoding="utf-8")

	lic_marker = "Generated Procedural Foley"
	lic_text = lic_path.read_text(encoding="utf-8") if lic_path.exists() else ""
	if lic_marker not in lic_text:
		line = (
			"\n- **Generated Procedural Foley** (riser, bloom, chime, knock, tock, blip, mouse_click, "
			"camera_shutter, glitch_stutter, stamp_hit, whoosh_out): 22 clips generated, CC0-1.0 "
			"(generated deterministically by `sidecar/src/cls_sidecar/foley.py`).\n"
		)
		lic_path.write_text(lic_text.rstrip() + "\n" + line, encoding="utf-8")

	return added


if __name__ == "__main__":
	out = generate_all()
	print(f"Generated {len(out)} procedural CC0 SFX files into {_sfx_root() / 'generated'}")
	for e in out:
		print(f"  {e['role'].ljust(16)} {e['id'].ljust(28)} {e['duration']:.3f}s  -> {e['file']}")

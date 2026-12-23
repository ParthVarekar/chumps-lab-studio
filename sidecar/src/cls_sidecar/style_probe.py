"""Measures how a finished video is made: how often the picture changes, how the camera moves, whether there are captions,
which colours it uses and what it sounds like. The numbers describe a style. Nothing that is shown or said is kept.

    python -m cls_sidecar.style_probe video.mp4 [--out report.json] [--seconds 240] [--no-text]

A long video is measured in parts: its first minute and pieces spread over the rest. Every group of numbers says how sure it
is (0 to 1). Progress is printed as "look: 3/9". app/server/style-probe.ts turns the report into a style.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import subprocess
import sys
import threading
from collections import Counter
from pathlib import Path

import cv2
import numpy as np

import cls_sidecar  # noqa: F401  (sets cache locations)

RATE = 15           # frames a second looked at for movement
LONG = 320          # their longer side
CHANGE, CUT = 0.10, 0.30  # FFmpeg scene scores of a visible change and of a hard cut (docs/effects/research.md)
AUDIO = 16000


def probe(video: Path) -> dict:
    p = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height,avg_frame_rate:format=duration", "-of", "json", str(video)],
                       capture_output=True, text=True)
    if p.returncode:
        raise ValueError(f"This file cannot be read as a video: {p.stderr.strip()[-200:] or video.name}")
    d = json.loads(p.stdout)
    v = next((s for s in d["streams"] if s["codec_type"] == "video"), None)
    if not v or not float(d["format"].get("duration") or 0):
        raise ValueError("There is no picture in this file.")
    a, b = (float(x) for x in v["avg_frame_rate"].split("/"))
    return {"seconds": round(float(d["format"]["duration"]), 2), "width": int(v["width"]), "height": int(v["height"]),
            "fps": round(a / b, 2) if b else 30.0, "audio": any(s["codec_type"] == "audio" for s in d["streams"])}


def windows(seconds: float, budget: float) -> list[tuple[float, float]]:
    """(start, length) of the parts that are measured: all of a short video, else the first minute and pieces of the rest."""
    if seconds <= budget * 1.15:
        return [(0.0, seconds)]
    piece = 40.0
    n = max(1, int((budget - 60) // piece))
    room = seconds - 60
    return [(0.0, 60.0)] + [(round(60 + room * (i + 0.5) / n - piece / 2, 2), piece) for i in range(n)]


def small_size(w: int, h: int) -> tuple[int, int]:
    k = LONG / max(w, h)
    return int(round(w * k / 2) * 2), int(round(h * k / 2) * 2)


def look(video: Path, start: float, length: float, size: tuple[int, int]):
    """Small RGB frames of one part at RATE, and the scene scores FFmpeg gives at the video's own frame rate."""
    w, h = size
    graph = f"[0:v]scale={w}:{h}:flags=area,split=2[a][b];[a]select='gt(scene,0.08)',metadata=print:file=pipe\\\\:2[x];[b]fps={RATE}[y]"
    p = subprocess.Popen(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostats", "-ss", f"{start:.3f}", "-t", f"{length:.3f}", "-i", str(video), "-an",
                          "-filter_complex", graph, "-map", "[x]", "-f", "null", "-", "-map", "[y]", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    lines: list[str] = []
    reader = threading.Thread(target=lambda: lines.extend(p.stderr.read().decode("utf-8", "replace").splitlines()), daemon=True)
    reader.start()
    frames, n = [], w * h * 3
    while True:
        buf = p.stdout.read(n)
        if len(buf) < n:
            break
        frames.append(np.frombuffer(buf, np.uint8).reshape(h, w, 3))
    p.wait()
    reader.join()
    events, t = [], None
    for line in lines:
        m = re.search(r"pts_time:([\d.]+)", line)
        if m:
            t = float(m.group(1))
        m = re.search(r"scene_score=([\d.]+)", line)
        if m and t is not None:
            events.append((t, float(m.group(1))))
    return frames, events


def settles(gray: list[np.ndarray]) -> list[float]:
    """When the picture has become another one, however softly: it comes to rest and differs from the last picture at rest."""
    out: list[float] = []
    if not gray:
        return out
    last, since, quiet = gray[0], 0, 0
    for i in range(1, len(gray)):
        moving = float((cv2.absdiff(gray[i], gray[i - 1]) > 10).mean()) > 0.006
        if moving:
            if quiet >= 2:
                since = i
            quiet = 0
        else:
            quiet += 1
        long = moving and i - since >= int(1.4 * RATE)
        if quiet == 2 or long:
            other = float((cv2.absdiff(gray[i], last) > 22).mean())
            if other >= (0.28 if long else 0.065):
                out.append(since / RATE)
                last = gray[i]
            if long:
                since = i
    return out


def moves(gray: list[np.ndarray], cuts: list[float]) -> list[dict]:
    """Zooms: stretches in which the whole picture grows or shrinks. `seconds` is how long it takes, `scale` how much."""
    steps = []
    for i in range(1, len(gray)):
        a, b = gray[i - 1], gray[i]
        if any(abs(c - i / RATE) < 1.5 / RATE for c in cuts) or float((cv2.absdiff(a, b) > 12).mean()) < 0.015:
            steps.append(0.0)
            continue
        pts = cv2.goodFeaturesToTrack(a, 140, 0.01, 6)
        s = 0.0
        if pts is not None and len(pts) >= 14:
            nxt, ok, _ = cv2.calcOpticalFlowPyrLK(a, b, pts, None, winSize=(21, 21), maxLevel=3)
            good = ok.ravel() == 1
            if good.sum() >= 12:
                m, inside = cv2.estimateAffinePartial2D(pts[good], nxt[good], method=cv2.RANSAC, ransacReprojThreshold=1.2)
                # The points have to agree, and to lie all over the picture: a small animation is no camera move.
                if m is not None and inside.mean() > 0.6:
                    where = pts[good][inside.ravel() == 1].reshape(-1, 2)
                    if np.ptp(where[:, 0]) > a.shape[1] * 0.35 and np.ptp(where[:, 1]) > a.shape[0] * 0.3:
                        s = math.log(math.hypot(m[0, 0], m[1, 0]))
        steps.append(s if abs(s) > 0.0025 else 0.0)
    out, i = [], 0
    while i < len(steps):
        if not steps[i]:
            i += 1
            continue
        sign, j, last, total = math.copysign(1, steps[i]), i, i, 0.0
        while j < len(steps) and j - last <= 2:
            if steps[j] * sign > 0:
                total += steps[j]
                last = j
            elif steps[j] * sign < 0:
                break
            j += 1
        if abs(total) >= math.log(1.06):
            out.append({"t": round((i + 1) / RATE, 2), "seconds": round((last - i + 1) / RATE, 2), "scale": round(math.exp(total), 3)})
        i = max(last + 1, i + 1)
    return out


def palette(pixels: np.ndarray) -> dict:
    """The main colours with their share, whether the picture is mostly dark, and the colour that stands out."""
    lab = cv2.cvtColor(pixels.reshape(-1, 1, 3), cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
    rng = np.random.default_rng(7)
    pick = lab[rng.choice(len(lab), min(len(lab), 24000), replace=False)]
    cv2.setRNGSeed(7)
    _, names, centres = cv2.kmeans(pick, 8, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 40, 0.4), 3, cv2.KMEANS_PP_CENTERS)
    share = np.bincount(names.ravel(), minlength=8) / len(names)
    rgb = cv2.cvtColor(np.clip(centres, 0, 255).astype(np.uint8).reshape(-1, 1, 3), cv2.COLOR_LAB2RGB).reshape(-1, 3)
    order = np.argsort(-share)
    hsv = cv2.cvtColor(pixels.reshape(-1, 1, 3), cv2.COLOR_RGB2HSV).reshape(-1, 3)
    light = float(hsv[:, 2].mean() / 255)
    # What stands out: a clear, strong colour that is not the ground everything lies on.
    vivid = hsv[(hsv[:, 1] > 130) & (hsv[:, 2] > 130)]
    accent, strong = None, len(vivid) / len(hsv)
    if strong > 0.004:
        hue = np.bincount(vivid[:, 0] // 6, minlength=30)
        near = vivid[np.abs(vivid[:, 0].astype(int) - (int(hue.argmax()) * 6 + 3)) <= 6]
        r = cv2.cvtColor(np.median(near, axis=0).astype(np.uint8).reshape(1, 1, 3), cv2.COLOR_HSV2RGB).ravel()
        accent = "#%02x%02x%02x" % tuple(int(x) for x in r)
    return {"colours": [{"hex": "#%02x%02x%02x" % tuple(int(x) for x in rgb[i]), "share": round(float(share[i]), 3)} for i in order[:6]],
            "brightness": round(light, 3), "dark": light < 0.42, "saturation": round(float(hsv[:, 1].mean() / 255), 3), "accent": accent, "vivid": round(strong, 4)}


def cards(frames: list[np.ndarray]) -> list[dict]:
    """The colours of full-screen cards: frames in which one flat colour covers most of the picture. What the recording itself
    stands on (a dark editor, a white page) is there most of the time and is left out."""
    found: list[list] = []
    for f in frames:
        px = f.reshape(-1, 3).astype(np.int16)
        bins = (px >> 4) @ np.array([256, 16, 1])
        top = px[bins == np.bincount(bins).argmax()].mean(axis=0)
        if (np.abs(px - top).max(axis=1) <= 14).mean() < 0.55:
            continue
        for g in found:
            if np.abs(g[0] - top).max() <= 12:
                g[1] += 1
                break
        else:
            found.append([top, 1])
    n = max(1, len(frames))
    return [{"hex": "#%02x%02x%02x" % tuple(int(x) for x in c), "share": round(k / n, 3)} for c, k in sorted(found, key=lambda g: -g[1]) if 2 <= k <= n * 0.4][:6]


WORD = re.compile(r"[^\W_]+(?:['’][^\W_]+)?")


def captions(frames: list[list[dict]]) -> dict:
    """Captions: short lines in the middle that say something else each time, always at exactly the same height and in the same
    size. Text of a program or a page is there by chance, at many heights. `frames`: the text boxes of each looked-at frame, in %."""
    middle = [(n, b["rect"]["y"] + b["rect"]["h"] / 2, b["rect"]["h"], b["text"]) for n, boxes in enumerate(frames) for b in boxes
              if abs(b["rect"]["x"] + b["rect"]["w"] / 2 - 50) <= 4.5 and b["rect"]["w"] >= 4 and b["rect"]["h"] >= 2.2 and 1 <= len(WORD.findall(b["text"])) <= 12]
    total, best, score, usual = max(1, len(frames)), None, 0.0, []
    for y0 in np.arange(4, 97, 0.5):
        near = [m for m in middle if abs(m[1] - y0) <= 1.4]
        rows: dict[int, list] = {}
        for m in near:
            rows.setdefault(m[0], []).append(m)
        usual.append(len(rows) / total)
        if len(rows) < 3:
            continue
        said = [" ".join(m[3] for m in rows[n]).lower() for n in sorted(rows)]
        fresh = sum(1 for p, q in zip(said, said[1:]) if p != q) / max(1, len(said) - 1)
        heights = np.array([m[2] for m in near])
        even = 1 - min(1.0, float(heights.std() / heights.mean()) * 2)
        s = len(rows) / total * fresh * even
        if len(set(said)) >= 3 and s > score:
            best, score = (rows, near), s
    share = len(best[0]) / total if best else 0.0
    # On a page full of text there is something in the middle at every height; captions stand out from that.
    if not best or share < max(0.22, 0.05 + 2.2 * float(np.median(usual))) or score < 0.16:
        return {"mode": "none", "share": round(share, 2), "confidence": 0.7 if len(frames) >= 12 else 0.4}
    rows, near = best
    # A second line above or below belongs to it when it is as large.
    y, h = float(np.median([m[1] for m in near])), float(np.median([m[2] for m in near]))
    words = [sum(len(WORD.findall(m[3])) for m in middle if m[0] == n and abs(m[1] - y) <= h * 1.7 and abs(m[2] - h) <= h * 0.35) for n in rows]
    letters = "".join(m[3] for m in near)
    upper = sum(c.isupper() for c in letters) / max(1, sum(c.isalpha() for c in letters))
    typical = float(np.median(words))
    return {"mode": "pop" if typical <= 3.5 else "line", "share": round(share, 2), "position": "bottom" if y > 60 else "top" if y < 30 else "middle",
            "words": round(typical, 1), "upper": upper > 0.7, "height": round(h, 1), "confidence": round(min(0.95, 0.4 + score), 2)}


def read_text(video: Path, times: list[float], tell) -> list[list[dict]]:
    from . import ocr
    engine, cap, out = ocr.get_engine(), cv2.VideoCapture(str(video)), []
    try:
        for i, t in enumerate(times):
            cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
            ok, frame = cap.read()
            boxes: list[dict] = []
            if ok:
                k = 1280 / max(frame.shape[:2])
                if k < 1:
                    frame = cv2.resize(frame, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
                h, w = frame.shape[:2]
                found = engine(frame)
                for box, text, sure in zip(found.boxes if found.boxes is not None else [], found.txts or [], found.scores or []):
                    if float(sure) >= 0.75 and len(text.strip()) >= 2:
                        boxes.append({"text": text.strip(), "rect": ocr._rect_pct(box, w, h)})
            out.append(boxes)
            if i % 6 == 0:
                tell("text", i, len(times))
    finally:
        cap.release()
        ocr.release_engine()
    return out


def sound(video: Path, changes: list[float], spans: list[tuple[float, float]]) -> dict | None:
    """Loudness, music between the words, and whether something can be heard when the picture changes."""
    raw = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(video), "-vn", "-ac", "1", "-ar", str(AUDIO), "-f", "f32le", "-"], capture_output=True)
    x = np.frombuffer(raw.stdout, np.float32)
    if len(x) < AUDIO * 2 or float(np.abs(x).max()) < 1e-4:
        return None
    # Only the parts that were looked at, so that sound and picture describe the same minutes.
    x = np.concatenate([x[int(a * AUDIO):int((a + d) * AUDIO)] for a, d in spans]) if spans else x
    loud = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(video), "-vn", "-af", "ebur128", "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
    lufs = re.findall(r"I:\s+(-?[\d.]+) LUFS", loud)
    hop, size = AUDIO // 50, 512
    n = (len(x) - size) // hop
    win = np.hanning(size).astype(np.float32)
    spec = np.empty((n, size // 2 + 1), np.float32)
    for i in range(0, n, 4096):
        j = min(n, i + 4096)
        spec[i:j] = np.abs(np.fft.rfft(np.stack([x[k * hop:k * hop + size] for k in range(i, j)]) * win))
    level = 20 * np.log10(np.sqrt((spec ** 2).mean(axis=1)) + 1e-7)
    voice = float(np.percentile(level, 80))
    # Between the words: at least a quarter of a second well below the voice.
    low = level < voice - 11
    gap, run = np.zeros(n, bool), 0
    for i in range(n + 1):
        if i < n and low[i]:
            run += 1
        else:
            if run >= 13:
                gap[i - run + 3:i - 2] = True
            run = 0
    music, under, tone = False, None, None
    if gap.sum() >= 40:
        band = spec[gap][:, 4:130] ** 2 + 1e-12
        flat = np.exp(np.log(band).mean(axis=1)) / band.mean(axis=1)
        under, tone = float(np.median(level[gap])) - voice, float(1 - np.median(flat))
        music = under > -42 and tone > 0.72
    # Attacks above the voice's own range: is one near a change stronger than what is usual elsewhere in this video?
    high = np.log1p(spec[:, 90:]).sum(axis=1)
    rise = np.maximum(0, np.diff(high, prepend=high[:1]))
    offsets, at = np.cumsum([0.0] + [d for _, d in spans]), []
    for t in changes:
        for (a, d), o in zip(spans, offsets):
            if a <= t < a + d:
                at.append(o + t - a)
                break

    def attack(t: float) -> float:
        i = int(t * 50)
        near = rise[max(0, i - 5):i + 8]
        return float(near.max()) if len(near) else 0.0
    effects = None
    if len(at) >= 6:
        marks = np.array(at)
        beside = [attack(t) for t in np.arange(0.2, n / 50 - 0.2, 0.13) if np.abs(marks - t).min() > 0.35]
        if len(beside) >= 20:
            usual = float(np.percentile(beside, 88))
            effects = max(0.0, (sum(attack(t) > usual for t in at) / len(at) - 0.12) / 0.88)
    return {"lufs": float(lufs[-1]) if lufs else None, "speech": round(float((level > voice - 11).mean()), 2), "music": bool(music), "musicDb": round(under, 1) if under is not None else None,
            "tonal": round(tone, 2) if tone is not None else None, "onChange": round(effects, 2) if effects is not None else None,
            "confidence": 0.75 if gap.sum() >= 150 and len(at) >= 15 else 0.45}


def measure(video: Path, budget: float | None = None, text: bool = True, tell=lambda *_: None) -> dict:
    info = probe(video)
    parts, size = windows(info["seconds"], max(30.0, budget) if budget else min(480.0, max(240.0, info["seconds"] * 0.25))), small_size(info["width"], info["height"])
    changes, cuts, zooms, pixels, still, flat, scenes = [], [], [], [], [], [], 0
    total = sum(d for _, d in parts)
    for i, (start, length) in enumerate(parts):
        tell("look", i, len(parts))
        frames, events = look(video, start, length, size)
        if not frames:
            continue
        # Changes less than a sixth of a second apart are one: a flash, a fast wipe.
        kept: list[tuple[float, float]] = []
        for t, s in events:
            if s >= CHANGE and (not kept or t - kept[-1][0] > 0.16):
                kept.append((t, s))
            elif s >= CHANGE and s > kept[-1][1]:
                kept[-1] = (kept[-1][0], s)
        gray = [cv2.cvtColor(f, cv2.COLOR_RGB2GRAY) for f in frames]
        hard = [t for t, s in kept if s >= CUT]
        zooms += [{**z, "t": round(start + z["t"], 2)} for z in moves(gray, hard)]
        scenes += len(kept)
        # A slide has a mark where it starts and one where it stops: with movement all the way between them they are one change.
        busy = [0.0] + [float((cv2.absdiff(a, b) > 12).mean()) for a, b in zip(gray, gray[1:])]

        def same(a: float, b: float) -> bool:
            a, b = min(a, b), max(a, b)
            return b - a < 0.25 or (b - a < 1.2 and min(busy[int(a * RATE) + 2:int(b * RATE)] or [1]) > 0.02)
        firm: list[float] = []
        for t, s in kept:
            if not firm or s >= CUT and t - firm[-1] > 0.25 or not same(firm[-1], t):
                firm.append(t)
        # A soft change that FFmpeg saw as well is the same one.
        every = sorted(firm + [t for t in settles(gray) if not any(same(t, k) for k in firm)])
        changes += [start + t for t in every]
        cuts += [start + t for t in hard]
        looked = [cv2.resize(f, (64, 36), interpolation=cv2.INTER_AREA) for f in frames[::RATE // 2]]
        flat += looked
        pixels += [f[::2, ::2].reshape(-1, 3) for f in looked[::2]]
        edges = [0.0, *every, length]
        still += [b - a for a, b in zip(edges, edges[1:])]
    if not pixels:
        raise ValueError("The picture of this video could not be read.")
    minutes = total / 60
    quick = [z for z in zooms if z["seconds"] <= 1.3]
    ins = [z for z in quick if z["scale"] > 1] or quick
    first = min(30.0, info["seconds"])
    report = {
        "video": {**{k: info[k] for k in ("seconds", "width", "height", "fps")}, "measured": round(total, 1)},
        "changes": {"perMin": round(len(changes) / minutes, 1), "opening": round(sum(1 for t in changes if t < first) * 60 / first, 1), "cutsPerMin": round(len(cuts) / minutes, 1), "scenePerMin": round(scenes / minutes, 1),
                    "longest": round(max(still), 1), "typical": round(float(np.median(still)), 1), "confidence": round(min(0.95, 0.4 + total / 200), 2)},
        "zooms": {"perMin": round(len(quick) / minutes, 1), "seconds": round(float(np.median([z["seconds"] for z in ins])), 2) if ins else None,
                  "scale": round(float(np.median([max(z["scale"], 1 / z["scale"]) for z in ins])), 2) if ins else None, "slowPerMin": round((len(zooms) - len(quick)) / minutes, 1),
                  "confidence": round(min(0.85, 0.3 + len(quick) * 0.06), 2)},
        "colour": {**palette(np.concatenate(pixels)), "cards": cards(flat), "confidence": 0.8},
    }
    if text:
        step = max(3.0, total / 50)
        times = [round(a + step * (k + 0.5), 2) for a, d in parts for k in range(int(d // step))]
        try:
            seen = read_text(video, times, tell)
        except ImportError:
            seen = []
        except RuntimeError as e:
            # The text engine is a download of its own. Everything else can be measured without it.
            if type(e).__name__ != "OcrPackMissingError":
                raise
            seen = []
        if seen:
            words = [sum(len(WORD.findall(b["text"])) for b in f) for f in seen]
            report["captions"] = captions(seen)
            report["text"] = {"words": int(np.median(words)), "frames": len(seen)}
    tell("sound", 0, 1)
    report["sound"] = sound(video, changes, parts) if info["audio"] else None
    return report


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("video", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--seconds", type=float, help="how much of a long video is looked at (default: a quarter of it, 4 to 8 minutes)")
    ap.add_argument("--no-text", action="store_true", help="skip captions and text on the screen (faster)")
    a = ap.parse_args()
    if not a.video.is_file():
        sys.exit(f"There is no file {a.video}")
    try:
        report = measure(a.video, a.seconds, not a.no_text, lambda what, i, n: print(f"{what}: {i}/{n}", flush=True))
    except ValueError as e:
        sys.exit(str(e))
    out = json.dumps(report, indent=1, ensure_ascii=False)
    if a.out:
        a.out.parent.mkdir(parents=True, exist_ok=True)
        a.out.write_text(out, encoding="utf-8")
        print(f"report -> {a.out}")
    else:
        print(out)


if __name__ == "__main__":
    main()

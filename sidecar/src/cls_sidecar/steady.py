"""How a camera shook: the movement of the picture from frame to frame, for the effect "Steady Camera" (engine/src/seq/steady.ts).

Nothing in the recording is changed. Points that are easy to recognise are followed from one frame to the next, and what most of them
agree on is the movement of the camera: to the side, up and down, a turn, closer or further away. People and cars that move on their
own are outvoted.

    python -m cls_sidecar.steady in.mp4 out.json --width 1920 --height 1080 --fps 30 [--from 0] [--seconds 60]
"""

from __future__ import annotations

import argparse
import json
import math
import subprocess
from pathlib import Path

import cv2
import numpy as np

from .paths import resolve_ffmpeg_binary

WIDE = 640  # enough to follow a movement to a tenth of a pixel, and quick


def movement(before: np.ndarray, after: np.ndarray) -> tuple[float, float, float, float] | None:
    """Of the picture's centre in pixels, the turn in radians, and the logarithm of the change in size. None: another scene, or nothing to hold on to."""
    points = cv2.goodFeaturesToTrack(before, 260, 0.01, 9, blockSize=7)
    if points is None or len(points) < 12:
        return None
    there, ok, _ = cv2.calcOpticalFlowPyrLK(before, after, points, None, winSize=(21, 21), maxLevel=3)
    back, ok2, _ = cv2.calcOpticalFlowPyrLK(after, before, there, None, winSize=(21, 21), maxLevel=3)
    good = (ok.ravel() == 1) & (ok2.ravel() == 1) & (np.abs(back - points).reshape(-1, 2).max(axis=1) < 0.5)
    a, b = points.reshape(-1, 2)[good], there.reshape(-1, 2)[good]
    if len(a) < 12:
        return None
    m, agree = cv2.estimateAffinePartial2D(a, b, method=cv2.RANSAC, ransacReprojThreshold=1.0, maxIters=1500, confidence=0.995)
    if m is None or agree.sum() < max(10, 0.3 * len(a)):
        return None
    h, w = before.shape
    cx, cy = w / 2, h / 2
    return (float(m[0, 0] * cx + m[0, 1] * cy + m[0, 2] - cx), float(m[1, 0] * cx + m[1, 1] * cy + m[1, 2] - cy), math.atan2(m[1, 0], m[0, 0]), math.log(max(1e-6, math.hypot(m[0, 0], m[1, 0]))))


def measure(file: str, width: int, height: int, fps: float, start: float, seconds: float) -> dict:
    w, h = WIDE, max(2, round(WIDE * height / width / 2) * 2)
    first = max(0, math.floor(start * fps + 1e-6))
    at = max(0.0, (first - 0.5) / fps)
    reader = subprocess.Popen(
        [str(resolve_ffmpeg_binary()), "-hide_banner", "-loglevel", "error", *(["-ss", f"{at:.6f}"] if first else []), "-i", file, "-t", f"{seconds:.4f}", "-an", "-vf", f"scale={w}:{h}:flags=area,format=gray", "-f", "rawvideo", "-"],
        stdout=subprocess.PIPE,
    )
    assert reader.stdout
    x = y = turn = size = 0.0
    path: list[list[float]] = []
    before: np.ndarray | None = None
    total = max(1, round(seconds * fps))
    while len(raw := reader.stdout.read(w * h)) == w * h:
        now = np.frombuffer(raw, np.uint8).reshape(h, w)
        if before is not None and (m := movement(before, now)):
            x, y, turn, size = x + m[0], y + m[1], turn + m[2], size + m[3]
        path.append([round(x / w, 6), round(y / w, 6), round(turn, 6), round(size, 6)])
        before = now
        if len(path) % 60 == 0:
            print(f"steady: {min(len(path), total)}/{total}", flush=True)
    reader.wait()
    if len(path) < 2:
        raise SystemExit("No pictures could be read from this recording.")
    return {"v": 1, "fps": fps, "from": round(first / fps, 6), "path": path}


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("file")
    p.add_argument("out")
    p.add_argument("--width", type=int, required=True)
    p.add_argument("--height", type=int, required=True)
    p.add_argument("--fps", type=float, required=True)
    p.add_argument("--from", dest="start", type=float, default=0)
    p.add_argument("--seconds", type=float, default=3600)
    a = p.parse_args()
    notes = measure(a.file, a.width, a.height, a.fps, a.start, a.seconds)
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(notes, separators=(",", ":")), encoding="utf-8")
    print(f"{len(notes['path'])} pictures -> {a.out}", flush=True)


if __name__ == "__main__":
    main()

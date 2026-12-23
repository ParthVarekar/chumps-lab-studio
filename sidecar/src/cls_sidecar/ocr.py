"""On-screen text of the base footage, as zoom/label targets for the planner.

Samples the footage every `step` seconds, runs RapidOCR, and merges the same text at about the
same place across consecutive samples into one *element* with a time span. The planner refers to
elements by id; the compiler turns ids into rectangles (the LLM never invents coordinates).

Run:  uv run python -m cls_sidecar.ocr footage.mp4 --out ocr.json
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

import cv2
import numpy as np

import cls_sidecar  # noqa: F401
from cls_sidecar.paths import MODELS_DIR


def _rect_pct(box, w: int, h: int) -> dict:
    xs = [float(p[0]) for p in box]
    ys = [float(p[1]) for p in box]
    return {
        "x": round(100 * min(xs) / w, 2),
        "y": round(100 * min(ys) / h, 2),
        "w": round(100 * (max(xs) - min(xs)) / w, 2),
        "h": round(100 * (max(ys) - min(ys)) / h, 2),
    }


def _close(a: dict, b: dict, tol: float = 2.5) -> bool:
    return abs(a["x"] - b["x"]) < tol and abs(a["y"] - b["y"]) < tol and abs(a["w"] - b["w"]) < tol * 2


_ENGINE = None


class OcrPackMissingError(RuntimeError):
    """Raised when RapidOCR model weights are unavailable locally and auto-downloading is off."""

    code = "PACK_MISSING"
    pack_id = "ocr"


def _is_truthy_env(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in ("1", "true", "yes", "on")


def auto_download_allowed() -> bool:
    return not any(
        _is_truthy_env(k)
        for k in ("CLS_NO_AUTO_DOWNLOAD", "CLS_OFFLINE", "HF_HUB_OFFLINE", "CLS_PACKAGED")
    )


def find_local_ocr_models() -> list[Path]:
    """Return local RapidOCR `.onnx` model files without making any network calls."""
    override = (os.environ.get("CLS_OCR_MODELS_DIR") or "").strip()
    if override:
        custom = Path(override)
        return sorted(custom.rglob("*.onnx")) if custom.is_dir() else []

    studio_ocr = MODELS_DIR / "rapidocr"
    if studio_ocr.is_dir():
        found = sorted(studio_ocr.rglob("*.onnx"))
        if found:
            return found

    # A Python that is no virtual environment is the one the app brings along (app/scripts/pack.mts), with the models in it.
    if sys.prefix == sys.base_prefix or not (_is_truthy_env("CLS_PACKAGED") or _is_truthy_env("CLS_IGNORE_DEV_SIDECAR")):
        try:
            import rapidocr

            pkg_models = Path(rapidocr.__file__).parent / "models"
            if pkg_models.is_dir():
                found = sorted(pkg_models.rglob("*.onnx"))
                if found:
                    return found
        except Exception:
            pass
    return []


def ensure_ocr_ready() -> None:
    if find_local_ocr_models():
        return
    if not auto_download_allowed():
        raise OcrPackMissingError(
            "Screen OCR models (RapidOCR) are missing locally. Install the Screen OCR pack before running OCR."
        )


def get_engine():
    """RapidOCR, created once per process. GPU is ~4x faster (0.64 vs 2.61 s per 1080p frame, measured);
    the CUDA DLLs must be preloaded first."""
    global _ENGINE
    if _ENGINE is None:
        ensure_ocr_ready()
        import onnxruntime as ort
        from rapidocr import RapidOCR
        if _is_truthy_env("CLS_FORCE_CPU"):
            _ENGINE = RapidOCR()
            return _ENGINE
        try:
            ort.preload_dlls()
            _ENGINE = RapidOCR(params={"EngineConfig.onnxruntime.use_cuda": True})
        except Exception:  # noqa: BLE001 - fall back to CPU
            _ENGINE = RapidOCR()
    return _ENGINE


def release_engine() -> None:
    """Free the engine (GPU + host memory) before a long render; this PC runs near its memory limit."""
    global _ENGINE
    _ENGINE = None
    import gc
    gc.collect()


def read_region(frame, rect: dict, margin: float = 1.5) -> str:
    """Text OCR reads inside `rect` (frame %, plus a margin) of one frame; small crops are upscaled."""
    h, w = frame.shape[:2]
    if h <= 0 or w <= 0:
        return ""
    rx0, ry0 = rect["x"] - margin, rect["y"] - margin
    rx1, ry1 = rect["x"] + rect["w"] + margin, rect["y"] + rect["h"] + margin
    if rx0 >= 100 or ry0 >= 100 or rx1 <= 0 or ry1 <= 0:
        return ""
    x0 = max(0, min(w - 1, int(max(0, rx0) / 100 * w)))
    y0 = max(0, min(h - 1, int(max(0, ry0) / 100 * h)))
    x1 = min(w, max(x0 + 8, int(min(100, rx1) / 100 * w)))
    y1 = min(h, max(y0 + 8, int(min(100, ry1) / 100 * h)))
    crop = frame[y0:y1, x0:x1]
    if crop.size == 0 or crop.shape[0] == 0 or crop.shape[1] == 0:
        return ""
    if crop.shape[0] < 48:
        f = 48 / crop.shape[0]
        crop = cv2.resize(crop, None, fx=f, fy=f, interpolation=cv2.INTER_CUBIC)
    r = get_engine()(crop)
    return " ".join(t.strip() for t in (r.txts or [])) if r.boxes is not None else ""


def locate(frame, text: str, min_ratio: float = 0.8) -> dict | None:
    """Where `text` really is on this exact frame (rect in frame %), or None if it isn't readable there.
    OCR samples every 1.5 s, and a scrolling page moves the text between samples."""
    import difflib
    h, w = frame.shape[:2]
    r = get_engine()(frame)
    if r.boxes is None or r.txts is None:
        return None
    want = text.lower().strip()
    best, score = None, 0.0
    for box, txt in zip(r.boxes, r.txts):
        t = txt.strip().lower()
        ratio = difflib.SequenceMatcher(None, t, want).ratio()
        if t in want or want in t:
            ratio = max(ratio, 0.85 if (len(t) >= 4 and len(want) >= 4) else ratio)
        if ratio > score:
            best, score = box, ratio
    return _rect_pct(best, w, h) if best is not None and score >= min_ratio else None


# What counts as a change: a picture is compared in 40 by 60 fields, and compression alone makes smaller differences than this.
ROWS, COLUMNS, NOISE = 40, 60, 28
FULL = 0.45  # more of the picture than this has to be read again: read all of it


def _changed_fields(before: np.ndarray, now: np.ndarray) -> np.ndarray:
    h, w = now.shape
    diff = cv2.absdiff(before, now)
    rows, columns = np.arange(0, h, max(8, h // ROWS)), np.arange(0, w, max(8, w // COLUMNS))
    return np.maximum.reduceat(np.maximum.reduceat(diff, rows, axis=0), columns, axis=1) > NOISE


def _places(fields: np.ndarray, size: tuple[int, int], texts: list[tuple[str, tuple]]) -> list[list[int]] | None:
    """The parts of the picture to read again, in pixels, so large that no line of text is cut. None: all of it."""
    h, w = size
    fh, fw = max(8, h // ROWS), max(8, w // COLUMNS)
    _, _, stats, _ = cv2.connectedComponentsWithStats(cv2.dilate(fields.astype(np.uint8), np.ones((3, 3), np.uint8)), connectivity=8)
    boxes = [[max(0, x * fw - 6), max(0, y * fh - 6), min(w, (x + bw) * fw + 6), min(h, (y + bh) * fh + 6)] for x, y, bw, bh, _ in stats[1:].tolist()]
    if sum((x1 - x0) * (y1 - y0) for x0, y0, x1, y1 in boxes) > FULL * w * h:
        return None
    grown = True
    while grown:
        grown = False
        for box in boxes:
            for _, (x0, y0, x1, y1) in texts:
                if x0 < box[2] and x1 > box[0] and y0 < box[3] and y1 > box[1] and (x0 - 4 < box[0] or y0 - 4 < box[1] or x1 + 4 > box[2] or y1 + 4 > box[3]):
                    bigger = [max(0, min(box[0], x0 - 5)), max(0, min(box[1], y0 - 5)), min(w, max(box[2], x1 + 5)), min(h, max(box[3], y1 + 5))]
                    if bigger != box:
                        box[:] = bigger
                        grown = True
        for i in range(len(boxes) - 1, 0, -1):
            for j in range(i):
                p, q = boxes[i], boxes[j]
                if p[0] < q[2] and p[2] > q[0] and p[1] < q[3] and p[3] > q[1]:
                    boxes[j] = [min(p[0], q[0]), min(p[1], q[1]), max(p[2], q[2]), max(p[3], q[3])]
                    boxes.pop(i)
                    grown = True
                    break
    return None if sum((x1 - x0) * (y1 - y0) for x0, y0, x1, y1 in boxes) > FULL * w * h else boxes


def _looks(cap: cv2.VideoCapture, fps: float, duration: float, step: float, start: float = 0.0):
    """The time and the picture of each look from `start` on. Close together, reading on is much faster than jumping."""
    if step * fps > 90:
        t = start
        while t < duration:
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * fps))
            ok, frame = cap.read()
            if not ok:
                return
            yield t, frame
            t += step
        return
    k = round(start / step)
    n = int(k * step * fps)
    if n:
        cap.set(cv2.CAP_PROP_POS_FRAMES, n)
    while k * step < duration - 1e-6 and cap.grab():
        if n >= int(k * step * fps):
            ok, frame = cap.retrieve()
            if not ok:
                return
            yield k * step, frame
            k += 1
        n += 1


def _part(video: str, step: float, start: float, stop: float, threads: int, min_score: float, min_chars: int) -> dict:
    """One stretch of a video, in a process of its own."""
    global _ENGINE
    if _ENGINE is None:
        from rapidocr import RapidOCR

        _ENGINE = RapidOCR(params={"EngineConfig.onnxruntime.intra_op_num_threads": threads, "EngineConfig.onnxruntime.inter_op_num_threads": 1})
    return scan(Path(video), step, min_score, min_chars, start=start, stop=stop, told=False)


def _side_by_side(video: Path, step: float, duration: float, min_score: float, min_chars: int) -> dict | None:
    """Several stretches at the same time. Without a graphics card one reading keeps only two or three cores busy."""
    import psutil

    cores = psutil.cpu_count(logical=False) or 2
    workers = min(4, cores // 3, int(psutil.virtual_memory().available / 1.2e9))
    if workers < 2 or duration < 40:
        return None
    looks = max(1, int(duration / step))
    each = max(int(20 / step) or 1, looks // (workers * 3) + 1)  # looks in one stretch
    stretches = [(i * step, min(duration, (i + each) * step)) for i in range(0, looks + 1, each) if i * step < duration]
    t0, done, results = time.perf_counter(), 0, {}
    with ProcessPoolExecutor(max_workers=workers) as pool:
        jobs = {pool.submit(_part, str(video), step, a, b, max(1, cores // workers), min_score, min_chars): i for i, (a, b) in enumerate(stretches)}
        for job in as_completed(jobs):
            results[jobs[job]] = job.result()
            done += results[jobs[job]]["samples"]
            print(f"look: {done}/{looks}", file=sys.stderr, flush=True)
    # What is there at the end of one stretch and at the beginning of the next is the same text.
    out = {**results[0], "elements": []}
    for i in range(len(stretches)):
        edge, before = stretches[i][0], [e for e in out["elements"] if abs(e["to"] - stretches[i][0]) < step * 0.6]
        for e in results[i]["elements"]:
            same = next((b for b in before if e["from"] - edge < step * 0.6 and b["text"] == e["text"] and _close(b["rect"], e["rect"])), None)
            if same:
                same["to"] = e["to"]
                before.remove(same)
            else:
                out["elements"].append(e)
    for i, e in enumerate(out["elements"]):
        e["id"] = f"o{i}"
    for k in ("samples", "read_whole", "read_area"):
        out[k] = round(sum(r[k] for r in results.values()), 1)
    out["seconds"] = round(time.perf_counter() - t0, 1)
    return out


def scan(video: Path, step: float = 1.5, min_score: float = 0.8, min_chars: int = 2, everything: bool = False, start: float = 0.0, stop: float | None = None, told: bool = True) -> dict:
    """The text of a recording and when it is there. A screen mostly stands still, so after the first look only what changed is
    read again (`everything`: read each picture as a whole, to compare)."""
    if step <= 0:
        raise ValueError(f"step must be positive, got {step}")
    if told and not everything and stop is None and _is_truthy_env("CLS_FORCE_CPU"):
        ensure_ocr_ready()
        probe = cv2.VideoCapture(str(video))
        length = probe.get(cv2.CAP_PROP_FRAME_COUNT) / (probe.get(cv2.CAP_PROP_FPS) or 30) if probe.isOpened() else 0
        probe.release()
        if together := _side_by_side(video, step, length, min_score, min_chars):
            return together
    engine = get_engine()
    cap = cv2.VideoCapture(str(video))
    if not cap.isOpened():
        cap.release()
        raise RuntimeError(f"cannot open video: {video}")
    engine(np.full((64, 64, 3), 255, np.uint8))  # its parts are only there after the first picture
    finder = getattr(engine, "text_det", None)
    usual = (finder.limit_type, finder.limit_side_len) if finder is not None and hasattr(finder, "limit_type") else None
    try:
        fps = cap.get(cv2.CAP_PROP_FPS) or 30
        n_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        duration = n_frames / fps
        w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        if w <= 0 or h <= 0:
            raise RuntimeError(f"invalid video dimensions {w}x{h} for {video}")
        if usual:
            finder.limit_type, finder.limit_side_len = "max", 1920  # (it enlarges small pictures by itself, which makes a small place cost as much as a large one)

        def read(picture: np.ndarray, x: int = 0, y: int = 0) -> list[tuple[str, tuple]]:
            r, out = engine(picture, use_cls=False), []
            if r.boxes is not None and r.txts is not None and r.scores is not None:
                for box, txt, score in zip(r.boxes, r.txts, r.scores):
                    txt = txt.strip()
                    if score >= min_score and len(txt) >= min_chars:
                        xs, ys = [float(p[0]) + x for p in box], [float(p[1]) + y for p in box]
                        out.append((txt, (int(min(xs)), int(min(ys)), int(max(xs) + 0.999), int(max(ys) + 0.999))))
            return out

        elements: list[dict] = []  # open and closed tracks

        def note(when: float, there: list[tuple[str, tuple]]) -> None:
            for txt, (x0, y0, x1, y1) in there:
                rect = _rect_pct([(x0, y0), (x1, y1)], w, h)
                match = next((e for e in elements if e["text"] == txt and e["to"] >= when - step * 1.01 and _close(e["rect"], rect)), None)
                if match:
                    match["to"] = max(match["to"], round(when, 2))
                else:
                    elements.append({"id": f"o{len(elements)}", "text": txt, "rect": rect, "from": round(when, 2), "to": round(when, 2)})

        t0 = time.perf_counter()
        samples, whole, area, shown = 0, 0, 0.0, 0
        until = duration if stop is None else min(stop, duration)
        texts: list[tuple[str, tuple]] = []
        seen: np.ndarray | None = None  # each part of the picture as it was when it was read last
        total = max(1, int(duration / step))
        moving: list[float] = []  # looks at a new picture that has not come to rest yet
        last: np.ndarray | None = None
        for t, frame in _looks(cap, fps, until, step, start):
            samples += 1
            if told and samples * 20 // total > shown:
                shown = samples * 20 // total
                print(f"look: {samples}/{total}", file=sys.stderr, flush=True)
            grey = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            fields = _changed_fields(seen, grey) if seen is not None and not everything else None
            places = _places(fields, (h, w), texts) if fields is not None else None
            at = [t]
            if places is None:
                if fields is not None:
                    # While something scrolls there is nothing to read. It is read when it rests, or after a moment in any case.
                    rests = bool(moving) and float(_changed_fields(last, grey).mean()) < 0.2
                    last = grey
                    if not rests and len(moving) < 3 and t + step < until:
                        moving.append(t)
                        # The bar at the top and the one at the bottom are still there while the page between them moves.
                        fh, fw = max(8, h // ROWS), max(8, w // COLUMNS)
                        note(t, [q for q in texts if not fields[q[1][1] // fh : (q[1][3] - 1) // fh + 1, q[1][0] // fw : (q[1][2] - 1) // fw + 1].any()])
                        continue
                    at = [*(moving[-1:] if rests else []), t]
                texts, seen, whole, area = read(frame), grey, whole + 1, area + 1
            else:
                for x0, y0, x1, y1 in places:
                    texts = [q for q in texts if not (x0 <= (q[1][0] + q[1][2]) / 2 <= x1 and y0 <= (q[1][1] + q[1][3]) / 2 <= y1)] + read(frame[y0:y1, x0:x1], x0, y0)
                    seen[y0:y1, x0:x1] = grey[y0:y1, x0:x1]
                    area += (x1 - x0) * (y1 - y0) / (w * h)
            moving = []
            for when in at:
                note(when, texts)
    finally:
        cap.release()
        if usual:
            finder.limit_type, finder.limit_side_len = usual
    # An element seen at t is assumed visible until the next sample.
    for e in elements:
        e["to"] = round(min(duration, e["to"] + step), 2)
    return {
        "video": str(video), "width": w, "height": h, "duration": round(duration, 2), "step": step,
        "samples": samples, "read_whole": whole, "read_area": round(area, 1), "seconds": round(time.perf_counter() - t0, 1), "elements": elements,
    }


def is_overlay(e: dict) -> bool:
    """Heuristic for text the *editor* added (kinetic words, logos, step headers) rather than the UI.

    UI text in a 1080p screen recording is 2-5 % of frame height; overlays are big and short, or
    pinned to the top edge like the yellow step headers.
    """
    r = e["rect"]
    return r["h"] >= 6.5 and (len(e["text"].split()) <= 3 or r["y"] < 8)


def elements_between(ocr: dict, start: float, end: float, limit: int = 40, include_overlays: bool = False) -> list[dict]:
    """UI text elements visible at some point in [start, end), largest first (likely titles/buttons)."""
    vis = [e for e in ocr["elements"] if e["from"] < end and e["to"] > start and (include_overlays or not is_overlay(e))]
    vis.sort(key=lambda e: -(e["rect"]["w"] * e["rect"]["h"]))
    return vis[:limit]


def _emit_cli_error(exc: BaseException) -> None:
    payload = {
        "code": getattr(exc, "code", type(exc).__name__),
        "packId": getattr(exc, "pack_id", None),
        "message": str(exc).strip() or type(exc).__name__,
    }
    print(f"CLS_ERROR_JSON:{json.dumps(payload, ensure_ascii=False)}", file=sys.stderr)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("video", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--step", type=float, default=1.5)
    args = ap.parse_args()
    try:
        result = scan(args.video, args.step)
    except Exception as exc:
        if _is_truthy_env("CLS_DEBUG_TRACEBACK"):
            raise
        _emit_cli_error(exc)
        sys.exit(2)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"{result['samples']} samples, {len(result['elements'])} text elements in {result['seconds']} s")


if __name__ == "__main__":
    main()

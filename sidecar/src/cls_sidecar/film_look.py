"""Look at pictures and recordings for the film director: which text is on them, and where.

    python -m cls_sidecar.film_look files.json out.json     files.json: [{"id": "shot", "path": "…", "video": true}]

For a recording a handful of moments are read. A line counts when it is there in most of them, because the film may show any
part of the recording. A small JPEG of the clearest moment is saved next to the output, for a model that can see.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2

from .ocr import _rect_pct, get_engine

MOMENTS = 5


def frames(path: Path, video: bool) -> tuple[list[tuple[float, object]], float]:
    if not video:
        img = cv2.imread(str(path))
        if img is None:
            raise RuntimeError(f"cannot read {path.name}")
        return [(0.0, img)], 0.0
    cap = cv2.VideoCapture(str(path))
    try:
        if not cap.isOpened():
            raise RuntimeError(f"cannot open {path.name}")
        fps, n = cap.get(cv2.CAP_PROP_FPS) or 30, int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        out = []
        for k in range(MOMENTS):
            t = (k + 0.5) / MOMENTS * n / fps
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * fps))
            ok, frame = cap.read()
            if ok:
                out.append((t, frame))
        if not out:
            raise RuntimeError(f"no frames in {path.name}")
        return out, n / fps
    finally:
        cap.release()


def look(path: Path, video: bool, still: Path) -> dict:
    engine, (shots, duration) = get_engine(), frames(path, video)
    lines: dict[str, dict] = {}
    best, best_i = -1, 0
    for i, (_, img) in enumerate(shots):
        h, w = img.shape[:2]
        small = cv2.resize(img, (1920, round(h * 1920 / w)), interpolation=cv2.INTER_AREA) if w > 1920 else img
        sh, sw = small.shape[:2]
        r = engine(small)
        found = 0
        for box, txt, score in zip(r.boxes if r.boxes is not None else [], r.txts or [], r.scores or []):
            text = " ".join(txt.split())
            if score < 0.8 or len(text) < 2:
                continue
            found += 1
            rect = _rect_pct(box, sw, sh)
            line = lines.setdefault(text, {"text": text, "seen": 0, "box": None})
            line["seen"] += 1
            line["box"] = {k: round(v / 100, 4) for k, v in rect.items()}
        if found > best:
            best, best_i = found, i
    t, img = shots[best_i]
    h, w = img.shape[:2]
    cv2.imwrite(str(still), cv2.resize(img, (960, round(h * 960 / w)), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 82])
    need = 1 if len(shots) == 1 else max(2, len(shots) // 2)
    return {
        "aspect": round(w / h, 4), "duration": round(duration, 2), "at": round(t, 2), "still": still.name,
        "reads": [{"text": x["text"], "box": x["box"]} for x in lines.values() if x["seen"] >= need],
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("files", type=Path)
    ap.add_argument("out", type=Path)
    a = ap.parse_args()
    a.out.parent.mkdir(parents=True, exist_ok=True)
    done = {}
    todo = json.loads(a.files.read_text(encoding="utf-8"))
    for i, f in enumerate(todo):
        try:
            done[f["id"]] = look(Path(f["path"]), bool(f.get("video")), a.out.parent / f"{f['id']}.jpg")
        except RuntimeError as e:
            done[f["id"]] = {"error": str(e)}
        print(f"looked: {i + 1}/{len(todo)} {f['id']}", flush=True)
    a.out.write_text(json.dumps(done, indent=1, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()

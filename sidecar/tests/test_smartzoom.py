"""Unit and dataset precision tests for clickless smart zoom (T-0046)."""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np

from cls_sidecar.footage import Motion
from cls_sidecar.smartzoom import (
    choose_zooms,
    compute_zoom_box,
    is_chrome_box,
    merge_typed_lines,
    propose_smart_zooms,
    run_project,
)

RAW_LOOP_DIR = Path(r"D:\ChumpsLabStudio\projects\raw-loop-kokoro")
FIXTURE_PATH = Path(__file__).resolve().parent / "fixtures" / "smartzoom_cues_raw_loop.json"


def _boxes_overlap_or_close(a: dict[str, float], b: dict[str, float], margin: float = 6.0) -> bool:
    return (
        a["x"] < b["x"] + b["w"] + margin
        and a["x"] + a["w"] + margin > b["x"]
        and a["y"] < b["y"] + b["h"] + margin
        and a["y"] + a["h"] + margin > b["y"]
    )


def _line(i: str, text: str, y: float, start: float, end: float, w: float = 14.0) -> dict:
    return {"id": i, "text": text, "rect": {"x": 20.0, "y": y, "w": w, "h": 4.0}, "from": start, "to": end}


class LiveCodingTests(unittest.TestCase):
    """Code that is typed while it is explained: the most common kind of tutorial."""

    def test_a_line_being_typed_is_one_line(self) -> None:
        got = merge_typed_lines([
            _line("a", "while", 24, 6.0, 6.5, 5), _line("b", "while count", 24, 6.5, 7.0, 11),
            _line("c", "while count > 0:|", 24, 7.0, 12.0), _line("d", "while count > 0:", 24, 12.0, 30.0),
            _line("e", "print(count)", 28, 9.0, 30.0),
        ])
        self.assertEqual([(g["text"], g["from"], g["to"]) for g in got], [("while count > 0:", 6.0, 30.0), ("print(count)", 9.0, 30.0)])

    def test_zoom_lands_on_the_line_that_was_just_typed(self) -> None:
        say = [("First,", 3.7, 4.1), ("set", 4.1, 4.3), ("the", 4.3, 4.4), ("count", 4.4, 4.8), ("to10.", 4.8, 5.4),
               ("Here's", 9.0, 9.3), ("the", 9.3, 9.4), ("while", 9.4, 9.9), ("loop.", 9.9, 10.6)]
        words = [{"text": x, "start": a, "end": b} for x, a, b in say]
        elements = [_line("a", "count = 10", 16, 3.5, 30.0, 9), _line("b", "while", 24, 8.4, 8.9, 5), _line("c", "while count > 0:", 24, 8.9, 30.0)]
        got = propose_smart_zooms(words=words, elements=elements, motion_segs=[], duration=30.0)["proposals"]
        self.assertEqual([p["targetText"] for p in got], ["count = 10", "while count > 0:"])
        self.assertGreaterEqual(got[1]["start"] - got[0]["end"], 2.5 - 1e-6)

    def test_a_lone_digit_is_not_a_match(self) -> None:
        words = [{"text": t, "start": 5 + i * 0.3, "end": 5.3 + i * 0.3} for i, t in enumerate("then we take one away.".split())]
        self.assertEqual(propose_smart_zooms(words=words, elements=[_line("a", "sleep(1)", 36, 4.0, 30.0, 7)], motion_segs=[], duration=30.0)["proposals"], [])

    def test_staying_on_a_line_is_one_zoom_and_near_misses_are_kept(self) -> None:
        def c(start: float, end: float, score: float, oid: str) -> dict:
            return {"start": start, "end": end, "score": score, "ocrId": oid, "matchedTokens": [], "kind": "zoom"}
        got = choose_zooms([c(4.0, 6.6, 0.9, "a"), c(8.9, 11.3, 0.8, "b"), c(10.6, 13.3, 0.85, "b"), c(14.6, 19.0, 1.0, "d")], min_gap=2.5, limit=12)
        self.assertEqual([(g["ocrId"], g["start"]) for g in got], [("a", 4.0), ("b", 8.9), ("d", 14.6)])
        self.assertTrue(all(q["start"] - p["end"] >= 2.5 - 1e-6 for p, q in zip(got, got[1:])))


class SmartZoomTests(unittest.TestCase):
    def test_synthetic_chrome_scroll_and_frame_diff(self) -> None:
        words = [
            {"text": "File", "start": 0.4, "end": 0.9},
            {"text": "open", "start": 0.9, "end": 1.3},
            {"text": "Click", "start": 2.2, "end": 2.6},
            {"text": "Settings", "start": 2.6, "end": 3.2},
            {"text": "Look", "start": 7.0, "end": 7.4},
            {"text": "now", "start": 7.4, "end": 7.9},
        ]
        elements = [
            # Chrome menu at y=2% -> must be ignored even though spoken text says "File"
            {"id": "c1", "text": "File Edit View", "rect": {"x": 1.0, "y": 2.0, "w": 18.0, "h": 2.2}, "from": 0.0, "to": 4.0},
            # Content button active during [2.0, 5.5] even though scroll happens [2.0, 2.5]
            {"id": "s1", "text": "Settings Panel", "rect": {"x": 38.0, "y": 42.0, "w": 16.0, "h": 4.0}, "from": 2.0, "to": 5.5},
        ]
        # Scroll occurs between 2.0 and 2.5 -> proposal for Settings must shift >= 2.72
        motion_segs = [[2.0, 2.5, 0.14]]

        with tempfile.TemporaryDirectory() as td:
            vid = Path(td) / "ui.mp4"
            writer = cv2.VideoWriter(str(vid), cv2.VideoWriter_fourcc(*"mp4v"), 10, (320, 180))
            base = np.full((180, 320, 3), 24, dtype=np.uint8)
            changed = base.copy()
            # Draw distinct non-chrome UI change at center-right around t >= 7.2s
            cv2.rectangle(changed, (140, 70), (200, 105), (240, 240, 240), -1)
            for f in range(100):
                writer.write(changed if f >= 72 else base)
            writer.release()

            res = propose_smart_zooms(
                words=words,
                elements=elements,
                motion_segs=motion_segs,
                duration=10.0,
                video_path=vid,
                min_gap=1.0,
            )

        props = res["proposals"]
        self.assertGreaterEqual(len(props), 2)
        # No chrome box anywhere in proposals
        for p in props:
            self.assertFalse(is_chrome_box(p["targetBox"], p["targetText"]), f"Targeted chrome: {p}")
            # Strictly avoid scroll interval [2.0, 2.5]
            self.assertFalse(p["start"] < 2.48 and p["end"] > 2.02, f"Landed mid-scroll: {p}")
            # Normalized 16:9 camera box clamped inside [0, 100]
            zb = p["zoomBox"]
            self.assertGreaterEqual(zb["x"], 0.0)
            self.assertGreaterEqual(zb["y"], 0.0)
            self.assertLessEqual(zb["x"] + zb["w"], 100.01)
            self.assertLessEqual(zb["y"] + zb["h"], 100.01)

        settings_hits = [p for p in props if "Settings" in p["targetText"]]
        self.assertEqual(len(settings_hits), 1)
        self.assertGreaterEqual(settings_hits[0]["start"], 2.7)

        diff_hits = [p for p in props if p["source"] == "frame-diff"]
        self.assertEqual(len(diff_hits), 1)

    @unittest.skipUnless(RAW_LOOP_DIR.exists(), "raw-loop-kokoro fixture missing on D:")
    def test_raw_loop_kokoro_precision_and_no_mid_scroll(self) -> None:
        os.environ["CLS_OFFLINE"] = "1"
        os.environ["HF_HUB_OFFLINE"] = "1"

        fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
        cues = fixture["cues"]
        self.assertEqual(len(cues), 20)

        res = run_project(RAW_LOOP_DIR)
        self.assertTrue(res["ok"])
        self.assertEqual(res["mode"], "offline-deterministic")
        props = res["proposals"]
        self.assertGreaterEqual(len(props), 6, f"Expected >= 6 proposals, got {len(props)}")

        segs = Motion(RAW_LOOP_DIR).segs
        hits = 0
        for p in props:
            # 1. Zero mid-scroll overlaps
            for m0, m1, _ in segs:
                self.assertFalse(
                    p["start"] < m1 - 0.02 and p["end"] > m0 + 0.02,
                    f"Proposal {p['id']} [{p['start']}..{p['end']}] overlaps motion [{m0}..{m1}]",
                )
            # 2. Zero window chrome targets
            self.assertFalse(is_chrome_box(p["targetBox"], p["targetText"]), f"Chrome target: {p}")

            # 3. Check alignment precision against the 20 hand-labelled cues
            matching_cues = [c for c in cues if p["start"] <= c["to"] + 1.0 and p["end"] >= c["from"] - 1.0]
            matched = False
            for c in matching_cues:
                txt_ok = any(sub.lower() in p["targetText"].lower() for sub in c["validTargets"])
                box_ok = _boxes_overlap_or_close(p["targetBox"], c["allowedBox"], margin=6.0)
                if txt_ok or box_ok:
                    matched = True
                    break
            if matched:
                hits += 1

        precision = hits / len(props)
        self.assertGreaterEqual(precision, 0.80, f"Precision {precision:.2f} below 0.80 ({hits}/{len(props)})")

    def test_compute_zoom_box_stays_in_frame(self) -> None:
        for tbox in [
            {"x": 1.0, "y": 15.0, "w": 10.0, "h": 3.0},
            {"x": 70.0, "y": 82.0, "w": 20.0, "h": 4.0},
        ]:
            zb = compute_zoom_box(tbox)
            self.assertGreaterEqual(zb["x"], 0.0)
            self.assertGreaterEqual(zb["y"], 0.0)
            self.assertLessEqual(zb["x"] + zb["w"], 100.01)
            self.assertLessEqual(zb["y"] + zb["h"], 100.01)
            self.assertEqual(zb["w"], zb["h"])


if __name__ == "__main__":
    unittest.main()

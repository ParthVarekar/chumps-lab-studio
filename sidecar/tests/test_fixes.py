"""Regression tests for sidecar fixes (offline, sandbox-safe)."""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

import httpx
import numpy as np
import pytest

from cls_sidecar import asr, footage, gateway, ingest, memelib, ocr, paths, planner, prototype, qa
from cls_sidecar.compiler import Composer, compile_plan
from cls_sidecar.gateway import PLANNER_BACKUP, PLANNER_FREE, GatewayError, OpenRouterGateway
from cls_sidecar.merge import preserve_user_edits
from cls_sidecar.planner import BeatSheet, PlannedBeat, PlannedVisual, VisualPlan


def _words(text: str, start: float = 0.0, step: float = 0.4) -> list[dict]:
    return [{"text": w, "start": round(start + i * step, 3), "end": round(start + i * step + 0.3, 3)}
            for i, w in enumerate(text.split())]


def _vis(**kw) -> PlannedVisual:
    base = dict(beat=0, device="kinetic_caption", anchor_word=0, reason="test")
    return PlannedVisual(**{**base, **kw})


# ------------------------------------------------------------------ paths / memelib
def test_ensure_free_space_walks_to_existing_ancestor(tmp_path: Path):
    free = paths.ensure_free_space(tmp_path / "does" / "not" / "exist", min_free=1)
    assert free > 0


def test_memelib_exact_id_and_zip_slip(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(memelib, "ROOT", tmp_path)
    (tmp_path / "catalog.json").write_text(json.dumps({
        "memes": [
            {"id": "thumbs-up", "kind": "sticker", "file": "stickers/thumbs-up.webp", "tags": ["good"], "sound": "confirm", "licence": "CC-BY-4.0", "credit": "x"},
        ],
        "sounds": {},
    }), encoding="utf-8")
    lib = memelib.MemeLib()
    hit = lib.match("thumbs-up", "unrelated reason text")
    assert hit is not None and hit["id"] == "thumbs-up"
    # Word-overlap fallback should also match hyphenated id words
    hit2 = lib.match("thumbs good", "thumbs")
    assert hit2 is not None and hit2["id"] == "thumbs-up"

    evil_zip = tmp_path / "evil.zip"
    with zipfile.ZipFile(evil_zip, "w") as z:
        z.writestr("../../escaped.wav", b"evil")
    assert memelib._extract_first_audio(evil_zip, tmp_path / "out") is None
    assert not (tmp_path.parent / "escaped.wav").exists()


# ------------------------------------------------------------------ planner
def test_planned_visual_optional_fields_default_none_and_normalize_beats():
    pv = PlannedVisual(beat=0, device="title", anchor_word=0, reason="intro")
    assert pv.end_word is None and pv.color is None and pv.mood is None
    assert planner.usage_of({"usage": None}) == {"model": None, "prompt_tokens": None, "completion_tokens": None, "reasoning_tokens": None}
    norm = planner._normalize_beats(BeatSheet(beats=[
        PlannedBeat(first_word=0, intent="a", pacing="standard", tone="neutral"),
        PlannedBeat(first_word=99, intent="b", pacing="standard", tone="neutral"),
        PlannedBeat(first_word=99, intent="dup", pacing="standard", tone="neutral"),
    ]), 10)
    assert [b.first_word for b in norm.beats] == [0, 9]


# ------------------------------------------------------------------ compiler
def test_compiler_clamps_out_of_range_words_and_invalid_outputs(tmp_path: Path):
    words = _words("-5 percent score")
    sheet = BeatSheet(beats=[PlannedBeat(first_word=0, intent="t", pacing="standard", tone="neutral")])
    plan = VisualPlan(visuals=[
        _vis(device="title", anchor_word=999, text="End"),
        _vis(device="section_header", anchor_word=0, text="1. "),  # strips to empty -> dropped
        _vis(device="kinetic_caption", anchor_word=1, text="   "),  # whitespace -> falls back to word[1] "percent"
        _vis(device="gauge", anchor_word=0, stats=[planner.Stat(label="Score", value=-5)], max_value=-1),
    ])
    out = compile_plan(words, sheet, plan, {"elements": [], "step": 1.5, "duration": 10.0}, 10.0, tmp_path)
    layers = out.edd["beats"][0]["layers"]
    assert all(l["props"].get("text", "ok") != "" for l in layers)
    gauge = next(l for l in layers if l["component"] == "Gauge")
    assert gauge["props"]["max"] > 0 and gauge["props"]["min"] < gauge["props"]["max"]


def test_compiler_section_header_guard_and_number_spoken(tmp_path: Path):
    words = _words("it scored three points today right now")
    c = Composer(words, BeatSheet(beats=[PlannedBeat(first_word=0, intent="t", pacing="standard", tone="neutral")]),
                 VisualPlan(visuals=[]), {"elements": [], "step": 1.5, "duration": 10.0}, 10.0, tmp_path)
    assert c.number_spoken(3, 0, 10)
    assert not c.number_spoken(3.7, 0, 10)
    assert not c.number_spoken(-3, 0, 10)

    # Dropped section_header due to existing Title must not prematurely kill an earlier header
    sheet = BeatSheet(beats=[
        PlannedBeat(first_word=0, intent="a", pacing="standard", tone="neutral"),
        PlannedBeat(first_word=3, intent="b", pacing="standard", tone="neutral"),
    ])
    plan = VisualPlan(visuals=[
        _vis(beat=0, device="section_header", anchor_word=0, text="Step One"),
        _vis(beat=1, device="title", anchor_word=3, text="Big Title"),
        _vis(beat=1, device="section_header", anchor_word=4, text="Dropped Header"),
    ])
    out = compile_plan(words, sheet, plan, {"elements": [], "step": 1.5, "duration": 10.0}, 10.0, tmp_path)
    h0 = next(l for l in out.edd["beats"][0]["layers"] if l["component"] == "Header")
    assert "exit" not in h0


# ------------------------------------------------------------------ merge
def test_merge_unique_kept_ids_clamps_times_and_keeps_sfx_and_markers():
    old = {
        "format": {"fps": 30},
        "markers": [{"id": "mk1", "at": 1.0, "label": "note"}],
        "audio": {"sfx": [{"id": "sfx1", "src": "media/sfx/a.wav", "at": 1.0, "volume": 0.5, "meta": {"origin": "user", "locked": True}}]},
        "beats": [{
            "id": "b1", "start": 2.0, "end": 5.0,
            "camera": [], "moods": [],
            "layers": [
                {"id": "u1", "component": "Title", "space": "screen", "box": {"x": 10, "y": 10, "w": 20, "h": 10}, "enter": {"at": 0.0, "preset": "cut", "durationFrames": 0}, "meta": {"origin": "user", "locked": False}},
                {"id": "u1-off", "component": "Title", "space": "screen", "box": {"x": 50, "y": 50, "w": 20, "h": 10}, "enter": {"at": 0.5, "preset": "cut", "durationFrames": 0}, "meta": {"origin": "user", "locked": True, "disabled": True}},
            ],
        }],
    }
    new = {
        "format": {"fps": 30},
        "markers": [],
        "audio": {"sfx": [{"id": "sfx1", "src": "media/sfx/b.wav", "at": 0.5, "volume": 0.5, "meta": {"origin": "ai", "locked": False}}]},
        "beats": [{
            "id": "b1", "start": 3.0, "end": 8.0,
            "camera": [], "moods": [],
            "layers": [
                {"id": "u1", "component": "Header", "space": "screen", "box": {"x": 80, "y": 80, "w": 10, "h": 10}, "enter": {"at": 0.0, "preset": "cut", "durationFrames": 0}, "meta": {"origin": "ai", "locked": False}},
                {"id": "u1-kept", "component": "Header", "space": "screen", "box": {"x": 80, "y": 10, "w": 10, "h": 10}, "enter": {"at": 0.0, "preset": "cut", "durationFrames": 0}, "meta": {"origin": "ai", "locked": False}},
                {"id": "ai-under-off", "component": "CodeBlock", "space": "screen", "box": {"x": 50, "y": 50, "w": 20, "h": 10}, "enter": {"at": 0.0, "preset": "cut", "durationFrames": 0}, "meta": {"origin": "ai", "locked": False}},
            ],
        }],
    }
    merged, _ = preserve_user_edits(old, new)
    ids = [l["id"] for l in merged["beats"][0]["layers"]]
    assert len(ids) == len(set(ids)), f"duplicate layer ids: {ids}"
    assert "ai-under-off" in ids, "disabled kept layer must not drop live AI layers"
    assert all(l["enter"]["at"] >= 0.0 for l in merged["beats"][0]["layers"])
    assert len(merged["audio"]["sfx"]) == 2
    assert len(merged["markers"]) == 1


# ------------------------------------------------------------------ gateway
def test_gateway_http_date_retry_after_final_403_and_timeout(monkeypatch):
    monkeypatch.setattr(gateway, "_restricted_until", {})
    monkeypatch.setattr(gateway.time, "sleep", lambda _: None)

    class Resp:
        def __init__(self, status, data, headers=None):
            self.status_code, self._data, self.headers, self.text = status, data, headers or {}, json.dumps(data)
        def json(self):
            return self._data

    calls = []
    seq = [
        httpx.ReadTimeout("timed out"),
        Resp(429, {"error": "rate limited"}, {"Retry-After": "Wed, 21 Oct 2015 07:28:00 GMT"}),
        Resp(403, {"error": {"code": 403, "message": f"{PLANNER_FREE} only available on agentic harnesses"}}),
        Resp(200, {"choices": [{"message": {"content": "prose\n```json\n{\"ok\": 1}\n```"}}], "usage": None}),
    ]

    class Client:
        def post(self, path, json):
            calls.append(dict(json))
            item = seq.pop(0)
            if isinstance(item, Exception):
                raise item
            return item

    gw = OpenRouterGateway.__new__(OpenRouterGateway)
    gw._local = None
    gw._client = Client()
    gw.max_retries = 2
    gw._log = lambda entry: None
    out, _ = gw.json_schema_chat(PLANNER_FREE, [], "test", {})
    assert out == {"ok": 1}
    assert calls[-1]["model"] == PLANNER_BACKUP
    assert gateway._short({"error": "plain string"}) == "plain string"


# ------------------------------------------------------------------ ingest, asr, footage, ocr, qa, prototype
def test_ingest_rejects_traversal_and_non_finite_loudness(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(ingest, "PROJECTS_DIR", tmp_path)
    with pytest.raises(ValueError):
        ingest.ingest("../evil", [], tmp_path / "a.wav")

    class FakeProc:
        returncode = 0
        stderr = '{"input_i": "-inf", "input_tp": "-inf", "input_lra": "0.00"}'
    monkeypatch.setattr(ingest.subprocess, "run", lambda *a, **k: FakeProc())
    assert ingest.loudness(tmp_path / "silent.m4a") == {}


def test_asr_tokens_non_negative_and_footage_60fps_segments():
    ws = asr.tokens_to_words([" hello", " world"], [1.0, 2.5], offset=0.0, chunk_end=2.0)
    assert all(w.end >= w.start for w in ws)
    segs = footage.segments([[0.05, 0.2, 0.0, 0.0], [0.10, 0.2, 0.0, 0.0]])
    assert segs and segs[0][0] >= 0.0


def test_spoken_numbers_are_their_own_words():
    tokens = [" set", " the", " count", " to", "1", "0", ".", " It", " hit", "s", "0", " in", " an", " mp", "4", " with", " Python", "3"]
    ws = asr.tokens_to_words(tokens, [i * 0.2 for i in range(len(tokens))], offset=0.0, chunk_end=4.0)
    assert " ".join(w.text for w in ws) == "set the count to 10. It hits 0 in an mp4 with Python3"


def test_ocr_guards_and_qa_disabled_and_write_markdown(tmp_path: Path):
    frame = np.zeros((100, 100, 3), dtype=np.uint8)
    assert ocr.read_region(frame, {"x": 110, "y": 110, "w": 5, "h": 5}) == ""

    edd = {
        "format": {"fps": 30},
        "beats": [{
            "id": "b1", "start": 0.0, "end": 5.0,
            "camera": [], "moods": [],
            "layers": [
                {"id": "c1", "component": "CodeBlock", "space": "screen", "box": {"x": 10, "y": 10, "w": 50, "h": 50},
                 "props": {"code": "x = 1"}, "enter": {"at": 0.2, "preset": "fade", "direction": "center", "durationFrames": 6}, "meta": {"reason": "r1"}},
                {"id": "t1", "component": "Terminal", "space": "screen", "box": {"x": 10, "y": 10, "w": 50, "h": 50},
                 "props": {"command": "ls"}, "enter": {"at": 0.2, "preset": "fade", "direction": "center", "durationFrames": 6}, "meta": {"disabled": True, "reason": "r2"}},
            ],
        }],
    }
    geo = qa.geometry(edd)
    assert not any(i["type"] == "overlap" for i in geo["issues"]), "disabled layer must not trigger overlap"
    assert qa.geometry({"beats": [{"id": "b1", "start": 0.0, "end": 0.0, "layers": [], "camera": [], "moods": []}]})["pacing"]["events"] == 0

    rep = {
        "render": "out.mp4", "duration_s": 5.0, "beats": 1, "layers": 2, "camera_moves": 0, "moods": 0, "planned_visuals": 2,
        "geometry": geo, "asset_hits": [], "asset_misses": [], "dropped": [], "vl_sheets": [], "vl_issues": [],
        "timings_s": {}, "render_stats": {}, "requests": [],
    }
    prototype.write_markdown(tmp_path, rep, edd, [])
    assert (tmp_path / "prototype_report.md").exists()

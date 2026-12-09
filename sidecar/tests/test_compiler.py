"""Offline tests for the compiler's rules (no footage, no AI requests).

Run:  uv run --with pytest pytest tests -q   (from sidecar/)

Without a footage file the edge detector sees nothing (busyness 0), so these tests isolate the
OCR-based rules: fact guards, text coverage, duplicate-of-footage checks and label placement.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from cls_sidecar.compiler import CAPTION_PREFER, CAPTION_SAFE_BOTTOM_Y, CAPTION_SLOTS, MIN_ZOOM_GAP_S, Composer, auto_edit_steps, compile_plan
from cls_sidecar.planner import AutoIntentChoice, AutoIntentPlan, BeatSheet, PlannedBeat, PlannedVisual, VisualPlan, _ocr_block, _planner_tool, is_window_chrome, plan_topup, plan_visuals
from cls_sidecar.prototype import estimate_request_timeout_s, run_topup_with_grace


def words_from(text: str, start: float = 0.0, step: float = 0.4) -> list[dict]:
    return [{"text": w, "start": round(start + i * step, 3), "end": round(start + i * step + 0.3, 3)}
            for i, w in enumerate(text.split())]


def el(i: str, text: str, x: float, y: float, w: float, h: float, t0: float = 0.0, t1: float = 60.0) -> dict:
    return {"id": i, "text": text, "rect": {"x": x, "y": y, "w": w, "h": h}, "from": t0, "to": t1}


def visual(**kw) -> PlannedVisual:
    base = dict(beat=0, device="kinetic_caption", anchor_word=0, end_word=None, text=None, brand=None,
                ocr_target=None, color=None, mood=None, reason="test")
    return PlannedVisual(**{**base, **kw})


def composer(tmp_path: Path, words: list[dict], elements: list[dict]) -> Composer:
    sheet = BeatSheet(beats=[PlannedBeat(first_word=0, intent="t", pacing="standard", tone="neutral")])
    return Composer(words, sheet, VisualPlan(visuals=[]), {"elements": elements, "step": 1.5, "duration": 30.0}, 30.0, tmp_path)


def compile_one(tmp_path: Path, words: list[dict], elements: list[dict], visuals: list[PlannedVisual]):
    sheet = BeatSheet(beats=[PlannedBeat(first_word=0, intent="t", pacing="standard", tone="neutral")])
    return compile_plan(words, sheet, VisualPlan(visuals=visuals), {"elements": elements, "step": 1.5, "duration": 30.0}, 30.0, tmp_path)


# ------------------------------------------------------------------ fact guards

def test_numbers_must_be_spoken_as_digits_or_words(tmp_path):
    c = composer(tmp_path, words_from("it scored ninety three percent on the test"), [])
    assert c.number_spoken(93, 0, 10)
    assert not c.number_spoken(95, 0, 10)


def test_code_must_be_on_screen_or_heard(tmp_path):
    c = composer(tmp_path, words_from("now run the update command"), [el("o1", "sudo apt update", 10, 40, 30, 3)])
    assert c.seen_or_heard("sudo apt update", 1.0, 0, 5)
    assert not c.seen_or_heard("pacman -Syu --noconfirm", 1.0, 0, 5)


# ------------------------------------------------------------------ placement

def test_text_cover_measures_hidden_text(tmp_path):
    c = composer(tmp_path, words_from("hello"), [el("o1", "int main()", 10, 10, 20, 10)])
    assert c.text_cover((10, 10, 20, 10), 1.0) == pytest.approx(1.0)
    assert c.text_cover((10, 10, 40, 10), 1.0) == pytest.approx(0.5)
    assert c.text_cover((60, 60, 10, 10), 1.0) == 0.0
    assert c.text_cover((10, 10, 20, 10), 1.0, exclude="o1") == 0.0


def test_caption_avoids_code_and_falls_back_to_a_clear_corner(tmp_path):
    # Code fills the left half of the frame: the big middle/lower/upper spots are all covered.
    code = [el(f"o{k}", "std::cout << x;", 4, 8 + k * 6, 46, 4) for k in range(14)]
    c = composer(tmp_path, words_from("this is a nightmare"), code)
    slot = c.clear_slot(CAPTION_SLOTS, CAPTION_PREFER, 1.0, 2.2)
    assert slot is not None and slot.startswith("corner")
    x, y, w, h = CAPTION_SLOTS[slot]
    assert c.text_cover((x, y, w, h), 1.3) <= 0.08


def test_blocked_big_word_becomes_quick_zoom_on_matching_text(tmp_path):
    # Full-screen code and nowhere clear: the word "loop" should become a punch-in on the matching line.
    code = [el(f"o{k}", f"line {k} value", 2, 6 + k * 6, 96, 5) for k in range(15)]
    code.append(el("oL", "for loop counter", 20, 50, 30, 4))
    words = words_from("this loop never ends at all")
    out = compile_one(tmp_path, words, code, [visual(anchor_word=1, text="LOOP")])
    beat = out.edd["beats"][0]
    assert not [l for l in beat["layers"] if l["component"] == "KineticWord"]
    assert len(beat["camera"]) == 1 and out.converted and out.converted[0]["zoom_on"] == "oL"


def test_duplicate_of_creators_big_text_is_dropped(tmp_path):
    card = el("oC", "What's Past If-else", 20, 35, 60, 12)  # the creator's own title card
    out = compile_one(tmp_path, words_from("you will never escape if else"), [card],
                      [visual(anchor_word=4, text="IF ELSE")])
    assert not out.edd["beats"][0]["layers"]
    assert "already shows" in out.dropped[0]["why"]


def test_small_ui_text_is_not_treated_as_a_duplicate(tmp_path):
    ui = el("oU", "else", 20, 35, 5, 2.5)  # 'else' in the code editor, normal UI size
    out = compile_one(tmp_path, words_from("you will never escape if else"), [ui], [visual(anchor_word=4, text="IF ELSE")])
    assert [l for l in out.edd["beats"][0]["layers"] if l["component"] == "KineticWord"]


# ------------------------------------------------------------------ labels

def test_label_stays_inside_the_zoomed_view(tmp_path):
    words = words_from("open the settings and pick the theme then apply it now please")
    target = el("oT", "Theme", 30, 30, 8, 3)
    out = compile_one(tmp_path, words, [target], [
        visual(device="zoom_hold", anchor_word=1, end_word=10, ocr_target="oT"),
        visual(device="ui_label", anchor_word=6, text="Theme", ocr_target="oT"),
    ])
    beat = out.edd["beats"][0]
    cam = beat["camera"][0]["to"]
    label = next(l for l in beat["layers"] if l["component"] == "UILabel")
    z = 100 / cam["w"]
    b = label["box"]
    cx, ew, eh = b["x"] + b["w"] / 2, b["w"] / z, b["h"] / z  # on-screen pill = box / zoom, anchored top-centre
    assert cam["x"] <= cx - ew / 2 and cx + ew / 2 <= cam["x"] + cam["w"]
    assert cam["y"] <= b["y"] and b["y"] + eh <= cam["y"] + cam["h"]


def test_only_one_label_at_a_time(tmp_path):
    words = words_from("first look at this button and then this other menu over here today")
    els = [el("oA", "Button", 20, 40, 8, 3), el("oB", "Menu", 60, 60, 8, 3)]
    out = compile_one(tmp_path, words, els, [
        visual(device="ui_label", anchor_word=2, text="Button", ocr_target="oA"),
        visual(device="ui_label", anchor_word=6, text="Menu", ocr_target="oB"),
    ])
    beat = out.edd["beats"][0]
    a, b = [l for l in beat["layers"] if l["component"] == "UILabel"]
    assert a["exit"]["at"] <= b["enter"]["at"]


def test_label_ends_when_the_page_scrolls(tmp_path):
    # A 3 s synthetic 'screen recording': a text block that jumps 60 px up at 1.6 s (a scroll).
    import cv2
    import numpy as np
    (tmp_path / "media").mkdir()
    out = cv2.VideoWriter(str(tmp_path / "media" / "footage.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), 30, (480, 270))
    for f in range(90):
        img = np.zeros((270, 480, 3), np.uint8)
        y = 150 if f < 48 else 90
        for k in range(6):
            cv2.rectangle(img, (60, y + k * 14), (300, y + k * 14 + 6), (255, 255, 255), -1)
        out.write(img)
    out.release()
    c = composer(tmp_path, words_from("hello"), [])
    rect = {"x": 12.5, "y": 55.5, "w": 50, "h": 3}  # the first line before the scroll
    around = {"x": max(0, rect["x"] - 15), "y": rect["y"] - 12, "w": rect["w"] + 30, "h": rect["h"] + 24}
    assert c.stable_until(around, 0.2, 2.8, changed_share=0.4) == pytest.approx(1.5, abs=0.25)
    assert c.stable_until(around, 1.8, 2.8, changed_share=0.4) == 2.8  # nothing moves after the scroll


def test_target_text_is_reread_on_the_exact_frame(tmp_path):
    # 1 s of 1080p: "Accent Color" for the first half, then the menu 'closes' (blank frame).
    pytest.importorskip("rapidocr")
    import cv2
    import numpy as np
    (tmp_path / "media").mkdir()
    out = cv2.VideoWriter(str(tmp_path / "media" / "footage.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), 30, (1920, 1080))
    for f in range(30):
        img = np.full((1080, 1920, 3), 40, np.uint8)
        if f < 15:
            cv2.putText(img, "Accent Color", (600, 520), cv2.FONT_HERSHEY_SIMPLEX, 1.6, (235, 235, 235), 3, cv2.LINE_AA)
        out.write(img)
    out.release()
    target = el("oA", "Accent Color", 30.5, 45.0, 14.5, 4.5)
    c = composer(tmp_path, words_from("hello"), [target])
    assert c.text_visible(target, 0.2)
    assert not c.text_visible(target, 0.8)
    assert c.first_visible(target, 0.1) == pytest.approx(0.1)


# ------------------------------------------------------------------ raw-footage findings (raw-loop run)

def test_new_step_header_replaces_the_previous_one(tmp_path):
    words = words_from("first part one then part two and finally part three right now ok")
    out = compile_one(tmp_path, words, [], [
        visual(device="section_header", anchor_word=1, text="Part One"),
        visual(device="section_header", anchor_word=5, text="Part Two"),
        visual(device="section_header", anchor_word=9, text="Part Three"),
    ])
    hs = [l for l in out.edd["beats"][0]["layers"] if l["component"] == "Header"]
    assert len(hs) == 3
    assert hs[0]["exit"]["at"] <= hs[1]["enter"]["at"] and hs[1]["exit"]["at"] <= hs[2]["enter"]["at"]


def test_cpp_tutorial_gets_the_cpp_logo_once(tmp_path):
    words = words_from("in c plus plus you tell c how many times and c does it")
    out = compile_one(tmp_path, words, [], [
        visual(device="word_illustration", anchor_word=1, brand="c"),
        visual(device="word_illustration", anchor_word=5, brand="c"),
    ])
    logos = [l for l in out.edd["beats"][0]["layers"] if l["component"] == "PopImage"]
    assert len(logos) == 1 and logos[0]["props"]["src"].endswith("cplusplus.svg")
    assert any(("just shown" in d["why"]) or ("duplicate" in d["why"]) for d in out.dropped)


def test_title_and_header_at_the_same_moment_keep_only_the_title(tmp_path):
    words = words_from("loops fix this problem for good now and forever okay then")
    for order in ((0, 1), (1, 0)):  # either arrival order
        vis = [visual(device="section_header", anchor_word=1, text="Loops Fix This"), visual(device="title", anchor_word=1, text="Loops fix this")]
        out = compile_one(tmp_path, words, [], [vis[i] for i in order])
        comps = [l["component"] for l in out.edd["beats"][0]["layers"]]
        assert comps == ["Title"], (order, comps)


# ------------------------------------------------------------------ sound effects and memes

from cls_sidecar.paths import LIBRARY_DIR as LIB


@pytest.mark.skipif(not (LIB / "sfx" / "catalog.json").exists() or not (LIB / "memes" / "catalog.json").exists(), reason="sfx/meme libraries not built")
def test_zoom_gets_whooshes_and_title_gets_a_whoosh(tmp_path):
    words = words_from("open the settings and pick the theme then apply it now please ok")
    out = compile_one(tmp_path, words, [el("oT", "Theme", 30, 30, 8, 3)], [
        visual(device="zoom_hold", anchor_word=1, end_word=6, ocr_target="oT"),
        visual(device="title", anchor_word=8, text="Apply It"),
    ])
    sfx = out.edd["audio"]["sfx"]
    roles = [c["role"] for c in sfx]
    assert "whoosh_short" in roles and "whoosh" in roles
    assert all((tmp_path / c["src"]).exists() for c in sfx)          # files are copied into the project
    assert sfx == sorted(sfx, key=lambda c: c["at"])
    cam = out.edd["beats"][0]["camera"][0]
    zoom_in = next(c for c in sfx if c["role"] == "whoosh_short")
    assert zoom_in["at"] == pytest.approx(out.edd["beats"][0]["start"] + cam["at"], abs=0.01)


@pytest.mark.skipif(not (LIB / "memes" / "catalog.json").exists(), reason="meme library not built")
def test_meme_uses_a_licensed_sticker_with_its_sound_and_unmatched_ones_are_dropped(tmp_path):
    words = words_from("and that is why it is a complete nightmare honestly the whole thing is cooked")
    out = compile_one(tmp_path, words, [], [
        visual(device="meme", anchor_word=6, text="skull", reason="dying joke"),
        visual(device="meme", anchor_word=12, text="zzz-nothing-like-this"),
    ])
    layers = out.edd["beats"][0]["layers"]
    stickers = [l for l in layers if l["component"] == "MemeSticker"]
    assert len(stickers) == 1 and "CC BY 4.0" in stickers[0]["props"]["credit"]
    assert (tmp_path / stickers[0]["props"]["src"]).exists()
    t0 = out.edd["beats"][0]["start"] + stickers[0]["enter"]["at"]
    assert any(abs(c["at"] - t0) < 0.2 for c in out.edd["audio"]["sfx"])  # a sound lands with the sticker
    assert len(out.memes_missed) == 1


def test_duplicate_visuals_from_planner_and_topup_are_collapsed(tmp_path):
    words = words_from("now do it a hundred times that is a lot of copy paste right here today ok")
    out = compile_one(tmp_path, words, [], [
        visual(device="kinetic_caption", anchor_word=5, text="HUNDRED"),
        visual(device="kinetic_caption", anchor_word=5, text="Hundred"),
    ])
    assert len([l for l in out.edd["beats"][0]["layers"] if l["component"] == "KineticWord"]) == 1
    assert any("duplicate" in d["why"] for d in out.dropped)


def test_cpp_logo_also_chosen_when_the_screen_says_cpp(tmp_path):
    words = words_from("you write the code once and tell c how many times to run it")  # no "plus plus" in the transcript
    shown = [el(f"o{k}", "main.cpp", 10, 10 + k, 8, 2) for k in range(4)]
    out = compile_one(tmp_path, words, shown, [visual(device="word_illustration", anchor_word=7, brand="c")])
    logos = [l for l in out.edd["beats"][0]["layers"] if l["component"] == "PopImage"]
    assert logos and logos[0]["props"]["src"].endswith("cplusplus.svg")


# ------------------------------------------------------------------ T-0053 baseline fixes

def test_late_topup_result_is_kept_and_merged():
    import time

    def slow_topup():
        time.sleep(0.18)
        return ("kept_plan", {"usage": {"completion_tokens": 120}})

    status, res, elapsed = run_topup_with_grace(slow_topup, soft_timeout_s=0.05, grace_timeout_s=1.0)
    assert status == "late_kept"
    assert res[0] == "kept_plan"
    assert elapsed >= 0.15


def test_estimate_request_timeout_scales_with_request():
    t_small = estimate_request_timeout_s(2000, 1000, measured_tok_per_s=25.0, local=True)
    t_large = estimate_request_timeout_s(18000, 4500, measured_tok_per_s=12.0, local=True)
    assert t_large > t_small >= 120.0


def test_empty_components_are_rejected(tmp_path):
    words = words_from("now look at this code and terminal output label title header right here")
    els = [el("o1", "int main()", 15, 25, 25, 4)]
    out = compile_one(tmp_path, words, els, [
        visual(device="code", anchor_word=2, code="   \n  "),
        visual(device="code", anchor_word=3, code="---"),
        visual(device="terminal", anchor_word=4, code="  $   "),
        visual(device="ui_label", anchor_word=5, text="   ", ocr_target="o1"),
        visual(device="kinetic_caption", anchor_word=6, text="..."),
        visual(device="title", anchor_word=7, text="  "),
        visual(device="section_header", anchor_word=8, text="1.   "),
    ])
    comps = [l["component"] for l in out.edd["beats"][0]["layers"]]
    assert "CodeBlock" not in comps
    assert "Terminal" not in comps
    assert "KineticWord" not in comps
    assert "Header" not in comps

    snapshot = {
        "duration": 10.0,
        "words": [{"id": f"w{i}", "text": w["text"], "start": w["start"], "end": w["end"]} for i, w in enumerate(words)],
        "screen": [],
        "regions": ["center"],
        "recipes": [{"id": "title-card"}],
    }
    plan = AutoIntentPlan(steps=[
        AutoIntentChoice(intent="label", word="w1", target="center", text="   "),
        AutoIntentChoice(intent="title", word="w2", text="..."),
    ])
    steps, issues = auto_edit_steps(plan, snapshot)
    assert steps == [] and len(issues) == 2


def test_caption_safe_zone_keeps_overlays_above_75_pct(tmp_path):
    words = words_from("check int ptr equals amp var and std cout prints the variable value now")
    els = [
        el("oCode", "int *ptr = &var;", 15, 25, 30, 4),
        el("oLow", "bottom row", 40, 72, 20, 4),
    ]
    out = compile_one(tmp_path, words, els, [
        visual(device="title", anchor_word=1, text="Address vs Value"),
        visual(device="kinetic_caption", anchor_word=4, text="POINTER"),
        visual(device="terminal", anchor_word=7, code="std::cout"),
        visual(device="code", anchor_word=9, code="int *ptr = &var;"),
        visual(device="ui_label", anchor_word=11, text="Bottom label", ocr_target="oLow"),
    ])
    for l in out.edd["beats"][0]["layers"]:
        if l.get("space", "screen") == "screen":
            bx = l["box"]
            assert bx["y"] + bx["h"] <= CAPTION_SAFE_BOTTOM_Y + 0.05, (l["component"], bx)
        elif l["component"] == "UILabel":
            bx = l["box"]
            assert bx["y"] + bx["h"] <= CAPTION_SAFE_BOTTOM_Y + 0.05, bx


def test_zoom_spacing_merges_overlapping_and_drops_shorter_close_zooms(tmp_path):
    words = words_from("first point at one item then quickly point elsewhere and hold for the explanation right now ok", step=0.5)
    els = [
        el("oSame1", "int x = 1;", 20, 30, 20, 4, 0.0, 20.0),
        el("oSame2", "int y = 2;", 22, 32, 20, 4, 0.0, 20.0),
        el("oFar", "std::cout << z;", 70, 68, 22, 4, 0.0, 20.0),
    ]
    merged_out = compile_one(tmp_path, words, els, [
        visual(device="zoom_hold", anchor_word=1, end_word=3, ocr_target="oSame1"),
        visual(device="zoom_hold", anchor_word=5, end_word=8, ocr_target="oSame2"),
    ])
    assert len(merged_out.edd["beats"][0]["camera"]) == 1

    words_long = words_from(" ".join(f"w{i}" for i in range(40)), step=0.45)
    sheet = BeatSheet(beats=[
        PlannedBeat(first_word=0, intent="b0", pacing="standard", tone="neutral"),
        PlannedBeat(first_word=12, intent="b1", pacing="standard", tone="neutral"),
    ])
    plan = VisualPlan(visuals=[
        visual(beat=0, device="zoom_hold", anchor_word=2, end_word=10, ocr_target="oSame1"),
        visual(beat=1, device="zoom_hold", anchor_word=12, end_word=14, ocr_target="oFar"),
    ])
    spaced = compile_plan(words_long, sheet, plan, {"elements": els, "step": 1.5, "duration": 25.0}, 25.0, tmp_path)
    cams = sorted(
        (b["start"] + c["at"], b["start"] + c["at"] + c["inFrames"] / 30 + c["hold"] + c["outFrames"] / 30)
        for b in spaced.edd["beats"] for c in b["camera"]
    )
    for (s0, e0), (s1, e1) in zip(cams, cams[1:]):
        assert s1 - e0 >= MIN_ZOOM_GAP_S - 1e-3, (s0, e0, s1, e1)


def test_window_chrome_and_breadcrumbs_rejected_for_zoom_label_and_prompt(tmp_path):
    chrome_els = [
        el("oTab", "pointers.cpp X", 18, 9, 14, 3),
        el("oCrumb", "programs > C pointers.cpp > main()", 20, 12, 32, 3),
        el("oTitlebar", "Visual Studio Code", 40, 2, 18, 3),
        el("oSidebar", "EXPLORER", 4, 15, 10, 3),
        el("oTaskbar", "Ln 14, Col 2", 75, 96, 15, 3),
        el("oGood", "int *ptr = &var;", 24, 42, 24, 4),
    ]
    for cid in ("oTab", "oCrumb", "oTitlebar", "oSidebar", "oTaskbar"):
        assert is_window_chrome(next(e for e in chrome_els if e["id"] == cid)), cid
    assert not is_window_chrome(chrome_els[-1])

    prompt_txt = _ocr_block({"elements": chrome_els, "step": 1.5, "duration": 30.0}, 0.0, 20.0)
    assert "oGood" in prompt_txt
    for cid in ("oTab", "oCrumb", "oTitlebar", "oSidebar", "oTaskbar"):
        assert cid not in prompt_txt

    words = words_from("look at the breadcrumb bar and also inspect the pointer variable here")
    out = compile_one(tmp_path, words, chrome_els, [
        visual(device="ui_label", anchor_word=3, text="terminal output", ocr_target="oCrumb"),
        visual(device="zoom_hold", anchor_word=6, end_word=8, ocr_target="oTab"),
        visual(device="zoom_hold", anchor_word=9, end_word=12, ocr_target="oGood"),
    ])
    layers = out.edd["beats"][0]["layers"]
    assert not [l for l in layers if l["component"] == "UILabel"]
    assert len(out.edd["beats"][0]["camera"]) == 1


def test_name_restoration_fixes_misheard_cpp_and_std_cout_on_titles(tmp_path):
    (tmp_path / "voice").mkdir(parents=True, exist_ok=True)
    (tmp_path / "voice" / "script.json").write_text(
        json.dumps([{"at": 0.0, "text": "Pointers in C++ with std::cout and g++."}], ensure_ascii=False),
        encoding="utf-8",
    )
    words = words_from("pointers in c and std count then compile with g right now")
    els = [el("oCpp", "pointers.cpp", 25, 35, 14, 3)]
    out = compile_one(tmp_path, words, els, [
        visual(device="title", anchor_word=0, text="Pointers in C"),
        visual(device="kinetic_caption", anchor_word=4, text="STD, count."),
        visual(device="section_header", anchor_word=7, text="Compile with G"),
    ])
    by_comp = {l["component"]: l["props"]["text"] for l in out.edd["beats"][0]["layers"]}
    assert by_comp["Title"] == "Pointers in C++"
    assert by_comp["KineticWord"] == "std::cout"
    assert by_comp["Header"] == "Compile with g++"


def test_planner_prompt_compact_and_local_retry_keeps_reasoning_off(tmp_path):
    words = words_from(" ".join(f"word{i}" for i in range(60)), step=0.5)
    sheet = BeatSheet(beats=[
        PlannedBeat(first_word=0, intent="intro", pacing="standard", tone="neutral"),
        PlannedBeat(first_word=30, intent="demo", pacing="standard", tone="excited"),
    ])
    els = [el(f"o{i}", f"line_{i} code", 20, 20 + (i % 10) * 5, 30, 3) for i in range(25)]
    els.append(el("oBr", "programs > foo.cpp > main()", 20, 11, 30, 3))
    ocr = {"elements": els, "step": 1.5, "duration": 35.0}

    captured = []

    class FakeGw:
        local_model = "qwen4-test"

        def __init__(self, fail_first=False):
            self.fail_first = fail_first
            self.calls = 0

        def call_tool_json(self, model, messages, *, name, schema, description="", **params):
            self.calls += 1
            captured.append({"messages": messages, "params": params})
            if self.fail_first and self.calls == 1:
                from cls_sidecar.gateway import GatewayError
                raise GatewayError("model returned no tool call (finish_reason=length)")
            return {"visuals": [{"beat": 0, "device": "title", "anchor_word": 0, "text": "Demo", "reason": "open"}]}, {"usage": {}}

    gw = FakeGw(fail_first=True)
    plan, _ = plan_visuals(gw, words, sheet, ocr)
    assert len(plan.visuals) == 1
    assert gw.calls == 2
    assert captured[0]["params"]["reasoning"] == {"enabled": False}
    assert captured[1]["params"]["reasoning"] == {"effort": "low"}
    assert len(captured[0]["messages"]) == 4
    assert "oBr" not in captured[0]["messages"][3]["content"]
    assert "word0@" not in captured[0]["messages"][3]["content"]
    vis_prefix = captured[0]["messages"][:3]

    top_gw = FakeGw(fail_first=False)
    captured.clear()
    plan_topup(top_gw, words, sheet, ocr, [{
        "beat": 1, "start": 15.0, "end": 30.0, "have": 0, "need": 3,
        "planned": [], "dropped": [], "room": 0.4,
    }])
    assert len(captured[0]["messages"]) == 4
    assert captured[0]["messages"][:3] == vis_prefix
    assert "word0@" not in captured[0]["messages"][3]["content"]

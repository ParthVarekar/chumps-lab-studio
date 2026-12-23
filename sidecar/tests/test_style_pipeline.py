import hashlib
import json
import os
from pathlib import Path

import pytest

from cls_sidecar.compiler import compile_plan
from cls_sidecar.planner import BeatSheet, VisualPlan, _meme_menu, _system_prompt, beat_target, plan_style_choices
from cls_sidecar.style import default_profile


def test_legacy_prompt_and_rate_from_packaged_style():
    prompt = _system_prompt().removesuffix(_meme_menu())
    assert hashlib.sha256(prompt.encode()).hexdigest() == "85543b8d59802060846837b8e73c13357d0c0e0f29c6bab10219df55b80769f2"
    assert [beat_target(60, pace) for pace in ("dense", "standard", "screen-carries")] == [35, 15, 7]


def test_style_prompt_and_tool_use_only_supported_choices():
    profile = {**default_profile(), "devices": {"title": {"weight": 1, "maxPerMin": 1}, "meme": {"weight": 0}}}
    prompt = _system_prompt(profile)
    assert "Allowed device IDs: title: 1 /min max" in prompt
    assert "MEME LIBRARY" not in prompt

    class Local:
        local_model = "local-fixture"

        def call_tool_json(self, model, messages, **kwargs):
            assert kwargs["name"] == "choose_style_plan"
            assert kwargs["reasoning"] == {"enabled": False}
            assert '"enum": ["sparse", "regular", "busy"]' in json.dumps(kwargs["schema"])
            return {"sections": {"body": {"band": "sparse", "devices": ["title"]}}, "music": "none", "captions": "line"}, {}

    choices, _ = plan_style_choices(Local(), {
        "bands": ["sparse", "regular", "busy"], "music": ["none"], "captions": ["none", "line"],
        "sections": [{"kind": "body", "devices": [{"id": "title"}], "traits": []}],
    })
    assert choices["sections"]["body"]["devices"] == ["title"]


@pytest.mark.skipif(not os.environ.get("CLS_STYLE_REGRESSION_DIR"), reason="requires an isolated copy of the recorded QA footage")
def test_recorded_chumps_lab_base_plan_and_topups_match():
    project = Path(os.environ["CLS_STYLE_REGRESSION_DIR"])
    assert project.name.startswith("_qa-")
    read = lambda name: json.loads((project / name).read_text(encoding="utf-8-sig"))
    sheet = BeatSheet.model_validate(read("plan.beats.json"))
    words = [{**word, "text": word["text"].replace("<unk>", "")} for word in read("words.json")["words"]]
    words = [word for word in words if word["text"].strip()]
    ocr = read("ocr.json")
    visuals = []
    for name in ("plan.visuals.json", "plan.topup.json", "plan.topup2.json"):
        visuals += VisualPlan.model_validate(read(name)).visuals
        compiled = compile_plan(words, sheet, VisualPlan(visuals=visuals), ocr, round(ocr["duration"], 3), project)
        current = json.dumps(compiled.edd, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()
        assert current == (project / f"{name}.before").read_bytes(), name

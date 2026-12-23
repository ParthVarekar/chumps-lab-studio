"""The v2 planner uses grounded choices and repairs before asking Studio to persist."""

from unittest.mock import Mock, patch

from cls_sidecar import gateway, planner, prototype
from cls_sidecar.compiler import auto_edit_steps
from cls_sidecar.qa import review_v2_frames
from cls_sidecar.style import default_profile


SNAPSHOT = {
    "version": "loaded", "evidence": "analysis", "duration": 8,
    "words": [
        {"id": "w0", "text": "Loops", "start": 0.5, "end": 0.9},
        {"id": "w1", "text": "repeat.", "start": 3, "end": 3.5},
    ],
    "screen": [{"id": "oCode", "text": "while(true)", "from": 2, "to": 7}],
    "regions": ["region:center"],
    "recipes": [{"id": "title-reveal", "label": "Title reveal"}],
}
BEATS = {"beats": [{"first_word": 0, "intent": "Explain loops", "pacing": "standard", "tone": "neutral"}]}


def test_local_auto_plan_grammar_and_translation():
    gw = Mock(spec=gateway.OpenRouterGateway)
    gw.local_model = "qwen"
    gw.call_tool_json.return_value = ({"steps": [
        {"intent": "highlight", "word": "w1", "target": "oCode", "style": "underline"},
        {"intent": "title", "word": "w0"},
    ]}, {})
    result, _ = planner.plan_auto_intents(gw, SNAPSHOT, planner.BeatSheet.model_validate(BEATS))
    call = gw.call_tool_json.call_args
    fields = call.kwargs["schema"]["properties"]["steps"]["items"]["properties"]
    assert fields["word"]["enum"] == ["w0", "w1"]
    assert fields["target"]["anyOf"][0]["enum"] == ["oCode", "region:center"]
    assert fields["recipe"]["anyOf"][0]["const"] == "title-reveal"
    assert call.kwargs["reasoning"] == {"enabled": False}
    assert "oCode" in call.args[1][-1]["content"]
    steps, issues = auto_edit_steps(result, SNAPSHOT)
    assert steps == [{"id": "plan-1", "edit": {
        "intent": "highlight", "from": "w1", "target": "oCode", "duration": 1.1, "style": "underline",
    }}]
    assert [issue["id"] for issue in issues] == ["plan-2"]


def test_prepare_repairs_before_persisting(tmp_path):
    (tmp_path / "words.json").write_text("{}", encoding="utf-8")
    (tmp_path / "ocr.json").write_text("{}", encoding="utf-8")
    gw = Mock(spec=gateway.OpenRouterGateway)
    gw.__enter__ = Mock(return_value=gw)
    gw.__exit__ = Mock(return_value=False)
    gw.local_model = "qwen"
    devices = ["title", "zoom_hold", "ui_label"]
    chosen = {"sections": {"body": {"band": "regular", "devices": devices}}, "music": "none", "captions": "none"}
    style_plan = {
        "sections": [{"kind": "body", "startSec": 0, "endSec": 8, "visualsPerMin": [12, 18], "devices": devices}],
        "music": "none", "captions": "none", "transitions": "whip", "summary": ["Chumps Lab", "12–18 visuals/min", "Captions off"],
    }
    gw.call_tool_json.side_effect = [
        (BEATS, {}),
        (chosen, {}),
        ({"steps": [
            {"intent": "title", "word": "w0", "text": "Loops"},
            {"intent": "zoom_on", "word": "w0", "target": "oCode"},
        ]}, {}),
        ({"steps": [{"intent": "label", "word": "w1", "target": "oCode", "text": "Loop code"}]}, {}),
    ]
    gw.json_schema_chat.return_value = ({"visible_issue": False, "observation": "Legible."}, {})
    studio_calls = []

    def studio(action, project, payload=None):
        studio_calls.append(action)
        assert project == tmp_path
        if action == "snapshot":
            return {**SNAPSHOT, "styleProfile": default_profile(), "styleBindings": {
                "title": {"intents": ["title"], "recipes": []},
                "zoom_hold": {"intents": ["zoom_on"], "recipes": []},
                "ui_label": {"intents": ["label"], "recipes": []},
            }}
        assert payload["version"] == "loaded"
        if action == "style-draft":
            return {"bands": ["sparse", "regular", "busy"], "music": ["none", "sections"], "captions": ["none"],
                    "sections": [{"kind": "body", "devices": [{"id": device} for device in devices], "traits": []}]}
        if action == "style-plan":
            assert payload["picks"] == chosen
            return style_plan
        assert payload["evidence"] == "analysis" and payload["stylePlan"] == style_plan
        accepted, issues = [], []
        for item in payload["steps"]:
            if item["id"] == "plan-2":
                issues.append({"id": item["id"], "message": "oCode is off screen at the spoken anchor."})
                continue
            start = 0.5 if item["id"] == "plan-1" else 3
            accepted.append({"id": item["id"], "intent": item["edit"]["intent"], "at": start, "end": start + 2, "summary": "Readable"})
        frames = [{"id": "plan-1", "at": 1.5, "dataUri": "data:image/jpeg;base64,eA=="}] if payload.get("review") else []
        if action == "commit":
            assert [item["id"] for item in payload["steps"]] == ["plan-1", "repair-1"]
        return {"committed": action == "commit", "version": "new", "accepted": accepted,
                "issues": issues, "frames": frames, "removed": [], "preserved": 3}

    with patch.object(gateway, "OpenRouterGateway", return_value=gw), patch.object(prototype, "_studio", side_effect=studio):
        report = prototype._prepare_v2(tmp_path, use_vl=True)
    assert studio_calls == ["snapshot", "style-draft", "style-plan", "preview", "preview", "preview", "commit"]
    feedback = gw.call_tool_json.call_args.args[1][-1]["content"]
    assert all(term in feedback for term in ("oCode is off screen", "shortfalls", "plan-1"))
    assert report["qa_before"]["events_per_minute"] == 7.5
    assert report["qa_after"]["events_per_minute"] == 15
    assert report["qa_after"]["shortfalls"] == []
    assert report["repair"]["accepted"] == 1
    assert (tmp_path / "plan.intents.json").exists()
    assert (tmp_path / "plan.style.json").exists()


def test_actual_preview_frame_finding_names_the_visual():
    gw = Mock(spec=gateway.OpenRouterGateway)
    gw.json_schema_chat.return_value = ({"visible_issue": True, "observation": "Text crosses the crop."}, {})
    uri = "data:image/jpeg;base64,eA=="
    findings, _ = review_v2_frames(gw, {
        "accepted": [{"id": "plan-1", "summary": "Placed title"}],
        "frames": [{"id": "plan-1", "at": 1.55, "dataUri": uri}],
    })
    assert findings == [{"id": "plan-1", "message": "Text crosses the crop.", "at": 1.55}]
    assert gw.json_schema_chat.call_args.args[1][-1]["content"][-1]["image_url"]["url"] == uri

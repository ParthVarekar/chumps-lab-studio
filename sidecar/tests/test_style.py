import json
from pathlib import Path

import pytest
from jsonschema import ValidationError

from cls_sidecar.style import validate_style


ROOT = Path(__file__).resolve().parents[2]


def test_accepts_shared_profile_and_all_research_drafts():
    preset = json.loads((ROOT / "app/shared/styles/presets/chumps-lab.json").read_text(encoding="utf-8"))
    assert validate_style(preset) is preset
    project = {"profile": preset, "inputs": {"preset": "chumps-lab"}, "reasons": []}
    assert validate_style(project, "project") is project
    for folder, kind in (("presets", "profile"), ("traits", "trait")):
        for file in (ROOT / "docs/style/drafts" / folder).glob("*.json"):
            validate_style(json.loads(file.read_text(encoding="utf-8")), kind)


def test_rejects_unknown_device_fields_and_incompatible_profile_versions():
    preset = json.loads((ROOT / "app/shared/styles/presets/chumps-lab.json").read_text(encoding="utf-8"))
    with pytest.raises(ValidationError):
        validate_style({**preset, "version": 2})
    with pytest.raises(ValidationError, match="Unknown' was unexpected"):
        validate_style({**preset, "devices": {"zoom_hold": {"weight": 1, "recipe": {"Unknown": True}}}})


def test_rejects_reversed_ranges_and_unsafe_knob_paths():
    preset = json.loads((ROOT / "app/shared/styles/presets/chumps-lab.json").read_text(encoding="utf-8"))
    preset["camera"]["zoom"]["scale"] = [2, 1]
    with pytest.raises(ValidationError, match="ascending order"):
        validate_style(preset)
    with pytest.raises(ValidationError):
        validate_style({"preset": "chumps-lab", "knobs": [{"path": "__proto__.unsafe", "value": 2}]}, "inputs")

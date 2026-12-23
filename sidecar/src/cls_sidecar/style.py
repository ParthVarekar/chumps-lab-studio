"""Validate Studio styles with the schema generated from the editor's Zod types."""

from __future__ import annotations

import json
from functools import lru_cache
from importlib.resources import files
from typing import Literal

from jsonschema import Draft202012Validator, ValidationError

StyleKind = Literal["profile", "trait", "inputs", "brief", "plan", "project"]


@lru_cache(maxsize=1)
def _validator() -> Draft202012Validator:
    schema = json.loads(files(__package__).joinpath("style.schema.json").read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


def _ordered_ranges(kind: StyleKind, data: dict) -> None:
    """JSON Schema validates the bounds; it cannot compare two tuple items."""
    if kind == "project":
        _ordered_ranges("profile", data["profile"])
        if "plan" in data:
            _ordered_ranges("plan", data["plan"])
        return

    ranges = {}
    if kind in ("trait", "profile") and "lengthSec" in data["fit"]:
        ranges["fit.lengthSec"] = data["fit"]["lengthSec"]
    if kind == "profile":
        ranges.update({f"pacing.visualsPerMin.{name}": band for name, band in data["pacing"]["visualsPerMin"].items()})
        zoom = data["camera"]["zoom"]
        ranges.update({"camera.zoom.scale": zoom["scale"], "camera.zoom.holdSec": zoom["holdSec"]})
        recipe = data["devices"].get("zoom_hold", {}).get("recipe", {})
        if "scale" in recipe:
            ranges["devices.zoom_hold.recipe.scale"] = recipe["scale"]
    if kind == "trait":
        ranges.update({key: pair for key, pair in data["patch"].items() if isinstance(pair, list)})
    if kind == "plan":
        ranges.update({f"sections.{i}.visualsPerMin": section["visualsPerMin"] for i, section in enumerate(data["sections"])})
        for i, section in enumerate(data["sections"]):
            if section["startSec"] >= section["endSec"]:
                raise ValidationError(f"sections.{i}.endSec: Section must end after it starts")

    for path, (low, high) in ranges.items():
        if low > high:
            raise ValidationError(f"{path}: Range must be in ascending order")


def validate_style(data: dict, kind: StyleKind = "profile") -> dict:
    """Return validated JSON data, raising jsonschema.ValidationError for invalid inputs."""
    _validator().validate({kind: data})
    _ordered_ranges(kind, data)
    return data


@lru_cache(maxsize=1)
def default_profile() -> dict:
    """The packaged copy of the editor's Chumps Lab baseline."""
    return validate_style(json.loads(files(__package__).joinpath("default-style.json").read_text(encoding="utf-8")))


def legacy_profile(profile: dict) -> bool:
    """Keep the legacy compiler's recorded plans reproducible for the original profile."""
    return {key: value for key, value in profile.items() if key != "basedOn"} == default_profile()

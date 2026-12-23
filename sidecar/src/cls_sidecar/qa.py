"""Quality assurance (blueprint §5.4).

Tier 1 — exact checks computed from the EDD itself (free): overlaps, safe area, clutter,
repetition, pacing. Tier 2 — Nemotron 3.5 Super VL reviews settled frames of the render, told
what each tile is supposed to show.
"""

from __future__ import annotations

import json
import statistics
import subprocess
from pathlib import Path
from typing import Literal

from PIL import Image
from pydantic import BaseModel, Field

from cls_sidecar.gateway import PLANNER_FREE, SUPER_VL_FREE, OpenRouterGateway, image_part
from cls_sidecar.paths import resolve_ffmpeg_binary

SAFE = 5.0
FULL_FRAME = {"MemeCut"}


def _visible(edd: dict, t: float):
    for b in edd["beats"]:
        if not (b["start"] <= t < b["end"]):
            continue
        for l in b["layers"]:
            if l.get("meta", {}).get("disabled"):
                continue
            s = b["start"] + l["enter"]["at"]
            e = b["start"] + l["exit"]["at"] if "exit" in l else b["end"]
            if s <= t < e:
                yield b, l


def _inter(a: dict, b: dict) -> float:
    ix = max(0.0, min(a["x"] + a["w"], b["x"] + b["w"]) - max(a["x"], b["x"]))
    iy = max(0.0, min(a["y"] + a["h"], b["y"] + b["h"]) - max(a["y"], b["y"]))
    return ix * iy


def geometry(edd: dict, reference_changes: list[float] | None = None) -> dict:
    issues: list[dict] = []
    seen: set = set()
    if not edd.get("beats"):
        return {"issues": [], "pacing": {"events": 0, "per_min": 0.0, "median_gap": None, "pct_gaps_gt_5s": None}}
    end = edd["beats"][-1]["end"]
    if end <= 0:
        return {"issues": [], "pacing": {"events": 0, "per_min": 0.0, "median_gap": None, "pct_gaps_gt_5s": None}}
    t = 0.0
    while t < end:
        vis = [(b, l) for b, l in _visible(edd, t) if l.get("space", "screen") == "screen"]
        boxes = [l for _, l in vis if l["component"] not in FULL_FRAME]
        # Labels on the UI (stage space) can collide with each other too (C++ test: two pills at once).
        stage = [l for _, l in _visible(edd, t) if l.get("space", "screen") == "stage"]
        for i in range(len(stage)):
            for j in range(i + 1, len(stage)):
                a, c = stage[i]["box"], stage[j]["box"]
                near = abs((a["y"] + a["h"] / 2) - (c["y"] + c["h"] / 2)) < max(a["h"], c["h"]) * 1.6
                if near and _inter({**a, "y": 0, "h": 1}, {**c, "y": 0, "h": 1}) > 0:
                    key = ("label_crowding", stage[i]["id"], stage[j]["id"])
                    if key not in seen:
                        seen.add(key)
                        issues.append({"type": "label_crowding", "t": round(t, 2), "layers": [stage[i]["id"], stage[j]["id"]], "severity": 2})
        for i in range(len(boxes)):
            for j in range(i + 1, len(boxes)):
                a, c = boxes[i]["box"], boxes[j]["box"]
                small = min(a["w"] * a["h"], c["w"] * c["h"])
                if small and _inter(a, c) / small > 0.15:
                    key = ("overlap", boxes[i]["id"], boxes[j]["id"])
                    if key not in seen:
                        seen.add(key)
                        issues.append({"type": "overlap", "t": round(t, 2), "layers": [boxes[i]["id"], boxes[j]["id"]], "severity": 2})
        if len(boxes) > 3 and ("clutter", round(t)) not in seen:
            seen.add(("clutter", round(t)))
            issues.append({"type": "clutter", "t": round(t, 2), "layers": [l["id"] for l in boxes], "severity": 1})
        for l in boxes:
            bx = l["box"]
            if (bx["x"] < SAFE or bx["y"] < SAFE - 2 or bx["x"] + bx["w"] > 100 - SAFE or bx["y"] + bx["h"] > 100 - SAFE + 2) and ("safe", l["id"]) not in seen:
                seen.add(("safe", l["id"]))
                issues.append({"type": "safe_area", "t": round(t, 2), "layers": [l["id"]], "severity": 1})
        t += 0.25

    # Repetition: three identical entrances in a row. Headers carried over from an earlier beat are the
    # same visual continuing, not new events, so they don't count for repetition or pacing.
    entrances = sorted(((b["start"] + l["enter"]["at"], l["enter"]["preset"], l["enter"].get("direction", "center"), l["id"])
                        for b in edd["beats"] for l in b["layers"]
                        if not l.get("meta", {}).get("disabled")
                        and not str(l.get("meta", {}).get("reason", "")).startswith("continues header")))
    for k in range(2, len(entrances)):
        if entrances[k][1:3] == entrances[k - 1][1:3] == entrances[k - 2][1:3]:
            issues.append({"type": "repetition", "t": round(entrances[k][0], 2), "layers": [e[3] for e in entrances[k - 2:k + 1]], "severity": 1})

    # Pacing: our visual events (layer entrances + camera moves) vs the original edit.
    events = sorted([e[0] for e in entrances] + [b["start"] + c["at"] for b in edd["beats"] for c in b["camera"] if not c.get("meta", {}).get("disabled")])
    gaps = [b - a for a, b in zip([0.0] + events, events + [end]) if b - a > 0.05]
    pacing = {
        "events": len(events), "per_min": round(len(events) / end * 60, 1),
        "median_gap": round(statistics.median(gaps), 2) if gaps else None,
        "pct_gaps_gt_5s": round(100 * sum(g > 5 for g in gaps) / len(gaps), 1) if gaps else None,
    }
    if reference_changes is not None:
        rg = [b - a for a, b in zip([0.0] + reference_changes, reference_changes + [end]) if b - a > 0.05]
        pacing["reference"] = {"events": len(reference_changes), "per_min": round(len(reference_changes) / end * 60, 1),
                               "median_gap": round(statistics.median(rg), 2) if rg else None}
    return {"issues": issues, "pacing": pacing}


# ----------------------------------------------------------------------------- VL review

class TileIssue(BaseModel):
    tile: int
    element: str
    type: Literal["relevance", "readability", "composition", "clash_with_footage", "style", "other"]
    severity: Literal[1, 2, 3]
    observation: str
    suggestion: str


class TileVerdict(BaseModel):
    tile: int
    looks_good: bool


class SheetReview(BaseModel):
    tiles: list[TileVerdict]
    issues: list[TileIssue]
    overall: str


def settled_times(edd: dict, max_frames: int = 18) -> list[tuple[float, str]]:
    """One moment per layer, just after it finishes entering; plus each camera hold."""
    if not edd.get("beats"):
        return []
    fps = edd.get("format", {}).get("fps", 30)
    end = edd["beats"][-1]["end"]
    out = []
    for b in edd["beats"]:
        for l in b["layers"]:
            if l.get("meta", {}).get("disabled") or str(l.get("meta", {}).get("reason", "")).startswith("continues header"):
                continue
            enter_at = b["start"] + l["enter"]["at"]
            t = enter_at + l["enter"].get("durationFrames", 8) / fps + 0.3
            limit = b["start"] + l["exit"]["at"] if "exit" in l else b["end"]
            sample_t = max(max(0.0, enter_at), min(t, max(0.0, limit - 0.05)))
            if end > 0.1:
                sample_t = min(sample_t, end - 0.1)
            out.append((sample_t, l["id"]))
        for i, c in enumerate(b["camera"]):
            if c.get("meta", {}).get("disabled"):
                continue
            sample_t = max(0.0, b["start"] + c["at"] + c.get("inFrames", 6) / fps + 0.3)
            if end > 0.1:
                sample_t = min(sample_t, end - 0.1)
            out.append((sample_t, f"{b['id']}cam{i + 1}"))
    out.sort()
    dedup = []
    for t, i in out:
        if not dedup or t - dedup[-1][0] > 0.4:
            dedup.append((t, i))
    return dedup[:max_frames]


def describe(edd: dict, t: float) -> str:
    fps = edd.get("format", {}).get("fps", 30)
    parts = []
    for b in edd["beats"]:
        if b["start"] <= t < b["end"]:
            for c in b["camera"]:
                if c.get("meta", {}).get("disabled"):
                    continue
                s = b["start"] + c["at"]
                if s <= t < s + c.get("inFrames", 6) / fps + c["hold"]:
                    parts.append("camera zoomed in on a UI region")
    for _, l in _visible(edd, t):
        p = l["props"]
        what = p.get("text") or p.get("title") or p.get("command") or (Path(str(p["src"])).stem if p.get("src") else None) or p.get("color") or ""
        parts.append(f"{l['id']} {l['component']} '{what}'")
    return "; ".join(parts) or "no overlay"


TILE_W, TILE_H, COLS, PER_SHEET = 640, 360, 3, 6  # run 2 showed 480 px tiles are too small for reliable judgement


def contact_sheets(render: Path, times: list[tuple[float, str]], out_dir: Path, per_sheet: int = PER_SHEET) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    tiles = []
    for k, (t, _) in enumerate(times):
        p = out_dir / f"tile_{k:02d}.png"
        p.unlink(missing_ok=True)
        subprocess.run([resolve_ffmpeg_binary("ffmpeg"), "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{max(0.0, t):.3f}", "-i", str(render),
                        "-frames:v", "1", "-vf", f"scale={TILE_W}:{TILE_H}", str(p)], check=True)
        if p.exists():
            tiles.append(p)
    sheets = []
    rows = -(-per_sheet // COLS)
    for s in range(0, len(tiles), per_sheet):
        group = tiles[s:s + per_sheet]
        sheet = Image.new("RGB", (COLS * TILE_W + (COLS + 1) * 6, rows * TILE_H + (rows + 1) * 6), (255, 255, 255))
        for k, p in enumerate(group):
            with Image.open(p) as tile_img:
                sheet.paste(tile_img, (6 + (k % COLS) * (TILE_W + 6), 6 + (k // COLS) * (TILE_H + 6)))
        path = out_dir / f"sheet_{s // per_sheet + 1}.png"
        sheet.save(path)
        sheets.append(path)
    return sheets


def vl_review(gw: OpenRouterGateway, edd: dict, render: Path, out_dir: Path) -> tuple[list[dict], list[dict]]:
    from cls_sidecar.openrouter_check import strict_schema

    times = settled_times(edd)
    sheets = contact_sheets(render, times, out_dir)
    reviews, usage = [], []
    for si, sheet in enumerate(sheets):
        chunk = times[si * PER_SHEET:(si + 1) * PER_SHEET]
        listing = "\n".join(f"tile {k + 1} @ {t:.1f}s: {describe(edd, t)}" for k, (t, _) in enumerate(chunk))
        prompt = (
            f"You review motion graphics added to a tech YouTube video. This contact sheet has up to {PER_SHEET} frames "
            f"({COLS} columns, read row by row, tile 1 top-left). The base footage is a screen recording that ALREADY "
            "contains the creator's own overlays (logos, big words, a yellow step header).\n\n"
            "GROUND TRUTH: the renderer placed exactly these overlays in each tile. They ARE present; logos are "
            "white single-colour marks (e.g. GIMP's mascot, Tux, the Zorin 'Z'); never report them as missing:\n"
            f"{listing}\n\n"
            "Judge only HOW these overlays look: readability, composition, whether they cover the UI the narration "
            "is about, whether they clash with or duplicate the creator's own overlays, and relevance. For each tile "
            "say whether it looks good. List only concrete, visible issues with the tile, the element id, severity "
            "1-3 and a specific fix. If a tile is fine, list nothing for it."
        )
        msgs = [{"role": "user", "content": [{"type": "text", "text": prompt}, image_part(sheet, max_side=2000)]}]
        kw = dict(name="sheet_review", schema=strict_schema(SheetReview), max_tokens=6000, temperature=0.6)
        # Inkling 2 Small (multimodal) reads the sheet first; if it refuses the request (the gateway then sends it to Super VL) or does not
        # answer in JSON, Super VL answers. Describing visible layout needs no long reasoning (run 2 spent ~4,300 reasoning tokens per sheet).
        try:
            data, raw = gw.json_schema_chat(PLANNER_FREE, msgs, reasoning={"effort": "low"}, fallback_model=SUPER_VL_FREE, **kw)
        except Exception:  # noqa: BLE001 - prose instead of JSON, an error, or a budget spent on reasoning
            try:
                data, raw = gw.json_schema_chat(SUPER_VL_FREE, msgs, reasoning={"enabled": False}, **kw)
            except Exception:  # noqa: BLE001 - endpoint may not accept disabling reasoning
                data, raw = gw.json_schema_chat(SUPER_VL_FREE, msgs, reasoning={"effort": "low"}, **kw)
        review = SheetReview.model_validate(data)
        for iss in review.issues:
            k = iss.tile - 1
            reviews.append({**iss.model_dump(), "sheet": si + 1, "t": round(chunk[k][0], 2) if 0 <= k < len(chunk) else None})
        usage.append({"sheet": si + 1, "tiles": len(chunk), "verdicts": [v.model_dump() for v in review.tiles], "overall": review.overall,
                      "usage": raw.get("usage", {})})
    return reviews, usage


def load_reference_changes(events_json: Path, offset: float, duration: float, threshold: float = 0.10) -> list[float]:
    ev = json.loads(events_json.read_text(encoding="utf-8"))
    return [t - offset for t, s in ev if s >= threshold and offset <= t < offset + duration]


def v2_findings(snapshot: dict, sheet, evaluation: dict, conversion_issues: list[dict] | None = None) -> dict:
    """Report rejected steps and beats with fewer actual placements than their pacing target."""
    from cls_sidecar.planner import beat_target, style_target

    words = snapshot["words"]
    starts = [words[min(beat.first_word, len(words) - 1)]["start"] for beat in sheet.beats]
    if starts:
        starts[0] = 0
    report = []
    sections = snapshot.get("stylePlan", {}).get("sections")
    spans = [(section["startSec"], section["endSec"], style_target(section["endSec"] - section["startSec"], section["visualsPerMin"]))
             for section in sections] if sections else [
        (start, end, beat_target(end - start, beat.pacing))
        for beat, start, end in zip(sheet.beats, starts, [*starts[1:], snapshot["duration"]])
    ]
    for index, (start, end, target) in enumerate(spans):
        have = sum(start <= event.get("anchor", event["at"]) < end for event in evaluation["accepted"])
        if have < target:
            report.append({"section" if sections else "beat": sections[index]["kind"] if sections else index,
                           "at": round(start, 2), "end": round(end, 2), "have": have, "want": target})
    accepted = [{"id": x["id"], "intent": x["intent"], "from": round(x["at"], 2), "to": round(x["end"], 2)}
                for x in evaluation["accepted"]]
    times = sorted([0, snapshot["duration"], *(event["at"] for event in evaluation["accepted"])])
    gaps = [b - a for a, b in zip(times, times[1:])]
    return {
        "rejected": [*(conversion_issues or []), *evaluation["issues"]],
        "shortfalls": report,
        "accepted": accepted,
        "events_per_minute": round(len(accepted) * 60 / max(snapshot["duration"], 0.001), 2),
        "longest_gap": round(max(gaps, default=0), 2),
    }


class AutoFrameVerdict(BaseModel):
    visible_issue: bool
    observation: str = Field(max_length=260)


def review_v2_frames(gw: OpenRouterGateway, evaluation: dict) -> tuple[list[dict], list[dict]]:
    """Review one actual program frame per selected visual before committing the timeline."""
    from cls_sidecar.openrouter_check import strict_schema
    from cls_sidecar.planner import usage_of

    summaries = {visual["id"]: visual["summary"] for visual in evaluation["accepted"]}
    findings, requests = [], []
    for frame in evaluation["frames"]:
        request = [
            {"role": "system", "content": "Look for an observable reason the requested edit is unreadable, out of frame, "
                                         "or obscures the subject it is meant to explain. Leave visible_issue false if the edit reads."},
            {"role": "user", "content": [
                {"type": "text", "text": summaries[frame["id"]]},
                {"type": "image_url", "image_url": {"url": frame["dataUri"]}},
            ]},
        ]
        data, raw = gw.json_schema_chat(PLANNER_FREE, request, name="auto_frame_review",
                                        schema=strict_schema(AutoFrameVerdict), reasoning={"enabled": False},
                                        max_tokens=180, temperature=0.1)
        verdict = AutoFrameVerdict.model_validate(data)
        requests.append({"call": f"preview frame {frame['id']}", **usage_of(raw)})
        if verdict.visible_issue:
            findings.append({"id": frame["id"], "message": verdict.observation, "at": round(frame["at"], 2)})
    return findings, requests

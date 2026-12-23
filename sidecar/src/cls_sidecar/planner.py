"""Semantic planning (blueprint §5.2 stage 3) through the configured model gateway.

Pass 1 — beat sheet: split the narration into beats of one idea each.
Pass 2 — visual plan: per beat, which words get which visual device.

Each pass answers through a forced tool call.
Anchors are word indices and OCR element ids; the compiler turns them into times and rectangles.
"""

from __future__ import annotations

import json
import re
from typing import Literal, get_args

from pydantic import BaseModel, ConfigDict, Field, ValidationError, create_model

from cls_sidecar.gateway import PLANNER_FREE, GatewayError, OpenRouterGateway
from cls_sidecar.ocr import elements_between
from cls_sidecar.style import default_profile, legacy_profile

# ----------------------------------------------------------------------------- schemas

Tone = Literal["neutral", "excited", "frustrated", "sad", "happy", "humorous"]
Pacing = Literal["dense", "standard", "screen-carries"]
Device = Literal[
    "word_illustration", "kinetic_caption", "title", "section_header", "zoom_hold", "ui_label",
    "color_chip", "meme", "mood", "terminal", "code", "neural_net", "stat_chart", "gauge",
]
MoodKind = Literal["anger", "sad", "happy", "shock", "confusion", "shake"]


class Stat(BaseModel):
    label: str
    value: float


class PlannedBeat(BaseModel):
    first_word: int = Field(description="index of the first word of this beat")
    intent: str = Field(description="what the viewer should understand, one sentence")
    pacing: Pacing
    tone: Tone


class BeatSheet(BaseModel):
    beats: list[PlannedBeat]


class PlannedVisual(BaseModel):
    beat: int = Field(description="index into the beat sheet")
    device: Device
    anchor_word: int = Field(description="index of the word this visual belongs to")
    end_word: int | None = Field(default=None, description="zoom_hold only: index of the last word to hold the zoom for")
    text: str | None = Field(default=None, description="kinetic_caption / title / section_header / ui_label / color_chip label / meme description")
    brand: str | None = Field(default=None, description="word_illustration: brand, product or software name whose logo to show")
    ocr_target: str | None = Field(default=None, description="zoom_hold / ui_label: id of the on-screen text element to target, e.g. 'o70'")
    color: str | None = Field(default=None, description="color_chip: CSS hex colour")
    mood: MoodKind | None = Field(default=None, description="mood only")
    code: str | None = Field(default=None, description="terminal: the command; code: the code snippet (newlines allowed)")
    stats: list[Stat] | None = Field(default=None, description="stat_chart: bars (only numbers SPOKEN in the narration); gauge: one item")
    max_value: float | None = Field(default=None, description="gauge: the scale maximum, e.g. 100 for a percentage")
    reason: str = Field(description="one sentence: why this visual, naming the word it illustrates")


class VisualPlan(BaseModel):
    visuals: list[PlannedVisual]


class AutoIntentChoice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    intent: Literal["zoom_on", "highlight", "spotlight", "label", "title", "lower_third", "combo"]
    word: str
    target: str | None = None
    text: str | None = Field(default=None, max_length=120)
    subtitle: str | None = Field(default=None, max_length=100)
    style: Literal["box", "circle", "underline"] | None = None
    recipe: str | None = None


class AutoIntentPlan(BaseModel):
    model_config = ConfigDict(extra="forbid")
    steps: list[AutoIntentChoice] = Field(max_length=120)


# ----------------------------------------------------------------------------- prompts

BASELINE = default_profile()["baseline"]["planner"]

AUTO_STYLE = """Plan readable overlays for a screen-recorded tutorial. Use zoom_on or highlight to point at relevant
content already visible. Use label to name an on-screen item. Use title at a real topic change, or lower_third to
introduce a name. For combo, choose a supplied recipe and give it short text from the narration. Every step needs a
supplied word ID. For zoom_on, label, highlight, or spotlight choose an OCR ID visible at that word or a named region.
Prefer actual code over window chrome. Avoid consecutive overlapping camera moves and avoid repeating the same
device. Use the requested beat pacing and skip overlays when the screen carries the explanation. Code resolves
positions, duration, and track placement. Do not supply coordinates, times, or clip IDs. Never invent facts or numbers."""


_BREADCRUMB_RE = re.compile(r"\S\s*[>›]\s*\S")
_TAB_CLOSE_RE = re.compile(r"\.[A-Za-z0-9]{1,5}\s*(?:\d+\s*)?[xX×]\s*$")
_PANEL_CHROME_RE = re.compile(
    r"^(?:EXPLORER|OPEN EDITORS|OUTLINE|TIMELINE|PROBLEMS|OUTPUT|DEBUG CONSOLE|TERMINAL|PORTS)$",
    re.I,
)
_MENU_BAR_RE = re.compile(r"\bFile\b.*\bEdit\b.*\bSelection\b|\bPROBLEMS\b.*\bOUTPUT\b")


def is_window_chrome(el: dict) -> bool:
    """True when an OCR element is window chrome (title/tab bar, breadcrumbs, gutter, taskbar, sidebar chrome)."""
    text = str(el.get("text") or "").strip()
    rect = el.get("rect") if isinstance(el.get("rect"), dict) else None
    y = float(rect.get("y", 50.0)) if rect else 50.0
    x = float(rect.get("x", 50.0)) if rect else 50.0
    w = float(rect.get("w", 20.0)) if rect else 20.0
    h = float(rect.get("h", 3.0)) if rect else 3.0

    if rect is not None:
        if y < 7.0:
            return True
        if y >= 93.5 or y + h > 95.0:
            return True
        if x < 3.5 and w < 3.5:
            return True
        if re.fullmatch(r"\d{1,4}", text) and w <= 3.5 and x < 28.0:
            return True

    if _PANEL_CHROME_RE.fullmatch(text) or _MENU_BAR_RE.search(text):
        return True
    if _TAB_CLOSE_RE.search(text) and (rect is None or y < 22.0):
        return True
    if _BREADCRUMB_RE.search(text) and (rect is None or y < 22.0 or h < 4.5):
        return True
    if rect is not None and y < 16.0 and re.search(r"(?:^-\s*|\bFile:\s*|\.[a-z0-9]{1,5}$)", text, re.I):
        return True
    return False


def _auto_catalogue(snapshot: dict, sheet: BeatSheet) -> tuple[list[str], list[dict]]:
    words = snapshot["words"]
    starts = [words[min(beat.first_word, len(words) - 1)]["start"] for beat in sheet.beats]
    rows, targets = [], set(snapshot["regions"])
    for index, beat in enumerate(sheet.beats):
        start = starts[index]
        end = starts[index + 1] if index + 1 < len(starts) else snapshot["duration"]
        # Give the model candidates spread across this beat rather than only its first dense screen.
        screens = [entry for entry in snapshot["screen"] if entry["from"] < end and entry["to"] > start and not is_window_chrome(entry)]
        chosen = {}
        for lo, hi in zip([start, (start + end) / 2], [(start + end) / 2, end]):
            block = sorted((entry for entry in screens if entry["from"] < hi and entry["to"] > lo),
                           key=lambda entry: (-min(entry["to"] - entry["from"], 8), abs(entry["from"] - lo), entry["id"]))
            for entry in block[:9]:
                chosen.setdefault(entry["id"], entry)
        targets.update(chosen)
        rows.append({
            "beat": index, "intent": beat.intent, "pacing": beat.pacing, "from": round(start, 2), "to": round(end, 2),
            "target_count": beat_target(end - start, beat.pacing),
            "screen": [[entry["id"], entry["text"][:65], round(entry["from"], 2), round(entry["to"], 2)] for entry in chosen.values()],
        })
    return sorted(targets), rows


def plan_auto_intents(gw: OpenRouterGateway, snapshot: dict, sheet: BeatSheet,
                      feedback: dict | None = None) -> tuple[AutoIntentPlan, dict]:
    """The v2 planner chooses only IDs and short text. The same catalogue is reused for repair."""
    words = snapshot["words"]
    targets, beats = _auto_catalogue(snapshot, sheet)
    word_ids = tuple(dict.fromkeys(word["id"] for word in words))
    style_plan = snapshot.get("stylePlan")
    recipes = snapshot["recipes"]
    intent_ids = get_args(AutoIntentChoice.model_fields["intent"].annotation)
    if style_plan:
        devices = {device for section in style_plan["sections"] for device in section["devices"]}
        bindings = [snapshot["styleBindings"][key] for key in sorted(devices)]
        intents = {name for device in bindings for name in device["intents"]}
        recipe_set = {name for device in bindings for name in device["recipes"]}
        recipes = [recipe for recipe in recipes if recipe["id"] in recipe_set]
        if recipes:
            intents.add("combo")
        if not intents:
            return AutoIntentPlan(steps=[]), {}
        intent_ids = tuple(name for name in intent_ids if name in intents)
        for beat in beats:
            section = next((section for section in style_plan["sections"] if section["startSec"] <= beat["from"] < section["endSec"]), None)
            if section:
                beat["target_count"] = style_target(beat["to"] - beat["from"], section["visualsPerMin"])
                beat["devices"] = section["devices"]
    recipe_ids = tuple(recipe["id"] for recipe in recipes)
    recipe_type = Literal.__getitem__(recipe_ids) | None if recipe_ids else type(None)
    choice = create_model(
        "GroundedAutoIntent", __base__=AutoIntentChoice,
        intent=(Literal.__getitem__(intent_ids), ...),
        word=(Literal.__getitem__(word_ids), ...),
        target=(Literal.__getitem__(tuple(targets)) | None, None),
        recipe=(recipe_type, None),
    )
    limit = 12 if feedback else min(120, max(3, sum(beat["target_count"] for beat in beats) + 2))
    result = create_model("GroundedAutoPlan", __base__=AutoIntentPlan,
                          steps=(list[choice], Field(max_length=limit)))
    transcripts = "\n".join(f"{word['id']} {word['text']} @{word['start']:.2f}" for word in words)
    catalogue = json.dumps({"beats": beats, "regions": snapshot["regions"], "recipes": recipes}, ensure_ascii=False)
    task = f"Plan up to {limit} visual steps. Use the supplied word and target IDs. Catalogue:\n{catalogue}"
    if feedback:
        task = (
            f"Propose up to {limit} new steps to address these deterministic checks. Existing accepted steps stay. "
            f"Use new anchors separated from accepted camera holds. Add only visuals that fit the narrated topic. "
            f"Catalogue:\n{catalogue}\nChecks and accepted timings:\n{json.dumps(feedback, ensure_ascii=False)}"
        )
    system = AUTO_STYLE
    if style_plan:
        profile = snapshot["styleProfile"]
        system += "\n\n" + profile_prompt(profile, tuple(sorted(devices)))
    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": "Narration (ID, text and sequence seconds):\n" + transcripts},
        {"role": "assistant", "content": "I have the word IDs and their sequence timing."},
        {"role": "user", "content": task},
    ]
    return _planner_tool(gw, messages, "repair_v2_intents" if feedback else "plan_v2_intents", result,
                         "Choose checked editing intents anchored to the supplied IDs.",
                         reasoning_budget=1500, max_tokens=6500, local_tokens=3200 if not feedback else 1600)


def plan_style_choices(gw: OpenRouterGateway, draft: dict) -> tuple[dict, dict]:
    """The model picks only codes; the editor supplies section bounds and computes the actual intervals."""
    reserved = ConfigDict(extra="forbid")
    models = {}
    for section in draft["sections"]:
        ids = tuple(device["id"] for device in section["devices"])
        traits = tuple(trait["id"] for trait in section["traits"])
        fields = {
            "band": (Literal.__getitem__(tuple(draft["bands"])), ...),
            "devices": (list[Literal.__getitem__(ids)], Field(max_length=4)) if ids else (list[str], Field(max_length=0)),
        }
        if traits:
            fields["trait"] = (Literal.__getitem__(traits) | None, None)
        models[section["kind"]] = (create_model(f"{section['kind'].title()}StyleChoices", __config__=reserved, **fields), ...)
    sections = create_model("SectionStyleChoices", __config__=reserved, **models)
    response = create_model("VideoStyleChoices", __config__=reserved,
                            sections=(sections, ...),
                            music=(Literal.__getitem__(tuple(draft["music"])), ...),
                            captions=(Literal.__getitem__(tuple(draft["captions"])), ...))
    messages = [
        {"role": "system", "content": "Choose a video editing plan from the supplied style options. Choose one band and up to four device IDs per section. Preserve the same look and captions across the video. Return only the tool call."},
        {"role": "user", "content": json.dumps(draft, ensure_ascii=False)},
    ]
    picked, raw = _planner_tool(gw, messages, "choose_style_plan", response, "Pick the allowed style choices for this video.",
                               reasoning_budget=1000, max_tokens=1400, local_tokens=700)
    return picked.model_dump(exclude_none=True), raw



def _meme_menu() -> str:
    """The reaction stickers that actually exist (licensed library), compactly listed for prompt efficiency."""
    from cls_sidecar.memelib import MemeLib
    ms = MemeLib().catalog["memes"]
    if not ms:
        return "\n\nMEME LIBRARY: empty. Do not plan meme visuals."
    entries = [f"{m['id']} ({','.join(m['tags'][:3])})" for m in ms]
    lines = [" | ".join(entries[i:i + 4]) for i in range(0, len(entries), 4)]
    header = "\n\nMEME LIBRARY (text = one id below):\n"
    return header + "\n".join(lines)


def profile_prompt(profile: dict, allowed: tuple[str, ...]) -> str:
    devices = profile["devices"]
    rows = []
    for key in allowed:
        policy = devices.get(key) or (devices.get("code_block") if key == "code" else None)
        if policy:
            caps = ", ".join(f"{policy[field]:g} {label}" for field, label in (("maxPerMin", "/min max"), ("minGapSec", "s gap")) if field in policy)
            rows.append(f"{key}: {caps}" if caps else key)
    return (f"Editing style: {profile['name']}. Copy tone: {profile['copy']['tone']}. "
            f"Humour: {profile['copy']['humor']:g}.\nAllowed device IDs: " + "; ".join(rows)
            + "\nVisuals per minute: " + ", ".join(f"{kind} {lo:g}–{hi:g}" for kind, (lo, hi) in profile["pacing"]["visualsPerMin"].items())
            + "\n" + "\n".join(profile["rules"]))


def legacy_devices(profile: dict) -> tuple[str, ...]:
    if legacy_profile(profile):
        return get_args(Device)
    configured = profile["devices"]
    allowed = []
    for key in get_args(Device):
        policy = configured.get(key, configured.get("code_block", {}) if key == "code" else {})
        if policy.get("weight") and policy.get("maxPerMin") != 0 and (key != "meme" or profile["copy"]["memes"]):
            allowed.append(key)
    return tuple(allowed)


def _system_prompt(profile: dict | None = None) -> str:
    profile = profile or default_profile()
    if legacy_profile(profile):
        return BASELINE["prompt"] + _meme_menu()
    devices = legacy_devices(profile)
    prompt = profile_prompt(profile, devices) + "\nUse only the supplied word indices and visible screen IDs. Never invent data."
    return prompt + (_meme_menu() if "meme" in devices and profile["copy"]["memes"] else "")


def _names_on_screen(ocr: dict, start: float, end: float) -> str:
    names = set()
    for e in elements_between(ocr, start, end, limit=60):
        if is_window_chrome(e):
            continue
        for tok in re.findall(r"(?<!\w)[A-Z][A-Za-z0-9+#.-]{2,}(?![A-Za-z0-9_])", e["text"]):
            names.add(tok.strip(".-"))
    return ", ".join(sorted(names)[:25]) or "(none)"


def _words_block(words: list[dict]) -> str:
    toks = [f"{i}:{w['text']}@{w['start']:.1f}" for i, w in enumerate(words)]
    return "\n".join(" ".join(toks[i:i + 10]) for i in range(0, len(toks), 10))


def _ocr_block(ocr: dict, start: float, end: float, limit: int = 12) -> str:
    rows = []
    seen_texts: set[str] = set()
    for e in elements_between(ocr, start, end, max(limit * 3, 30)):
        if is_window_chrome(e):
            continue
        norm_txt = re.sub(r"\s+", " ", e["text"].strip().lower())
        if not norm_txt or norm_txt in seen_texts:
            continue
        seen_texts.add(norm_txt)
        rows.append(f"  {e['id']}[{e['from']:.1f}-{e['to']:.1f}s] {e['text'][:55]!r}")
        if len(rows) >= limit:
            break
    return "\n".join(rows) or "  (no readable content text)"


def _planner_tool(gw: OpenRouterGateway, messages: list[dict], name: str, model_cls: type[BaseModel], description: str,
                  reasoning_budget: int, max_tokens: int, local_tokens: int) -> tuple[BaseModel, dict]:
    """Use concise tool arguments and reasoning off locally. Cloud retains its explicit reasoning budget."""
    from cls_sidecar.openrouter_check import strict_schema

    local = gw.local_model is not None
    schema = strict_schema(model_cls, require_optional=not local)
    reasoning = {"enabled": False} if local else {"max_tokens": reasoning_budget}
    budget = min(max_tokens, local_tokens) if local else max_tokens
    temperature = 0.2 if local else 0.6

    def ask(prompt: list[dict], effort: dict, tokens: int) -> tuple[BaseModel, dict]:
        args, raw = gw.call_tool_json(PLANNER_FREE, prompt, name=name, schema=schema, description=description,
                                      reasoning=effort, max_tokens=tokens, temperature=temperature)
        return model_cls.model_validate(args), raw

    try:
        return ask(messages, reasoning, budget)
    except (GatewayError, ValidationError) as exc:
        if isinstance(exc, ValidationError):
            recoverable = local
        else:
            recoverable = any(marker in str(exc).lower() for marker in ("no tool call", "truncated", "invalid json"))
        if not recoverable:
            raise
        if local:
            task = (
                messages[-1]["content"]
                + "\nReturn a valid tool call now. Keep reasons under 6 words and omit all null/unused fields."
            )
            return ask([*messages[:-1], {"role": "user", "content": task}], {"effort": "low"}, min(max_tokens, int(budget * 1.5)))
        return ask(messages, {"enabled": False}, max_tokens)


def _messages(words: list[dict], task: str, profile: dict | None = None) -> list[dict]:
    return [
        {"role": "system", "content": _system_prompt(profile)},
        {"role": "user", "content": "Narration words (`index word @start_seconds`):\n" + _words_block(words)},
        {"role": "assistant", "content": "I have the numbered narration. I will use these word indices."},
        {"role": "user", "content": task},
    ]


def _normalize_beats(sheet: BeatSheet, n_words: int) -> BeatSheet:
    if n_words <= 0:
        raise ValueError("cannot plan beats for empty transcript")
    if not sheet.beats:
        return BeatSheet(beats=[PlannedBeat(first_word=0, intent="overview", pacing="standard", tone="neutral")])
    clamped = [
        b.model_copy(update={"first_word": max(0, min(b.first_word, n_words - 1))})
        for b in sheet.beats
    ]
    clamped.sort(key=lambda b: b.first_word)
    clamped[0] = clamped[0].model_copy(update={"first_word": 0})
    dedup: list[PlannedBeat] = []
    seen: set[int] = set()
    for b in clamped:
        if b.first_word not in seen:
            seen.add(b.first_word)
            dedup.append(b)
    return BeatSheet(beats=dedup)


def plan_beats(gw: OpenRouterGateway, words: list[dict], profile: dict | None = None) -> tuple[BeatSheet, dict]:
    if not words:
        raise ValueError("cannot plan beats for empty transcript")
    messages = _messages(words, "Split the narration into beats of one idea each (typically 5-15 s). Beat 0 starts at word 0. "
                         "Give each beat's first word index, intent, pacing and tone.", profile)
    parsed, raw = _planner_tool(gw, messages, "submit_beat_sheet", BeatSheet, "Submit the beat sheet.",
                                reasoning_budget=6000, max_tokens=16000, local_tokens=max(1600, len(words) * 6))
    return _normalize_beats(parsed, len(words)), raw


def _visual_response(profile: dict) -> type[VisualPlan] | None:
    devices = legacy_devices(profile)
    if not devices:
        return None
    if legacy_profile(profile):
        return VisualPlan
    visual = create_model("StyledVisual", __base__=PlannedVisual, device=(Literal.__getitem__(devices), ...))
    return create_model("StyledVisualPlan", __base__=VisualPlan, visuals=(list[visual], ...))


def plan_visuals(gw: OpenRouterGateway, words: list[dict], sheet: BeatSheet, ocr: dict, profile: dict | None = None) -> tuple[VisualPlan, dict]:
    profile = profile or default_profile()
    response = _visual_response(profile)
    if response is None:
        return VisualPlan(visuals=[]), {}
    sheet = _normalize_beats(sheet, len(words))
    parts = []
    target_total = 0
    for i, b in enumerate(sheet.beats):
        last = max(b.first_word, (sheet.beats[i + 1].first_word - 1) if i + 1 < len(sheet.beats) else len(words) - 1)
        start, end = words[b.first_word]["start"], words[last]["start"] + 0.5
        target = beat_target(end - start, b.pacing, profile)
        target_total += target
        parts.append(
            f"BEAT {i} words {b.first_word}-{last} ({start:.1f}-{end:.1f}s, {b.pacing}, {b.tone}, need {target}): {b.intent}\n"
            f"  names: {_names_on_screen(ocr, start, end)}\n"
            f"  screen:\n{_ocr_block(ocr, start, end, limit=8)}"
        )
    messages = _messages(
        words,
        "\n\n".join(parts)
        + "\n\nPlan all beats meeting `need` targets. Use only screen IDs listed in that beat (never window chrome, tabs, or breadcrumbs). "
        "For word_illustration set `brand`. Use code/terminal only when snippet is visible/spoken and non-empty. "
        "Keep `reason` <= 8 words and omit null/unused fields.", profile,
    )
    parsed, raw = _planner_tool(gw, messages, "submit_visual_plan", response, "Submit the visual plan.",
                                reasoning_budget=8000, max_tokens=32000, local_tokens=min(6500, max(4000, target_total * 140)))
    return parsed, raw


def style_target(duration_s: float, band: list[float]) -> int:
    return round(max(0, duration_s) * (band[0] + band[1]) / 120)


def beat_target(duration_s: float, pacing: str, profile: dict | None = None) -> int:
    if profile is None or legacy_profile(profile):
        return max(1, round(duration_s * BASELINE["rates"][pacing] / 60))
    section = {"dense": "intro", "standard": "body", "screen-carries": "demo"}[pacing]
    return style_target(duration_s, profile["pacing"]["visualsPerMin"][section])


def _room_line(room: float | None) -> str:
    """How much of the beat has free space for big words, as the compiler measured it on the footage."""
    if room is None:
        return ""
    if room < 0.25:
        return (f"  free space for big words/titles: {room:.0%} of the beat (the screen is full of code/text): do NOT add "
                "kinetic_caption or title here; use zoom_hold or ui_label on the on-screen text below, a logo, or a mood\n")
    return f"  free space for big words/titles: {room:.0%} of the beat\n"


def plan_topup(gw: OpenRouterGateway, words: list[dict], sheet: BeatSheet, ocr: dict,
               shortfalls: list[dict], profile: dict | None = None) -> tuple[VisualPlan, dict]:
    """One extra request: more visuals for beats that came out short after compiling.

    `shortfalls` items: {beat, start, end, have, need, planned: [str], dropped: [str], room: float | None}.
    """
    profile = profile or default_profile()
    response = _visual_response(profile)
    if response is None:
        return VisualPlan(visuals=[]), {}
    parts = []
    for s in shortfalls:
        b = sheet.beats[s["beat"]]
        idx = [i for i, w in enumerate(words) if s["start"] <= w["start"] < s["end"]]
        word_span = f"{idx[0]}-{idx[-1]}" if idx else "empty"
        parts.append(
            f"BEAT {s['beat']} words {word_span} ({s['start']:.1f}-{s['end']:.1f}s, {b.pacing}): have {s['have']}, need {s['need']} (+{s['need'] - s['have']}).\n"
            f"  planned: {'; '.join(s['planned']) or 'none'}\n"
            f"  rejected: {'; '.join(s['dropped']) or 'none'}\n"
            f"{_room_line(s.get('room'))}"
            f"  names: {_names_on_screen(ocr, s['start'], s['end'])}\n"
            f"  screen:\n{_ocr_block(ocr, s['start'], s['end'], limit=6)}"
        )
    messages = _messages(
        words,
        "Add only the missing visuals for these short beats. Pick new word indices from the transcript above, prefer software logos or listed UI content targets, "
        "keep reasons <= 8 words, and omit null/unused fields.\n\n" + "\n\n".join(parts), profile,
    )
    missing = sum(s["need"] - s["have"] for s in shortfalls)
    parsed, raw = _planner_tool(gw, messages, "submit_visual_plan", response, "Submit the additional visuals.",
                                reasoning_budget=8000, max_tokens=32000, local_tokens=min(4500, max(2000, missing * 150)))
    return parsed, raw


def usage_of(raw: dict) -> dict:
    u = raw.get("usage") or {}
    return {
        "model": raw.get("model"), "prompt_tokens": u.get("prompt_tokens"), "completion_tokens": u.get("completion_tokens"),
        "reasoning_tokens": (u.get("completion_tokens_details") or {}).get("reasoning_tokens"),
    }


def dump(model: BaseModel) -> str:
    return json.dumps(model.model_dump(), indent=1, ensure_ascii=False)

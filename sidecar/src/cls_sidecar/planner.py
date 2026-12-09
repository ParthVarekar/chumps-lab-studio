"""Semantic planning (blueprint §5.2 stage 3) through the configured model gateway.

Pass 1 — beat sheet: split the narration into beats of one idea each.
Pass 2 — visual plan: per beat, which words get which visual device.

Each pass answers through a forced tool call.
Anchors are word indices and OCR element ids; the compiler turns them into times and rectangles.
"""

from __future__ import annotations

import json
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, create_model

from cls_sidecar.gateway import PLANNER_FREE, GatewayError, OpenRouterGateway
from cls_sidecar.ocr import elements_between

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

STYLE = """You plan edits for "Chumps Lab", a faceless tech YouTube channel. The base footage is a screen
recording. Your decisions become motion graphics placed on top of it.

How this editor works (measured from his best-paced footage):
- The most frequent device is a LITERAL WORD ILLUSTRATION: when a product, brand or concept is spoken,
  its logo pops in (VMware logo on "VMware", GIMP's logo on "GIMP"). Only real brands/software have logos.
- ZOOM-AND-HOLD into the exact UI element being talked about, held for the explanation.
- UI LABEL: a short label placed on the UI element it explains, with an outline around it.
- KINETIC CAPTION: a single key word as big type. Use sparingly (max ~1 per 10 s), only for emphasis.
- SECTION HEADER: small persistent step header, e.g. "1. Install an app", when a new step starts.
- TITLE: big title when a new topic starts (max 1 per 30 s).
- COLOR CHIP when a colour is named. MEME (max 1 per 45 s) on a punchline or a strong emotion: set text
  to exactly ONE id from the MEME LIBRARY at the end of this prompt. MOOD effects
  (anger/sad/happy/shock/confusion) at most once per 45 s, only when the tone clearly calls for it.
- Pacing "standard": 12-18 visual changes per minute. "screen-carries": 5-8 per minute when the
  screen recording itself is the content (typing, demos). "dense": 35+ per minute (intros, jokes).
- Every visual is tied to one spoken word. Never repeat the same device three times in a row.
- The footage is the FINISHED edit: it already contains the creator's own overlays (big single words,
  logos). Those are filtered out of the on-screen text lists; never illustrate what is already shown.
- The transcript comes from speech recognition and MISHEARS NAMES. If a spoken name looks odd or
  out of place, prefer the matching name in "names seen on screen" (e.g. transcript "Zoom" while the
  screen says "Zorin" means Zorin). Never put up a logo for a misheard word.
- ui_label and zoom_hold targets must be on screen AT the anchor word's time: check each element's
  [from-to] time span against the word's timestamp.
- TECHNICAL VISUALS (use when they explain better than a logo):
  terminal  - a command typed in a terminal, when a command is spoken or shown (put it in `code`).
  code      - a short code snippet (max ~10 lines) that is on screen or read out (put it in `code`).
  neural_net- an animated neural network, only when the narration is about AI models/networks/layers.
  stat_chart- animated bars comparing numbers, gauge - a speedometer for one value. NEVER invent numbers:
              every value must be spoken in the narration of that beat, or don't use these devices.
- Section headers name the step in a few words. Only number them ("1. ...") when the narration itself
  numbers the step ("first one", "step two"). Never zoom into window chrome (title bars, tabs, menus).
"""

RATE = {"standard": 15, "screen-carries": 7, "dense": 35}  # visual events per minute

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
    recipe_ids = tuple(recipe["id"] for recipe in snapshot["recipes"])
    recipe_type = Literal.__getitem__(recipe_ids) | None if recipe_ids else type(None)
    choice = create_model(
        "GroundedAutoIntent", __base__=AutoIntentChoice,
        word=(Literal.__getitem__(word_ids), ...),
        target=(Literal.__getitem__(tuple(targets)) | None, None),
        recipe=(recipe_type, None),
    )
    limit = 12 if feedback else min(120, max(3, sum(beat["target_count"] for beat in beats) + 2))
    result = create_model("GroundedAutoPlan", __base__=AutoIntentPlan,
                          steps=(list[choice], Field(max_length=limit)))
    transcripts = "\n".join(f"{word['id']} {word['text']} @{word['start']:.2f}" for word in words)
    catalogue = json.dumps({"beats": beats, "regions": snapshot["regions"], "recipes": snapshot["recipes"]}, ensure_ascii=False)
    task = f"Plan up to {limit} visual steps. Use the supplied word and target IDs. Catalogue:\n{catalogue}"
    if feedback:
        task = (
            f"Propose up to {limit} new steps to address these deterministic checks. Existing accepted steps stay. "
            f"Use new anchors separated from accepted camera holds. Add only visuals that fit the narrated topic. "
            f"Catalogue:\n{catalogue}\nChecks and accepted timings:\n{json.dumps(feedback, ensure_ascii=False)}"
        )
    messages = [
        {"role": "system", "content": AUTO_STYLE},
        {"role": "user", "content": "Narration (ID, text and sequence seconds):\n" + transcripts},
        {"role": "assistant", "content": "I have the word IDs and their sequence timing."},
        {"role": "user", "content": task},
    ]
    return _planner_tool(gw, messages, "repair_v2_intents" if feedback else "plan_v2_intents", result,
                         "Choose checked editing intents anchored to the supplied IDs.",
                         reasoning_budget=1500, max_tokens=6500, local_tokens=3200 if not feedback else 1600)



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


def _system_prompt() -> str:
    return STYLE + _meme_menu()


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


def _messages(words: list[dict], task: str) -> list[dict]:
    return [
        {"role": "system", "content": _system_prompt()},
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


def plan_beats(gw: OpenRouterGateway, words: list[dict]) -> tuple[BeatSheet, dict]:
    if not words:
        raise ValueError("cannot plan beats for empty transcript")
    messages = _messages(words, "Split the narration into beats of one idea each (typically 5-15 s). Beat 0 starts at word 0. "
                         "Give each beat's first word index, intent, pacing and tone.")
    parsed, raw = _planner_tool(gw, messages, "submit_beat_sheet", BeatSheet, "Submit the beat sheet.",
                                reasoning_budget=6000, max_tokens=16000, local_tokens=max(1600, len(words) * 6))
    return _normalize_beats(parsed, len(words)), raw


def plan_visuals(gw: OpenRouterGateway, words: list[dict], sheet: BeatSheet, ocr: dict) -> tuple[VisualPlan, dict]:
    sheet = _normalize_beats(sheet, len(words))
    parts = []
    target_total = 0
    for i, b in enumerate(sheet.beats):
        last = max(b.first_word, (sheet.beats[i + 1].first_word - 1) if i + 1 < len(sheet.beats) else len(words) - 1)
        start, end = words[b.first_word]["start"], words[last]["start"] + 0.5
        target = beat_target(end - start, b.pacing)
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
        "Keep `reason` <= 8 words and omit null/unused fields.",
    )
    parsed, raw = _planner_tool(gw, messages, "submit_visual_plan", VisualPlan, "Submit the visual plan.",
                                reasoning_budget=8000, max_tokens=32000, local_tokens=min(6500, max(4000, target_total * 140)))
    return parsed, raw


def beat_target(duration_s: float, pacing: str) -> int:
    return max(1, round(duration_s * RATE[pacing] / 60))


def _room_line(room: float | None) -> str:
    """How much of the beat has free space for big words, as the compiler measured it on the footage."""
    if room is None:
        return ""
    if room < 0.25:
        return (f"  free space for big words/titles: {room:.0%} of the beat (the screen is full of code/text): do NOT add "
                "kinetic_caption or title here; use zoom_hold or ui_label on the on-screen text below, a logo, or a mood\n")
    return f"  free space for big words/titles: {room:.0%} of the beat\n"


def plan_topup(gw: OpenRouterGateway, words: list[dict], sheet: BeatSheet, ocr: dict,
               shortfalls: list[dict]) -> tuple[VisualPlan, dict]:
    """One extra request: more visuals for beats that came out short after compiling.

    `shortfalls` items: {beat, start, end, have, need, planned: [str], dropped: [str], room: float | None}.
    """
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
        "keep reasons <= 8 words, and omit null/unused fields.\n\n" + "\n\n".join(parts),
    )
    missing = sum(s["need"] - s["have"] for s in shortfalls)
    parsed, raw = _planner_tool(gw, messages, "submit_visual_plan", VisualPlan, "Submit the additional visuals.",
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

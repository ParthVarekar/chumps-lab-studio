"""Clickless smart zoom: deterministic speech-to-OCR + frame-diff alignment (T-0046).

Works completely offline with zero LLM or external calls:
  1. Loads word timings (`words.json`), OCR boxes (`ocr.json`), and footage motion (`analysis/motion.json` via
     `cls_sidecar.footage.Motion`).
  2. Filters out OS bars, browser/OBS chrome, far-right rails, bottom taskbars, and persistent sidebar nav.
  3. Extracts spoken cue windows from `words.json`, expands programming/numeric speech synonyms
     (`for loop` -> `for (`, `plus plus` -> `++`, `five` -> `5`, `initialization` -> `initialization`, etc.),
     and computes fuzzy lexical + saliency scores against active OCR elements.
  4. Uses optional OpenCV frame-diff regions on explicit UI/code action cues when OCR alone is sparse.
  5. Enforces strict motion/scroll avoidance (`Motion`), chrome exclusion, explanation hold, and 16:9 camera bounds.
"""

from __future__ import annotations

import argparse
import difflib
import json
import math
import os
import re
import sys
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from cls_sidecar.footage import Motion, analyse, segments

STOPWORDS = frozenset({
    "a", "about", "after", "all", "an", "and", "any", "are", "as", "at", "be", "because", "been",
    "before", "but", "by", "can", "could", "did", "do", "does", "done", "each", "either", "every",
    "few", "for", "from", "get", "gets", "give", "gives", "go", "goes", "going", "got", "had", "has",
    "have", "he", "here", "her", "hers", "him", "his", "how", "i", "if", "in", "into", "is", "it",
    "its", "just", "keep", "keeps", "let", "lets", "let's", "like", "made", "make", "makes", "many",
    "may", "me", "more", "most", "much", "must", "my", "need", "needs", "never", "new", "no", "not",
    "now", "of", "on", "once", "only", "or", "other", "our", "ours", "out", "over", "own", "put",
    "quite", "rather", "really", "right", "same", "say", "says", "see", "she", "should", "so", "some",
    "something", "start", "starts", "such", "take", "takes", "tell", "tells", "than", "that", "thats",
    "that's", "the", "their", "theirs", "them", "then", "there", "these", "they", "this", "those",
    "three", "through", "to", "too", "two", "under", "up", "upon", "us", "use", "used", "uses", "very",
    "want", "wants", "was", "way", "we", "were", "what", "when", "where", "whether", "which", "while",
    "who", "why", "will", "with", "without", "would", "yeah", "yes", "you", "your", "yours", "up",
    "next", "here's", "inside", "outside", "kind", "kinds", "part", "parts", "thing", "things", "time",
    "times", "unk",
})

# Keep core technical/programming keywords even if they overlap English prepositions ("for", "while", "if", "return", "int").
TECH_KEEP = frozenset({
    "for", "while", "if", "else", "return", "int", "void", "cout", "cin", "std", "main", "loop", "loops",
    "include", "iostream", "namespace", "condition", "initialization", "initialize", "update", "updation",
    "output", "syntax", "hello", "world", "hundred", "five", "one", "variable", "increment", "decrement",
    "settings", "env", "error", "save", "export", "terminal", "console",
})

SPOKEN_SYNONYMS: dict[str, list[str]] = {
    "zero": ["0"],
    "one": ["1"],
    "two": ["2"],
    "three": ["3"],
    "four": ["4"],
    "five": ["5"],
    "six": ["6"],
    "seven": ["7"],
    "eight": ["8"],
    "nine": ["9"],
    "ten": ["10"],
    "twenty": ["20"],
    "hundred": ["100"],
    "equals": ["="],
    "equal": ["=", "<="],
    "less": ["<", "<="],
    "greater": [">", ">="],
    "plus": ["+"],
    "minus": ["-"],
    "print": ["cout"],
    "printed": ["cout"],
    "statement": ["cout", ";"],
    "copy": ["cout"],
    "paste": ["cout"],
    "brackets": ["("],
    "parentheses": ["("],
    "update": ["updation", "update", "++"],
    "updating": ["updation", "update", "++"],
    "initialization": ["initialization", "initialize", "init"],
    "initialize": ["initialization", "initialize"],
    "condition": ["condition", "i < 5", "i <= 5"],
    "loop": ["loop", "loops", "for", "while"],
    "loops": ["loops", "loop"],
    "forever": ["update", "while", "i++"],
    "12345": ["1", "2", "3", "4", "5"],
    "output": ["output", "ouput"],
}

PHRASE_REPLACEMENTS: list[tuple[str, str]] = [
    ("c<unk>", "c++"),
    ("c plus plus", "c++"),
    ("plus plus", "++"),
    ("less than or equal", "<="),
    ("greater than or equal", ">="),
    ("for loop", "for"),
    ("while loop", "while"),
    ("hello world", "hello world"),
    ("hundred times", "100 times"),
    ("five times", "5 times"),
    ("equals one", "= 1"),
    ("at 1", "= 1"),
]

ACTION_CUE_WORDS = frozenset({
    "click", "look", "type", "put", "open", "select", "press", "run", "running", "output",
    "change", "changes", "check", "checks", "write", "start", "forever", "settings", "env",
})

CHROME_TOP_Y = 14.0
CHROME_SUBNAV_Y = 17.5
CHROME_BOTTOM_Y = 89.5
CHROME_RIGHT_X = 76.0
NAV_TEXT_RE = re.compile(
    r"^(file|edit|view|go|run|terminal|help|docks|profile|tools|explore|courses|"
    r"interview questions|examples|quizzes|projects|cheatsheet|oop|exception handling|"
    r"stl|dsa c\+\+|c\+\+ basics|core concepts|summer skillup|share your experiences|"
    r"standard template library|practice & problems|scene transitions|audio mixer|"
    r"desktop audio|sources|controls|filters|properties)$",
    re.I,
)


def _norm_text(s: str) -> str:
    low = (s or "").lower().replace("<unk>", "++")
    for src, dst in PHRASE_REPLACEMENTS:
        low = low.replace(src, dst)
    return re.sub(r"\s+", " ", low).strip()


def _tokenize(s: str, keep_stop: bool = False) -> list[str]:
    norm = _norm_text(s)
    # Keep code symbols like c++, i++, <=, >=, words, and numbers
    raw = re.findall(r"[a-z]+\+\+|\+\+|--|<=|>=|==|!=|<<|>>|[a-z0-9_+#.]+", norm)
    out: list[str] = []
    for tok in raw:
        t = tok.strip(".,!?:;\"'()[]{}")
        if not t:
            continue
        if not keep_stop and t in STOPWORDS and t not in TECH_KEEP:
            continue
        out.append(t)
    return out


def _expand_spoken_tokens(tokens: list[str]) -> list[str]:
    expanded: list[str] = []
    seen: set[str] = set()
    # The recogniser glues numbers to the word before them ("to10", "hits0"): keep the pieces too.
    pieces = [q for t in tokens for q in ([t, *re.findall(r"[a-z]{2,}|\d+", t)] if re.fullmatch(r"[a-z]{2,}\d+", t) else [t])]
    for t in pieces:
        if t in STOPWORDS and t not in TECH_KEEP:
            continue
        if t not in seen:
            seen.add(t)
            expanded.append(t)
        for syn in SPOKEN_SYNONYMS.get(t, []):
            for st in _tokenize(syn, keep_stop=True):
                if st not in seen:
                    seen.add(st)
                    expanded.append(st)
    return expanded


def load_words(words_path: Path) -> list[dict[str, Any]]:
    raw = json.loads(words_path.read_text(encoding="utf-8"))
    words = raw["words"] if isinstance(raw, dict) and "words" in raw else raw
    out: list[dict[str, Any]] = []
    for w in words:
        txt = str(w.get("text", "")).strip()
        if not txt:
            continue
        start = float(w.get("start", 0.0))
        end = float(w.get("end", start))
        out.append({"text": txt, "start": start, "end": max(start, end)})
    return out


def load_ocr(ocr_path: Path) -> tuple[list[dict[str, Any]], float]:
    raw = json.loads(ocr_path.read_text(encoding="utf-8"))
    els = raw.get("elements", []) if isinstance(raw, dict) else raw
    dur = float(raw.get("duration", 0.0)) if isinstance(raw, dict) else 0.0
    out: list[dict[str, Any]] = []
    for idx, el in enumerate(els):
        rect = el.get("rect") or {}
        x = float(rect.get("x", 0.0))
        y = float(rect.get("y", 0.0))
        w = float(rect.get("w", 0.0))
        h = float(rect.get("h", 0.0))
        fr = float(el.get("from", 0.0))
        to = float(el.get("to", fr))
        dur = max(dur, to)
        txt = str(el.get("text", "")).strip()
        if w <= 0 or h <= 0 or not txt:
            continue
        out.append({
            "id": str(el.get("id", f"o{idx}")),
            "text": txt,
            "rect": {"x": x, "y": y, "w": w, "h": h},
            "from": fr,
            "to": to,
        })
    return out, dur


_CARET_RE = re.compile(r"[|\u2502\u258f\u2588_]+$")


def merge_typed_lines(elements: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Join the pictures of one line being typed ("while", "while count", "while count > 0:|") into a single element.

    OCR samples a line several times while it grows, so its early versions are on screen for half a second each. They
    share an origin and each text starts with the one before it; together they are one line, seen from the first
    character on. Without this, live coding never gets a zoom: the best match is a half-typed line that is gone again.
    """
    out: list[dict[str, Any]] = []
    for e in sorted(elements, key=lambda x: (x["from"], x["to"])):
        text = _CARET_RE.sub("", e["text"]).rstrip()
        joined = False
        for prev in reversed(out):
            a, b = prev["rect"], e["rect"]
            if abs(a["x"] - b["x"]) > 0.9 or abs((a["y"] + a["h"] / 2) - (b["y"] + b["h"] / 2)) > 1.4 or not -0.05 <= e["from"] - prev["to"] <= 1.6:
                continue
            old = prev["text"]
            if len(old) >= 2 and re.sub(r"\s+", "", text).startswith(re.sub(r"\s+", "", old)):
                prev.update(text=text or old, rect=b if b["w"] >= a["w"] else a, to=max(prev["to"], e["to"]))
                joined = True
            break
        if not joined:
            out.append({**e, "text": text or e["text"]})
    return out


def _compute_persistent_sidebar_texts(elements: list[dict[str, Any]], total_dur: float) -> set[str]:
    """Identify recurring navigation text inside the left sidebar rail (x + w <= 22.5)."""
    spans: dict[str, float] = {}
    for el in elements:
        r = el["rect"]
        if r["x"] + r["w"] <= 22.8:
            key = el["text"].strip().lower()
            spans[key] = spans.get(key, 0.0) + max(0.0, el["to"] - el["from"])
    thresh = max(12.0, total_dur * 0.25)
    return {k for k, v in spans.items() if v >= thresh}


def is_chrome_box(
    rect: dict[str, float],
    text: str,
    persistent_sidebar: set[str] | None = None,
) -> bool:
    """Return True if an OCR box belongs to browser/IDE/OS chrome rather than primary content."""
    x = float(rect["x"])
    y = float(rect["y"])
    w = float(rect["w"])
    h = float(rect["h"])
    t_clean = (text or "").strip()
    t_low = t_clean.lower()

    if y < CHROME_TOP_Y:
        return True
    if y + h > CHROME_BOTTOM_Y:
        return True
    if x >= CHROME_RIGHT_X:
        return True
    if re.search(r"https?://|localhost:\d+|\.com/|\.org/", t_low):
        return True
    if NAV_TEXT_RE.match(t_clean):
        return True
    if y < CHROME_SUBNAV_Y and len(t_clean.split()) <= 4 and (h <= 3.3 or x < 22.0):
        # Allow true centered headings only below top menu strip, filter IDE/webpage nav items at y<17.5
        if any(k in t_low for k in ("file", "edit", "view", "go", "run", "tutorial", "question", "quiz", "project", "cheat", "oop", "stl", "dsa", "donate")):
            return True
    if persistent_sidebar and x + w <= 22.8 and t_low in persistent_sidebar:
        return True
    if x + w <= 22.5 and len(t_clean) <= 28:
        # Narrow left rail is almost always sidebar chrome in docs/IDEs
        return True
    if re.fullmatch(r"\d{1,3}", t_clean) and w <= 3.0 and x < 26.5:
        # Filter bare IDE editor gutter line numbers (e.g. VS Code line 10, 11, 12)
        return True
    return False


def build_speech_cues(words: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Build clause-level cues plus focused 3-5 word sliding windows for sharp alignment."""
    if not words:
        return []
    clauses: list[list[dict[str, Any]]] = []
    cur: list[dict[str, Any]] = []
    for w in words:
        if cur:
            gap = w["start"] - cur[-1]["end"]
            prev_end_punct = cur[-1]["text"].endswith((".", "?", "!"))
            if gap >= 0.55 or prev_end_punct or len(cur) >= 13:
                clauses.append(cur)
                cur = []
        cur.append(w)
    if cur:
        clauses.append(cur)

    cues: list[dict[str, Any]] = []
    for cl in clauses:
        text = " ".join(x["text"] for x in cl)
        cues.append({
            "text": text,
            "start": cl[0]["start"],
            "end": cl[-1]["end"],
            "is_clause": True,
        })
        if len(cl) >= 6:
            # Slide 4-word windows inside longer clauses to pinpoint sub-references
            for i in range(0, len(cl) - 3, 2):
                sub = cl[i : min(len(cl), i + 5)]
                cues.append({
                    "text": " ".join(x["text"] for x in sub),
                    "start": sub[0]["start"],
                    "end": sub[-1]["end"],
                    "is_clause": False,
                })
    return cues


def _lexical_score(cue_text: str, ocr_el: dict[str, Any]) -> tuple[float, list[str]]:
    """Compute fuzzy lexical + saliency score between a spoken cue and an OCR element."""
    cue_base = _tokenize(cue_text, keep_stop=False)
    if not cue_base:
        return 0.0, []
    cue_tokens = _expand_spoken_tokens(cue_base)
    ocr_text = ocr_el["text"]
    ocr_tokens = _tokenize(ocr_text, keep_stop=False)
    if not ocr_tokens:
        ocr_tokens = _tokenize(ocr_text, keep_stop=True)
    if not ocr_tokens:
        return 0.0, []

    ocr_norm = _norm_text(ocr_text)
    cue_norm = _norm_text(cue_text)
    matched: list[str] = []
    score = 0.0

    ocr_set = set(ocr_tokens)
    for ct in cue_tokens:
        is_num = ct.isdigit()
        if ct in ocr_set:
            matched.append(ct)
            weight = 0.09 if (is_num and len(ct) == 1) else (0.26 if len(ct) >= 5 or any(ch in ct for ch in "+=<>*") else 0.16)
            score += weight
            continue
        if is_num:
            # Never fuzzy-match numbers with SequenceMatcher ("100" vs "10" would falsely match at 0.80)
            continue
        best_sim = 0.0
        for ot in ocr_tokens:
            if ot.isdigit() or abs(len(ct) - len(ot)) > 4:
                continue
            sim = difflib.SequenceMatcher(None, ct, ot).ratio()
            if sim > best_sim:
                best_sim = sim
        if best_sim >= 0.82:
            matched.append(ct)
            score += 0.18 * best_sim

    # Small numbers are everywhere on a screen: "take one away" must not zoom in on sleep(1).
    if not matched or (all(m.isdigit() and len(m) == 1 for m in matched) and len(set(matched)) < 3):
        return 0.0, []

    # Space-collapsed sequence match bonus (e.g. spoken "12345" -> OCR "1 2 3 4 5")
    cue_compact = re.sub(r"\s+", "", cue_norm)
    ocr_compact = re.sub(r"\s+", "", ocr_norm)
    if len(ocr_compact) >= 4 and len(cue_compact) >= 4 and (ocr_compact in cue_compact or any(len(ct) >= 4 and ct.isdigit() and ct == ocr_compact for ct in cue_base)):
        score += 0.45

    # Phrase overlap bonus (consecutive normalized words)
    if len(cue_base) >= 2:
        for i in range(len(cue_base) - 1):
            bg = f"{cue_base[i]} {cue_base[i + 1]}"
            if bg in ocr_norm:
                score += 0.24

    # Coverage relative to shorter string
    uniq_matched = len(set(matched))
    coverage = uniq_matched / max(1, min(len(set(cue_base)), len(ocr_set)))
    score += 0.22 * min(1.0, coverage)

    # Reject pure weak single short word inside huge paragraph prose
    r = ocr_el["rect"]
    w = r["w"]
    if w > 40.0 and uniq_matched < 2:
        return 0.0, []

    # Strong preference for concise UI labels, headings, and code lines over wide prose paragraphs
    if w <= 28.0:
        score += 0.22
    elif w <= 36.0:
        score += 0.08
    elif w > 42.0:
        score -= 0.28

    # Prefer code-like / heading OCR lines when spoken cue references code/syntax
    if re.search(r"[{}();<>]|#include|cout|while|for\b|int\b|return\b|\+\+|1 2 3 4 5", ocr_norm):
        score += 0.12

    # Extra penalty if OCR text is a long narrative paragraph (> 70 chars)
    if len(ocr_text) > 70 and uniq_matched < 4:
        score -= 0.20

    return max(0.0, score), sorted(set(matched))


def detect_diff_regions(
    video_path: Path,
    t0: float,
    t1: float,
    persistent_sidebar: set[str] | None = None,
) -> list[dict[str, float]]:
    """Find non-chrome localized frame-change bounding boxes (in %) between two still frames around [t0, t1]."""
    if not video_path.exists():
        return []
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        cap.release()
        return []
    try:
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        n_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        if n_frames < 2:
            return []
        f0 = max(0, min(n_frames - 1, int(round(max(0.0, t0) * fps))))
        f1 = max(0, min(n_frames - 1, int(round(max(0.0, t1) * fps))))
        if f1 <= f0:
            return []
        cap.set(cv2.CAP_PROP_POS_FRAMES, f0)
        ok0, img0 = cap.read()
        cap.set(cv2.CAP_PROP_POS_FRAMES, f1)
        ok1, img1 = cap.read()
        if not ok0 or not ok1:
            return []

        g0 = cv2.cvtColor(cv2.resize(img0, (320, 180)), cv2.COLOR_BGR2GRAY)
        g1 = cv2.cvtColor(cv2.resize(img1, (320, 180)), cv2.COLOR_BGR2GRAY)
        diff = cv2.absdiff(g0, g1)
        _, mask = cv2.threshold(diff, 28, 255, cv2.THRESH_BINARY)
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 3))
        dilated = cv2.dilate(mask, kernel, iterations=2)
        changed_ratio = float((mask > 0).mean())
        # Ignore full-screen transitions/scrolls
        if changed_ratio < 0.001 or changed_ratio > 0.25:
            return []

        contours, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        boxes: list[dict[str, float]] = []
        for cnt in contours:
            bx, by, bw, bh = cv2.boundingRect(cnt)
            rx = (bx / 320.0) * 100.0
            ry = (by / 180.0) * 100.0
            rw = (bw / 320.0) * 100.0
            rh = (bh / 180.0) * 100.0
            rect = {"x": round(rx, 2), "y": round(ry, 2), "w": round(rw, 2), "h": round(rh, 2)}
            area = rw * rh
            if area < 4.0 or area > 1800.0:
                continue
            if is_chrome_box(rect, "", persistent_sidebar):
                continue
            boxes.append(rect)
        boxes.sort(key=lambda b: b["w"] * b["h"], reverse=True)
        return boxes[:4]
    finally:
        cap.release()


def _overlap_area(a: dict[str, float], b: dict[str, float]) -> float:
    x0 = max(a["x"], b["x"])
    y0 = max(a["y"], b["y"])
    x1 = min(a["x"] + a["w"], b["x"] + b["w"])
    y1 = min(a["y"] + a["h"], b["y"] + b["h"])
    return max(0.0, x1 - x0) * max(0.0, y1 - y0)


def compute_zoom_box(target_box: dict[str, float]) -> dict[str, float]:
    """Frame a 16:9 normalized camera viewport around target_box, clamped safely inside [0, 100]."""
    tw = float(target_box["w"])
    th = float(target_box["h"])
    cx = float(target_box["x"]) + tw / 2.0
    cy = float(target_box["y"]) + th / 2.0

    # Comfortable reading zoom (~1.7x - 2.3x): box width 42%..62%
    box_w = max(42.0, min(64.0, max(tw * 2.2 + 18.0, th * 4.2 + 24.0)))
    box_h = box_w  # equal percentage on 16:9 preserves 16:9 aspect ratio

    x = max(0.0, min(100.0 - box_w, cx - box_w / 2.0))
    y = max(0.0, min(100.0 - box_h, cy - box_h / 2.0))
    return {
        "x": round(x, 2),
        "y": round(y, 2),
        "w": round(box_w, 2),
        "h": round(box_h, 2),
    }


def _resolve_still_span(
    cue_start: float,
    cue_end: float,
    ocr_from: float,
    ocr_to: float,
    motion_segs: list[list[float]],
    total_dur: float,
    min_hold: float = 1.25,
    pad: float = 0.22,
) -> tuple[float, float] | None:
    """Resolve a zoom [start, end] that holds through explanation and NEVER touches a scroll/cut."""
    start = max(0.0, cue_start - 0.15, ocr_from)
    for m0, m1, _ in motion_segs:
        if m0 - pad <= start <= m1 + pad:
            # Cue starts inside/right beside a scroll -> wait until scroll finishes if target stays visible
            start = max(start, m1 + pad + 0.05)

    # Re-verify start is not inside any padded motion segment after shifting
    for m0, m1, _ in motion_segs:
        if m0 - 0.08 <= start <= m1 + 0.08:
            return None

    next_m = total_dur
    for m0, _, _ in motion_segs:
        if m0 > start + 0.05:
            next_m = min(next_m, m0 - 0.15)
            break

    desired_end = max(cue_end + 0.45, start + 2.4)
    end = min(desired_end, ocr_to, next_m, start + 6.5, total_dur)
    if end - start < min_hold:
        return None

    # Hard check: no sample inside [start, end] intersects raw motion segment
    for m0, m1, _ in motion_segs:
        if start < m1 - 0.02 and end > m0 + 0.02:
            return None

    return round(start, 2), round(end, 2)


MIN_CORE = 2.2  # a zoom can be cut this short to make room for the next one
MAX_HOLD = 7.0
LATE = 0.6      # seconds after its words are over in which a zoom that had to wait for a scroll still makes sense
AGAIN = 8.0     # seconds after leaving a line in which going back to it looks like a mistake


def _too_late(start: float, cue_end: float, motion_segs: list[list[float]]) -> bool:
    """The page scrolled while something was said about it, and when it stands still the talk has moved on."""
    return start > cue_end + LATE and any(m1 > cue_end - 1.0 and m0 < start for m0, m1, _ in motion_segs)


def _reads_as_something_else(box: dict[str, float], span: tuple[float, float], elements: list[dict[str, Any]], cue_text: str) -> bool:
    """Something moves here, but what is written here is not what is being said: a sentence being selected, a row being passed."""
    said = set(_tokenize(cue_text))
    there: set[str] = set()
    for e in elements:
        r = e["rect"]
        if e["from"] < span[1] and e["to"] > span[0] and _overlap_area(r, box) > 0.15:
            there |= {t for t in _tokenize(e["text"]) if len(t) >= 3}
    return len(there) >= 3 and not there & said


def choose_zooms(candidates: list[dict[str, Any]], *, min_gap: float, limit: int) -> list[dict[str, Any]]:
    """Pick the best set of zooms, the way an editor would.

    Talking on about the same line keeps the camera there (one longer zoom, not out and in again). Then the set with the
    highest total score wins, where a zoom may end early so that the next good moment still gets its `min_gap` of air.
    Taking the highest score first instead loses good moments to a conflict of a few frames.
    """
    merged: list[dict[str, Any]] = []
    last_on: dict[Any, dict[str, Any]] = {}
    for c in sorted(candidates, key=lambda p: (p["start"], -p["score"])):
        prev = last_on.get(c["ocrId"]) if c["ocrId"] is not None else None
        if prev is not None and c["start"] <= prev["end"] + 1.0:
            prev["end"] = round(max(prev["end"], min(c["end"], prev["start"] + MAX_HOLD)), 2)
            if c["score"] > prev["score"]:
                prev.update(score=c["score"], matchedTokens=c["matchedTokens"], kind=c["kind"])
            continue
        c = dict(c)
        merged.append(c)
        last_on[c["ocrId"]] = c

    # Back to the line the camera has just left, for a weaker reason: no.
    merged = [
        c for c in merged
        if not any(p is not c and p["start"] < c["start"] < p["end"] + AGAIN and p["score"] >= c["score"] + 0.1 and _norm_text(p.get("targetText", "")) == _norm_text(c.get("targetText", "")) != "" for p in merged)
    ]
    merged.sort(key=lambda p: p["start"])
    core = [min(p["end"], p["start"] + MIN_CORE) for p in merged]
    n = len(merged)
    best: list[list[tuple[float, int]]] = [[(0.0, -1)] * (limit + 1) for _ in range(n)]  # total score, previous pick
    for i, p in enumerate(merged):
        for k in range(1, limit + 1):
            top, link = 0.0, -1
            if k > 1:
                for j in range(i):
                    if core[j] + min_gap <= p["start"] and best[j][k - 1][0] > top:
                        top, link = best[j][k - 1][0], j
                if link < 0:
                    continue
            best[i][k] = (top + p["score"], link)
    end = max(((best[i][k][0], i, k) for i in range(n) for k in range(1, limit + 1)), default=None)
    chosen: list[dict[str, Any]] = []
    while end is not None and end[1] >= 0 and end[2] >= 1:
        _, i, k = end
        chosen.append(merged[i])
        end = (0.0, best[i][k][1], k - 1)
    chosen.reverse()
    for p, q in zip(chosen, chosen[1:]):
        p["end"] = round(min(p["end"], max(p["start"] + min(MIN_CORE, p["end"] - p["start"]), q["start"] - min_gap)), 2)
    return chosen


def propose_smart_zooms(
    *,
    words: list[dict[str, Any]],
    elements: list[dict[str, Any]],
    motion_segs: list[list[float]],
    duration: float | None = None,
    video_path: Path | None = None,
    max_proposals: int = 12,
    min_score: float = 0.42,
    min_gap: float = 2.5,
) -> dict[str, Any]:
    """Deterministically propose clickless smart zooms & highlights without calling any LLM."""
    w_dur = words[-1]["end"] if words else 0.0
    o_dur = max((e["to"] for e in elements), default=0.0)
    total_dur = max(float(duration or 0.0), w_dur, o_dur)

    elements = merge_typed_lines(elements)
    persistent_sidebar = _compute_persistent_sidebar_texts(elements, total_dur)
    content_elements = [e for e in elements if not is_chrome_box(e["rect"], e["text"], persistent_sidebar)]

    cues = build_speech_cues(words)
    candidates: list[dict[str, Any]] = []

    for cue in cues:
        c0 = float(cue["start"])
        c1 = float(cue["end"])
        active = [
            e for e in content_elements
            if e["to"] >= c0 - 0.8 and e["from"] <= c1 + 1.2
        ]
        ranked: list[tuple[float, dict[str, Any], list[str]]] = []
        for el in active:
            sc, matched = _lexical_score(cue["text"], el)
            if sc > 0:
                # People talk about the line they just wrote.
                ranked.append((sc + (0.07 if -1.0 <= c0 - el["from"] <= 3.0 else 0.0), el, matched))
        ranked.sort(key=lambda r: r[0], reverse=True)
        spans = [(r, _resolve_still_span(c0, c1, r[1]["from"], r[1]["to"], motion_segs, total_dur)) for r in ranked]
        fits = [r for r, s in spans if s is not None and not _too_late(s[0], c1, motion_segs)]
        best_score, best_el, best_matched = (fits or ranked or [(0.0, None, [])])[0]

        cue_tokens_all = set(_tokenize(cue["text"], keep_stop=True))
        is_action = bool(cue_tokens_all & ACTION_CUE_WORDS)

        # Optional frame-diff region check for action cues or sparse OCR regions
        diff_boxes: list[dict[str, float]] = []
        if video_path is not None and is_action and (best_score < 0.72 or best_el is None):
            span_probe = _resolve_still_span(c0, c1, max(0.0, c0 - 1.0), min(total_dur, c1 + 4.0), motion_segs, total_dur, min_hold=1.0)
            if span_probe:
                diff_boxes = detect_diff_regions(video_path, span_probe[0], min(span_probe[1], span_probe[0] + 2.5), persistent_sidebar)

        if best_el is not None and diff_boxes:
            if any(_overlap_area(best_el["rect"], db) > 0.2 for db in diff_boxes):
                best_score += 0.16

        if best_el is not None and best_score >= min_score:
            span = _resolve_still_span(c0, c1, best_el["from"], best_el["to"], motion_segs, total_dur)
            if span is None or _too_late(span[0], c1, motion_segs):
                continue
            tbox = best_el["rect"]
            zbox = compute_zoom_box(tbox)
            is_compact = tbox["w"] <= 28.0 and tbox["h"] <= 6.5 and best_score >= 0.52
            candidates.append({
                "start": span[0],
                "end": span[1],
                "score": round(min(1.0, best_score), 3),
                "kind": "zoom_highlight" if is_compact else "zoom",
                "cueText": cue["text"],
                "targetText": best_el["text"],
                "ocrId": best_el["id"],
                "matchedTokens": best_matched,
                "source": "ocr+diff" if diff_boxes else "ocr",
                "targetBox": tbox,
                "zoomBox": zbox,
            })
        elif best_el is None and diff_boxes and is_action:
            span = _resolve_still_span(c0, c1, max(0.0, c0 - 0.5), min(total_dur, c1 + 4.0), motion_segs, total_dur)
            if span is not None and not _too_late(span[0], c1, motion_segs) and not _reads_as_something_else(diff_boxes[0], span, content_elements, cue["text"]):
                tbox = diff_boxes[0]
                zbox = compute_zoom_box(tbox)
                candidates.append({
                    "start": span[0],
                    "end": span[1],
                    "score": 0.48,
                    "kind": "zoom_highlight",
                    "cueText": cue["text"],
                    "targetText": "Frame activity",
                    "ocrId": None,
                    "matchedTokens": sorted(cue_tokens_all & ACTION_CUE_WORDS),
                    "source": "frame-diff",
                    "targetBox": tbox,
                    "zoomBox": zbox,
                })

    chosen = choose_zooms(candidates, min_gap=min_gap, limit=max_proposals)
    chosen.sort(key=lambda p: p["start"])
    for idx, p in enumerate(chosen, start=1):
        p["id"] = f"sz{idx}"

    return {
        "ok": True,
        "mode": "offline-deterministic",
        "duration": round(total_dur, 2),
        "motionSegments": len(motion_segs),
        "proposals": chosen,
    }


def run_project(
    project_dir: Path,
    *,
    video_path: Path | None = None,
    max_proposals: int = 12,
    min_score: float = 0.42,
    min_gap: float = 2.5,
) -> dict[str, Any]:
    """Run clickless smart zoom alignment on an existing project folder."""
    words_file = project_dir / "words.json"
    ocr_file = project_dir / "ocr.json"
    if not words_file.exists():
        raise FileNotFoundError(f"Missing words.json in {project_dir}")
    if not ocr_file.exists():
        raise FileNotFoundError(f"Missing ocr.json in {project_dir}")

    words = load_words(words_file)
    elements, ocr_dur = load_ocr(ocr_file)
    mot = Motion(project_dir)
    segs = mot.segs
    vid = video_path or (project_dir / "media" / "footage.mp4")
    if not segs and vid.exists():
        segs = segments(analyse(vid))

    return propose_smart_zooms(
        words=words,
        elements=elements,
        motion_segs=segs,
        duration=ocr_dur,
        video_path=vid if vid.exists() else None,
        max_proposals=max_proposals,
        min_score=min_score,
        min_gap=min_gap,
    )


def _emit_cli_error(exc: BaseException) -> None:
    payload = {
        "code": getattr(exc, "code", type(exc).__name__),
        "packId": getattr(exc, "pack_id", None),
        "message": str(exc).strip() or type(exc).__name__,
    }
    print(f"CLS_ERROR_JSON:{json.dumps(payload, ensure_ascii=False)}", file=sys.stderr)


def main() -> None:
    ap = argparse.ArgumentParser(description="Deterministic offline speech-to-OCR smart zoom engine")
    ap.add_argument("--project", required=True, help="Project directory containing words.json and ocr.json")
    ap.add_argument("--video", default=None, help="Optional video path override")
    ap.add_argument("--max-proposals", type=int, default=12)
    ap.add_argument("--min-score", type=float, default=0.42)
    ap.add_argument("--min-gap", type=float, default=2.5)
    args = ap.parse_args()

    try:
        res = run_project(
            Path(args.project),
            video_path=Path(args.video) if args.video else None,
            max_proposals=args.max_proposals,
            min_score=args.min_score,
            min_gap=args.min_gap,
        )
    except Exception as exc:
        if os.environ.get("CLS_DEBUG_TRACEBACK", "").strip().lower() in ("1", "true", "yes", "on"):
            raise
        _emit_cli_error(exc)
        sys.exit(2)
    print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()

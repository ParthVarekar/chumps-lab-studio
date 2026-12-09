"""Code-token pronunciation for TTS and post-ASR vocabulary restoration.

Before TTS (Kokoro): expands code tokens like ``C++``, ``std::cout``, ``g++``,
``endl``, and ``#include`` into speakable phrases while keeping original
spellings in ``timing.json``.

After ASR (Parakeet): restores exact technical spellings from a timed or
plain script (``voice/script.json`` or ``script.md``) when present, or falls
back to reverse pronunciation rules + nearby ``ocr.json`` symbols, preserving
word timestamps.
"""

from __future__ import annotations

import json
import os
import re
from difflib import SequenceMatcher
from pathlib import Path

from cls_sidecar.paths import STUDIO_ROOT

# Ordered longest/most-specific first when expanded; users can override/extend
# via pronunciations.json or explicit dict arguments.
DEFAULT_PRONUNCIATIONS: dict[str, str] = {
    "std::cout": "standard see out",
    "std::cin": "standard see in",
    "std::cerr": "standard see error",
    "std::endl": "standard end line",
    "std::string": "standard string",
    "std::vector": "standard vector",
    "std::move": "standard move",
    "std::": "standard colon colon",
    "#include": "hash include",
    "#define": "hash define",
    "#pragma": "hash pragma",
    "clang++": "clang plus plus",
    "g++": "G plus plus",
    "C++": "C plus plus",
    "nullptr": "null pointer",
    "printf": "print f",
    "scanf": "scan f",
    "sizeof": "size of",
    "stdout": "standard out",
    "stderr": "standard error",
    "stdin": "standard in",
    "cout": "see out",
    "endl": "end line",
    "argc": "arg c",
    "argv": "arg v",
}

# Unambiguous spoken phrases safe to restore even without script or OCR evidence.
_UNAMBIGUOUS_PHRASES: set[tuple[str, ...]] = {
    ("c", "plus", "plus"),
    ("see", "plus", "plus"),
    ("g", "plus", "plus"),
    ("gee", "plus", "plus"),
    ("clang", "plus", "plus"),
    ("hash", "include"),
    ("hash", "define"),
    ("hash", "pragma"),
    ("standard", "see", "out"),
    ("standard", "c", "out"),
    ("standard", "see", "in"),
    ("standard", "c", "in"),
    ("standard", "see", "error"),
    ("standard", "c", "error"),
    ("standard", "colon", "colon"),
}

# Known ASR surface garblings paired with candidate canonical tokens (phrases outside
# _UNAMBIGUOUS_PHRASES require nearby OCR evidence of the code token when no script exists).
_MISHEAR_MAP: list[tuple[tuple[str, ...], str]] = [
    (("standard", "see", "out"), "std::cout"),
    (("standard", "c", "out"), "std::cout"),
    (("standard", "cout"), "std::cout"),
    (("std", "cout"), "std::cout"),
    (("std", "count"), "std::cout"),
    (("standard", "see", "in"), "std::cin"),
    (("standard", "c", "in"), "std::cin"),
    (("standard", "see", "error"), "std::cerr"),
    (("standard", "c", "error"), "std::cerr"),
    (("standard", "end", "line"), "std::endl"),
    (("standard", "colon", "colon"), "std::"),
    (("std", "colon", "colon"), "std::"),
    (("c", "plus", "plus"), "C++"),
    (("see", "plus", "plus"), "C++"),
    (("g", "plus", "plus"), "g++"),
    (("gee", "plus", "plus"), "g++"),
    (("clang", "plus", "plus"), "clang++"),
    (("hash", "include"), "#include"),
    (("hash", "define"), "#define"),
    (("hash", "pragma"), "#pragma"),
    (("null", "pointer"), "nullptr"),
    (("end", "line"), "endl"),
    (("see", "out"), "cout"),
    (("print", "f"), "printf"),
    (("scan", "f"), "scanf"),
    (("size", "of"), "sizeof"),
]

_STOPWORDS = {
    "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for", "of",
    "with", "from", "by", "is", "are", "was", "were", "be", "been", "this",
    "that", "these", "those", "it", "its", "we", "you", "they", "i", "as",
    "before", "after", "into", "just", "all", "no", "not", "yes", "now", "then",
}


def load_pronunciations(
    extra: dict[str, str] | str | Path | None = None,
    search_dirs: list[Path] | None = None,
) -> dict[str, str]:
    """Load default pronunciation map merged with optional user overrides."""
    merged = dict(DEFAULT_PRONUNCIATIONS)
    candidates: list[Path] = [STUDIO_ROOT / "pronunciations.json"]
    env_path = os.environ.get("CLS_PRONUNCIATIONS", "").strip()
    if env_path:
        candidates.append(Path(env_path))
    for d in search_dirs or []:
        candidates.append(Path(d) / "pronunciations.json")
        candidates.append(Path(d) / "voice" / "pronunciations.json")
    for path in candidates:
        if path.is_file():
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    merged.update({str(k): str(v) for k, v in data.items() if str(k).strip()})
            except Exception:
                pass
    if isinstance(extra, (str, Path)):
        p = Path(extra)
        if p.is_file():
            data = json.loads(p.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                merged.update({str(k): str(v) for k, v in data.items() if str(k).strip()})
    elif isinstance(extra, dict):
        merged.update({str(k): str(v) for k, v in extra.items() if str(k).strip()})
    return merged


def _build_tts_pattern(keys: list[str]) -> re.Pattern[str]:
    ordered = sorted((k for k in keys if k), key=lambda s: (-len(s), s))
    alts: list[str] = []
    for k in ordered:
        pre = r"(?<![A-Za-z0-9_])" if re.match(r"^[A-Za-z0-9_]", k) else ""
        if re.search(r"[A-Za-z0-9_]$", k):
            post = r"(?![A-Za-z0-9_])"
        elif k.endswith("+"):
            post = r"(?!\+)"
        elif k.endswith(":"):
            post = r"(?!:)"
        else:
            post = ""
        alts.append(pre + re.escape(k) + post)
    return re.compile("|".join(alts) if alts else r"(?!x)x", re.IGNORECASE)


def prepare_for_tts(text: str, pronunciations: dict[str, str] | None = None) -> str:
    """Replace code tokens in *text* with speakable phrases for Kokoro TTS."""
    if not text:
        return text
    pron = pronunciations or DEFAULT_PRONUNCIATIONS
    lookup = {k.lower(): v for k, v in pron.items() if k}
    if not lookup:
        return text
    pattern = _build_tts_pattern(list(pron.keys()))

    def _sub(m: re.Match[str]) -> str:
        spoken = lookup.get(m.group(0).lower(), m.group(0))
        after = text[m.end() : m.end() + 1]
        if after and re.match(r"[A-Za-z0-9_]", after):
            return spoken + " "
        return spoken

    out = pattern.sub(_sub, text)
    if "::" not in pron:
        out = re.sub(r"(?<=\w)::(?=\w)", " colon colon ", out)
    return re.sub(r"\s+", " ", out).strip()


def _clean_asr_token(text: str) -> str:
    return re.sub(r"<unk>", "", text, flags=re.IGNORECASE).strip()


def _norm_piece(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", s.lower())


def _split_subtokens(s: str) -> list[str]:
    parts = re.findall(r"[A-Za-z]+|\d+", s.lower())
    return parts if parts else ([_norm_piece(s)] if _norm_piece(s) else [])


def _extract_script_text(script: list[dict] | str) -> str:
    if isinstance(script, str):
        return script
    return " ".join(str(item.get("text", "")).strip() for item in script if item.get("text"))


def _expand_script_tokens(
    script_text: str, pronunciations: dict[str, str]
) -> tuple[list[str], list[str], list[int]]:
    """Return (canonical_words, expanded_spoken_tokens, exp_to_canonical_idx)."""
    # Keep attached trailing punctuation (.,!?:;), while separating e.g. std::cout's ::
    raw_words = [w for w in script_text.split() if w.strip()]
    canon: list[str] = []
    exp: list[str] = []
    exp_map: list[int] = []
    for raw in raw_words:
        spoken_phrase = prepare_for_tts(raw, pronunciations)
        pieces = _split_subtokens(spoken_phrase)
        if not pieces:
            continue
        cidx = len(canon)
        canon.append(raw)
        for p in pieces:
            exp.append(p)
            exp_map.append(cidx)
    return canon, exp, exp_map


def _similar(a: str, b: str) -> float:
    if a == b:
        return 1.0
    if not a or not b:
        return 0.0
    return SequenceMatcher(None, a, b).ratio()


def _align_to_script(
    words: list[dict],
    script: list[dict] | str,
    pronunciations: dict[str, str],
) -> list[dict]:
    """Align ASR words to canonical script words, restoring spelling and preserving timings."""
    script_text = _extract_script_text(script)
    canon, exp, exp_map = _expand_script_tokens(script_text, pronunciations)
    if not canon or not words:
        return [dict(w) for w in words]

    cleaned_asr: list[dict] = []
    asr_pieces: list[str] = []
    asr_to_word: list[int] = []
    for w in words:
        txt = _clean_asr_token(str(w.get("text", "")))
        if not txt:
            continue
        widx = len(cleaned_asr)
        cleaned_asr.append({"text": txt, "start": float(w["start"]), "end": float(w["end"])})
        sub = _split_subtokens(txt) or [_norm_piece(txt) or txt.lower()]
        for p in sub:
            asr_pieces.append(p)
            asr_to_word.append(widx)

    if not cleaned_asr or not asr_pieces:
        return [dict(w) for w in words]

    sm = SequenceMatcher(None, asr_pieces, exp, autojunk=False)
    canon_spans: dict[int, tuple[float, float]] = {}

    def _record_span(cidx: int, t0: float, t1: float) -> None:
        t1 = max(t0, t1)
        prev = canon_spans.get(cidx)
        if prev is None:
            canon_spans[cidx] = (t0, t1)
        else:
            canon_spans[cidx] = (min(prev[0], t0), max(prev[1], t1))

    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                widx = asr_to_word[i1 + k]
                cidx = exp_map[j1 + k]
                _record_span(cidx, cleaned_asr[widx]["start"], cleaned_asr[widx]["end"])
        elif tag == "replace":
            a_w_indices = asr_to_word[i1:i2]
            c_indices = []
            for cj in range(j1, j2):
                c = exp_map[cj]
                if not c_indices or c_indices[-1] != c:
                    c_indices.append(c)
            if not a_w_indices or not c_indices:
                continue
            t_start = cleaned_asr[a_w_indices[0]]["start"]
            t_end = max(t_start, cleaned_asr[a_w_indices[-1]]["end"])
            # Case 1: multiple ASR pieces collapse into 1 canonical word (e.g. "C plus plus" / "STD, count" -> "std::cout")
            if len(c_indices) == 1:
                _record_span(c_indices[0], t_start, t_end)
                continue
            # Case 2: greedy sub-alignment or proportional character split over the replace window
            total_ch = sum(max(1, len(re.sub(r"[^A-Za-z0-9]", "", canon[c]))) for c in c_indices)
            span = max(0.02 * len(c_indices), t_end - t_start)
            cur = t_start
            for idx_pos, c in enumerate(c_indices):
                frac = max(1, len(re.sub(r"[^A-Za-z0-9]", "", canon[c]))) / max(1, total_ch)
                nxt = t_end if idx_pos == len(c_indices) - 1 else min(t_end, cur + span * frac)
                _record_span(c, cur, nxt)
                cur = nxt

    if not canon_spans:
        return [dict(w) for w in words]

    # Fill any tiny unaligned canonical word strictly between anchored neighbors
    out: list[dict] = []
    last_end = 0.0
    for cidx, word_text in enumerate(canon):
        if cidx in canon_spans:
            s, e = canon_spans[cidx]
            s = max(last_end, s)
            e = max(s, e)
            out.append({"text": word_text, "start": round(s, 3), "end": round(e, 3)})
            last_end = e
        else:
            # Interpolate only if both previous and next canonical words near it are anchored (tight gap)
            nxt_idx = next((k for k in range(cidx + 1, len(canon)) if k in canon_spans), None)
            if out and nxt_idx is not None and nxt_idx - cidx <= 3:
                nxt_start = canon_spans[nxt_idx][0]
                gap = max(0.0, nxt_start - last_end)
                step = gap / (nxt_idx - cidx + 1)
                s = last_end
                e = s + step
                out.append({"text": word_text, "start": round(s, 3), "end": round(max(s, e), 3)})
                last_end = max(s, e)
    return out


_CODE_OCR_RE = re.compile(
    r"(?:std::[A-Za-z_][A-Za-z0-9_]*|#[A-Za-z_]+|[A-Za-z_][A-Za-z0-9_]*\+\+|[A-Za-z_][A-Za-z0-9_]*::[A-Za-z0-9_]*|\b(?:cout|cin|cerr|endl|sizeof|nullptr|printf|scanf|stdout|stderr|stdin|argc|argv)\b)"
)


def _extract_ocr_tokens(ocr: list[dict] | None) -> list[tuple[str, float, float]]:
    """Extract candidate code tokens and their (from, to) timestamps from OCR elements."""
    if not ocr:
        return []
    found: list[tuple[str, float, float]] = []
    for el in ocr:
        txt = str(el.get("text", ""))
        f = float(el.get("from", 0.0))
        t = float(el.get("to", f))
        for m in _CODE_OCR_RE.finditer(txt):
            found.append((m.group(0), f, t))
        # Also detect standalone g++ / C++ when punctuation touches it
        if re.search(r"\bC\+\+", txt, re.IGNORECASE):
            found.append(("C++", f, t))
        if re.search(r"\bg\+\+", txt, re.IGNORECASE):
            found.append(("g++", f, t))
        if "std::" in txt:
            found.append(("std::", f, t))
    return found


def _trailing_punct(text: str) -> str:
    m = re.search(r"([.,!?;:]+)$", text)
    return m.group(1) if m else ""


def _with_punct(token: str, punct: str) -> str:
    if not punct:
        return token
    if token.endswith(":") and punct in (",", ":"):
        return token
    if token.endswith(("+", ":")) and punct in (".", ",", "!", "?"):
        return token + punct
    if token[-1].isalnum() and punct in (".", ",", "!", "?", ";"):
        return token + punct
    return token


def _ocr_has(ocr_tokens: list[tuple[str, float, float]], needle: str, t: float, win: float = 10.0) -> bool:
    nl = needle.lower()
    short = nl.split("::", 1)[-1] if "::" in nl else nl
    for tok, f, to in ocr_tokens:
        if not (f - win <= t <= to + win):
            continue
        tl = tok.lower()
        if tl == nl:
            return True
        if "::" in tl and tl.split("::", 1)[-1] == nl:
            return True
        if short and short == nl and tl == f"std::{short}":
            return True
    return False


def _restore_dict_ocr(
    words: list[dict],
    ocr: list[dict] | None,
    pronunciations: dict[str, str],
) -> list[dict]:
    """Restore code tokens using pronunciation reverse-map + OCR fallback, preserving timings."""
    if not words:
        return []
    cleaned = []
    for w in words:
        txt = _clean_asr_token(str(w.get("text", "")))
        if txt:
            cleaned.append({"text": txt, "start": float(w["start"]), "end": float(w["end"])})
    ocr_tokens = _extract_ocr_tokens(ocr)

    # Build normalized phrase rules (custom pronunciations + mishear fallbacks), longest first
    phrase_rules: list[tuple[tuple[str, ...], str]] = []
    seen_phrases: set[tuple[str, ...]] = set()
    for canon, spoken in pronunciations.items():
        sp = tuple(_split_subtokens(spoken))
        if len(sp) >= 2 and sp not in seen_phrases:
            phrase_rules.append((sp, canon))
            seen_phrases.add(sp)
    for sp, canon in _MISHEAR_MAP:
        if sp not in seen_phrases:
            phrase_rules.append((sp, canon))
            seen_phrases.add(sp)
    phrase_rules.sort(key=lambda item: (-len(item[0]), -len(item[1])))

    norm_words = [_norm_piece(w["text"]) for w in cleaned]
    out: list[dict] = []
    i = 0
    n = len(cleaned)
    while i < n:
        matched = False
        # 1) Multi-word spoken phrase match: unambiguous phrases always fire; ambiguous ones require nearby OCR (~10 s)
        for sp_tuple, canon in phrase_rules:
            k = len(sp_tuple)
            if i + k <= n and tuple(norm_words[i : i + k]) == sp_tuple:
                mid_t = 0.5 * (cleaned[i]["start"] + cleaned[i + k - 1]["end"])
                if sp_tuple not in _UNAMBIGUOUS_PHRASES and not _ocr_has(ocr_tokens, canon, mid_t, win=10.0):
                    continue
                punct = _trailing_punct(cleaned[i + k - 1]["text"])
                out.append({
                    "text": _with_punct(canon, punct),
                    "start": round(cleaned[i]["start"], 3),
                    "end": round(max(cleaned[i]["start"], cleaned[i + k - 1]["end"]), 3),
                })
                i += k
                matched = True
                break
        if matched:
            continue

        cur_txt = cleaned[i]["text"]
        cur_norm = norm_words[i]
        cur_t = cleaned[i]["start"]
        punct = _trailing_punct(cur_txt)

        # 2) Single-token OCR-corroborated repairs (Parakeet drops ++ / :: or mishears endl/cout)
        if cur_norm == "c" and _ocr_has(ocr_tokens, "C++", cur_t):
            out.append({"text": _with_punct("C++", punct), "start": round(cur_t, 3), "end": round(cleaned[i]["end"], 3)})
            i += 1
            continue
        if cur_norm == "g" and _ocr_has(ocr_tokens, "g++", cur_t):
            out.append({"text": _with_punct("g++", punct), "start": round(cur_t, 3), "end": round(cleaned[i]["end"], 3)})
            i += 1
            continue
        if cur_norm == "std" and (
            _ocr_has(ocr_tokens, "std::", cur_t)
            or any(tok.lower().startswith("std::") and (f - 10.0 <= cur_t <= to + 10.0) for tok, f, to in ocr_tokens)
        ):
            out.append({"text": "std::", "start": round(cur_t, 3), "end": round(cleaned[i]["end"], 3)})
            i += 1
            continue
        if cur_norm in ("endle", "endel", "endl") and (
            _ocr_has(ocr_tokens, "std::endl", cur_t) or _ocr_has(ocr_tokens, "endl", cur_t)
        ):
            out.append({"text": _with_punct("endl", punct), "start": round(cur_t, 3), "end": round(cleaned[i]["end"], 3)})
            i += 1
            continue
        if cur_norm in ("count",) and i > 0 and _norm_piece(out[-1]["text"]) == "std":
            # "STD," followed by "count." after preceding step -> merge or repair
            if out[-1]["text"] == "std::":
                out[-1] = {
                    "text": _with_punct("std::cout", punct),
                    "start": out[-1]["start"],
                    "end": round(cleaned[i]["end"], 3),
                }
                i += 1
                continue
        if cur_norm not in _STOPWORDS and len(cur_norm) >= 4 and ocr_tokens:
            # Phonetic/edit fallback for bespoke OCR code symbols near this timestamp
            best_tok = None
            best_score = 0.0
            for tok, f, to in ocr_tokens:
                if f - 8.0 <= cur_t <= to + 8.0:
                    tok_norm = _norm_piece(tok)
                    if tok_norm and abs(len(tok_norm) - len(cur_norm)) <= 2:
                        sc = _similar(cur_norm, tok_norm)
                        if sc >= 0.84 and sc > best_score and tok.lower() != cur_txt.lower():
                            best_score = sc
                            best_tok = tok
            if best_tok:
                out.append({"text": _with_punct(best_tok, punct), "start": round(cur_t, 3), "end": round(cleaned[i]["end"], 3)})
                i += 1
                continue

        out.append({"text": cur_txt, "start": round(cur_t, 3), "end": round(max(cur_t, cleaned[i]["end"]), 3)})
        i += 1
    return out


def restore_words(
    words: list[dict],
    script: list[dict] | str | None = None,
    ocr: list[dict] | None = None,
    pronunciations: dict[str, str] | None = None,
) -> list[dict]:
    """Restore exact code spellings on ASR words while keeping word timings."""
    pron = pronunciations or load_pronunciations()
    if script:
        return _align_to_script(words, script, pron)
    return _restore_dict_ocr(words, ocr, pron)


def load_project_context(project_dir: Path) -> tuple[list[dict] | str | None, list[dict] | None, dict[str, str]]:
    """Discover script (``voice/script.json`` or ``script.md``), ``ocr.json``, and pronunciation overrides."""
    script: list[dict] | str | None = None
    for rel in (Path("voice") / "script.json", Path("script.json"), Path("script.md")):
        p = project_dir / rel
        if p.is_file():
            try:
                if p.suffix == ".json":
                    data = json.loads(p.read_text(encoding="utf-8"))
                    if isinstance(data, list) and data:
                        script = data
                        break
                else:
                    txt = p.read_text(encoding="utf-8").strip()
                    if txt:
                        script = txt
                        break
            except Exception:
                pass
    ocr_els: list[dict] | None = None
    ocr_path = project_dir / "ocr.json"
    if ocr_path.is_file():
        try:
            data = json.loads(ocr_path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("elements"), list):
                ocr_els = data["elements"]
            elif isinstance(data, list):
                ocr_els = data
        except Exception:
            pass
    pron = load_pronunciations(search_dirs=[project_dir])
    return script, ocr_els, pron


def restore_asr_result(
    result: dict,
    *,
    script: list[dict] | str | None = None,
    ocr: list[dict] | None = None,
    project_dir: Path | None = None,
    pronunciations: dict[str, str] | None = None,
) -> dict:
    """Return a copy of an ASR result dict with restored ``words`` and ``text``."""
    proj_script, proj_ocr, proj_pron = (None, None, None)
    if project_dir is not None and project_dir.is_dir():
        proj_script, proj_ocr, proj_pron = load_project_context(project_dir)
    eff_script = script if script is not None else proj_script
    eff_ocr = ocr if ocr is not None else proj_ocr
    eff_pron = pronunciations or proj_pron or load_pronunciations()
    restored = restore_words(list(result.get("words") or []), script=eff_script, ocr=eff_ocr, pronunciations=eff_pron)
    return {
        **result,
        "text": " ".join(str(w["text"]) for w in restored),
        "words": restored,
    }

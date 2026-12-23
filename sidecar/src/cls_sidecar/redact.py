"""Local offline secret & PII detection and tracking engine (T-0027).

Scans video OCR text (reusing ocr.json when available, adding dense sampling around scene cuts
when scanning video directly), runs deterministic provider regex, PII (email, IP, Luhn card),
Shannon-entropy, and user blocklist detectors, tracks hits across consecutive frames, and emits
masked redaction proposals without ever printing or persisting raw secret values.

Run:
    uv run python -m cls_sidecar.redact --video clip.mp4 [--ocr ocr.json] [--out hits.json]
"""

from __future__ import annotations

import argparse
import difflib
import hashlib
import json
import math
import os
import re
import sys
import time
from collections import Counter
from dataclasses import asdict, dataclass
from pathlib import Path

import cv2
import numpy as np

import cls_sidecar  # noqa: F401
from cls_sidecar import ocr as ocr_mod

DISCLAIMER = "Assistive review aid only — always visually verify sensitive frames before publishing."

_PLACEHOLDER_PREFIXES = (
    "your_",
    "your-",
    "<your",
    "example",
    "placeholder",
    "changeme",
    "replace_",
    "insert_",
    "dummy",
    "fake_",
    "sample_",
    "xxx",
    "***",
    "...",
)

_ENV_KEY_STEMS = (
    "API_KEY",
    "SECRET",
    "TOKEN",
    "PASSWORD",
    "PASSWD",
    "PWD",
    "PRIVATE_KEY",
    "ACCESS_KEY",
    "SIGNING_KEY",
    "CLIENT_SECRET",
    "WEBHOOK",
    "BEARER",
    "AUTH_KEY",
    "DATABASE_URL",
    "DB_URL",
    "DB_PASS",
    "JWT",
    "STRIPE_",
    "OPENAI_",
    "ANTHROPIC_",
    "GITHUB_",
    "AWS_",
    "SENDGRID_",
    "TWILIO_",
    "SUPABASE_",
    "FIREBASE_",
    "RESEND_",
)

_CONTEXT_KEYWORDS_RE = re.compile(
    r"\b(?:api[_-]?key|secret|token|password|passwd|pwd|bearer|authorization|credential|private[_-]?key|access[_-]?key|client[_-]?secret)\b",
    re.IGNORECASE,
)

# Priority order when two detectors overlap on the exact same text range.
_DETECTOR_PRIORITY = {
    "anthropic_key": 100,
    "openai_key": 99,
    "stripe_key": 98,
    "github_token": 97,
    "aws_access_key": 96,
    "aws_secret_key": 95,
    "google_api_key": 94,
    "slack_token": 93,
    "jwt": 92,
    "db_uri": 91,
    "blocklist": 90,
    "env_secret": 80,
    "credit_card": 75,
    "email": 65,
    "ipv6": 60,
    "ipv4": 58,
    "high_entropy": 45,
}

# Patterns for specific provider secrets and PII.
_RE_ANTHROPIC = re.compile(r"\bsk-ant-(?:api\d{2}-|admin\d{2}-)?[A-Za-z0-9_-]{16,}\b")
_RE_OPENAI = re.compile(r"\bsk-(?:proj-|svcacct-|live-|test-)?[A-Za-z0-9_-]{20,}\b")
_RE_AWS_ACCESS = re.compile(r"\b(?:AKIA|ASIA|AGPA|AIDA|AROA|AIPA|ANPA|ANVA)[0-9A-Z]{16}\b")
_RE_AWS_SECRET = re.compile(
    r"(?i)\b(?:aws_secret_access_key|aws_secret_key|secret_access_key)\s*[:=]\s*['\"]?([A-Za-z0-9/+=]{32,48})['\"]?"
)
_RE_STRIPE = re.compile(r"\b(?:(?:sk|pk|rk)[_-](?:[l1I]ive|test)[_-][0-9A-Za-z]{16,}|whsec[_-][0-9A-Za-z]{20,})\b")
_RE_GITHUB = re.compile(r"\b(?:(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{22,})\b")
_RE_GOOGLE = re.compile(r"\b(?:AIza[0-9A-Za-z_-]{28,40}|GOCSPX-[0-9A-Za-z_-]{20,})\b")
_RE_SLACK = re.compile(
    r"\b(?:xox[baprs]-[0-9A-Za-z-]{10,}|https://hooks\.slack\.com/services/T[A-Z0-9]+/B[A-Z0-9]+/[A-Za-z0-9]+)\b"
)
_RE_JWT = re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b")
_RE_DB_URI = re.compile(
    r"\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqp|amqps|mssql)://[^\s:@]+:[^\s]+@[^\s'\"`]+"
)
_RE_BEARER = re.compile(r"(?i)\bAuthorization\s*:\s*Bearer\s+([A-Za-z0-9._~+/=-]{16,})")
_RE_ENV = re.compile(r"(?:^|[\s;(])(?:export\s+)?([A-Z][A-Z0-9_]{2,40})\s*=\s*['\"]?([^\s'\"`#;]{5,})['\"]?")

_RE_EMAIL = re.compile(r"(?<![/@\w])([A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{2,63}\.[A-Za-z]{2,12})\b")
_RE_IPV4 = re.compile(r"(?<![.\d])((?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d))(?![.\d])")
_RE_IPV6 = re.compile(r"(?<![:\w])((?:[0-9A-Fa-f]{0,4}:){2,7}[0-9A-Fa-f]{0,4})(?![:\w])")
# Credit card candidates require consistent grouping (either all '-', all ' ', or contiguous digits).
_RE_CARD = re.compile(
    r"(?<![\d.\-a-fA-Fx])((?:\d{4}-\d{4}-\d{4}-\d{1,7})|(?:\d{4} \d{4} \d{4} \d{1,7})|(?:\d{13,19}))(?![\d.\-a-fA-F])"
)
_RE_TOKEN = re.compile(r"[A-Za-z0-9_/+=-]{16,}")

_IPV4_IGNORED = {"0.0.0.0", "127.0.0.1", "255.255.255.0", "255.255.255.255"}
_VERSION_BEFORE_RE = re.compile(r"(?i)(?:v|ver|version|obs|node|python|chrome|remotion|ffmpeg|gcc|clang)\s*[-:/]?\s*$")


@dataclass
class RawDetection:
    detector: str
    label: str
    group: str  # "likely_secret" | "possible_pii"
    confidence: float
    char_start: int
    char_end: int
    raw_value: str
    preview: str
    lookalike: str
    value_start: int = -1  # the secret itself, without the key name in front of it
    value_end: int = -1


def shannon_entropy(text: str) -> float:
    """Compute Shannon entropy in bits per character."""
    if not text:
        return 0.0
    counts = Counter(text)
    n = len(text)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())


def luhn_valid(digits: str) -> bool:
    """Verify Luhn mod-10 checksum on a string of digits."""
    if not digits.isdigit() or not (13 <= len(digits) <= 19):
        return False
    if digits[0] == "0" or len(set(digits)) <= 1:
        return False
    if digits in "01234567890123456789" or digits in "98765432109876543210":
        return False
    total = 0
    rev = digits[::-1]
    for idx, ch in enumerate(rev):
        d = int(ch)
        if idx % 2 == 1:
            d *= 2
            if d > 9:
                d -= 9
        total += d
    return total % 10 == 0


# Hashes and encoded files that coding videos show all the time and that are public by design. Only the generic
# high-entropy detector consults these; provider-specific detectors (OpenAI, AWS, GitHub...) run first and keep
# their spans, so a real key next to one of these is still caught.
_SRI_TOKEN_RE = re.compile(r"^(?:sha1|sha256|sha384|sha512)-[A-Za-z0-9+/]+={0,2}$")  # npm/yarn/pnpm lockfiles, <script integrity>
_DATA_URI_BEFORE_RE = re.compile(r"data:[\w.+-]+/[\w.+-]+(?:;[\w.+-]+=[\w.+-]+)*;base64,$", re.IGNORECASE)  # images, source maps
_GO_SUM_BEFORE_RE = re.compile(r"(?:^|\s)h1:$")  # go.sum module hashes


def _benign_high_entropy(text: str, start: int, tok: str) -> bool:
    """True for a lockfile/SRI integrity hash, a data: URI payload, or a go.sum hash: public, not a secret."""
    if _SRI_TOKEN_RE.match(tok):
        return True
    before = text[max(0, start - 120):start]
    return bool(_DATA_URI_BEFORE_RE.search(before) or _GO_SUM_BEFORE_RE.search(before))


def _is_placeholder(val: str) -> bool:
    low = val.strip().lower()
    if low in {"true", "false", "null", "none", "undefined", "localhost", "0", "1", "example"}:
        return True
    if low.startswith("$") or (low.startswith("{") and low.endswith("}")):
        return True
    if low.endswith((".example.com", ".example.org", ".example.net")):
        return True
    # Only reject placeholder-like patterns when they aren't full provider key formats
    return any(low.startswith(p) for p in _PLACEHOLDER_PREFIXES) or "your_api_key" in low or "api_key_here" in low


def _is_camel_identifier(tok: str) -> bool:
    """True for ordinary camelCase / PascalCase / snake_case identifiers with no digits."""
    if not any(ch.isdigit() for ch in tok):
        if "_" in tok and tok.replace("_", "").isalpha():
            return True
        if tok.isalpha():
            return True
    return False


def mask_preview(raw: str, detector: str) -> str:
    """Return a redacted display string suitable for logs and inspector UI (never returns raw secret)."""
    s = raw.strip()
    if detector == "env_secret" and "=" in s:
        k, _v = s.split("=", 1)
        return f"{k.strip()}=••••••••"
    if detector == "email" and "@" in s:
        local, dom = s.split("@", 1)
        head = local[:2] if len(local) >= 2 else "*"
        return f"{head}••••@{dom}"
    if detector == "db_uri" and "://" in s and "@" in s:
        scheme, rest = s.split("://", 1)
        _creds, host = rest.rsplit("@", 1)
        return f"{scheme}://••••:••••@{host}"
    if detector == "credit_card":
        digits = "".join(c for c in s if c.isdigit())
        return f"•••• •••• •••• {digits[-4:]}" if len(digits) >= 4 else "••••••••"
    if detector == "ipv4":
        parts = s.split(".")
        return f"{parts[0]}.{parts[1]}.••.••" if len(parts) == 4 else "•••.•••.••.••"
    if detector == "ipv6":
        return s.split(":")[0] + ":••••::••••"
    if len(s) <= 8:
        return "••••••••"
    for prefix in ("sk-ant-api03-", "sk-ant-", "sk-proj-", "sk_live_", "sk_test_", "github_pat_", "AIza", "AKIA", "ghp_", "xoxb-"):
        if s.startswith(prefix) and len(s) > len(prefix) + 4:
            return f"{prefix}••••{s[-3:]}"
    keep_head = min(4, max(2, len(s) // 6))
    return f"{s[:keep_head]}••••••{s[-3:]}"


def make_lookalike(raw: str, detector: str) -> str:
    """Produce a clearly fake placeholder token of comparable visual shape."""
    s = raw.strip()
    if detector == "aws_access_key":
        return "AK" + "IAEXAMPLE000000001"
    if detector == "aws_secret_key":
        return "exampleSecretKey0000000000000000"
    if detector == "anthropic_key":
        return "sk-ant-" + "demo-" + ("0" * 18)
    if detector == "openai_key":
        return "sk-proj-" + "demo" + ("0" * 18)
    if detector == "stripe_key":
        return "sk_test_" + "demo" + ("0" * 16)
    if detector == "github_token":
        return "ghp_" + "demo" + ("0" * 20)
    if detector == "google_api_key":
        return "AIza" + "Demo" + ("0" * 24)
    if detector == "slack_token":
        return "xoxb-" + "0000000000-demo"
    if detector == "jwt":
        return "eyJhbGciOiJub25lIn0.eyJkZW1vIjp0cnVlfQ.demo"
    if detector == "db_uri" and "://" in s and "@" in s:
        scheme = s.split("://", 1)[0]
        return f"{scheme}://demo_user:demo_pass@db.example.com/app"
    if detector == "env_secret" and "=" in s:
        key = s.split("=", 1)[0].strip()
        return f"{key}=demo_placeholder"
    if detector == "email":
        return "user@example.com"
    if detector == "ipv4":
        return "203.0.113.42"
    if detector == "ipv6":
        return "2001:db8::42"
    if detector == "credit_card":
        return "4000-0000-0000-0000" if "-" in s else ("4000 0000 0000 0000" if " " in s else "4000000000000000")
    if detector == "blocklist":
        return "[REDACTED]"
    target_len = max(10, min(28, len(s)))
    return ("demo_token_" + ("0" * target_len))[:target_len]


_NAMES = {3: "sam", 4: "alex", 5: "jamie", 6: "taylor", 7: "sam.lee", 8: "alex.kim", 9: "jamie.ray", 10: "taylor.fox", 11: "morgan.reed", 12: "jordan.blake", 13: "taylor.morgan", 14: "charlie.brooks", 15: "jamie.henderson", 16: "alexandra.turner"}
_PREFIX_RE = re.compile(r"^(?:[A-Za-z]{2,12}[_-]){1,3}")


def shape_fake(value: str, detector: str) -> str:
    """A made-up value with the same shape: same length, same kinds of characters, and none of the real ones in place.

    Only a harmless word prefix ("sk_live_") is kept, so the shot still reads as what it was. E-mail addresses use the
    reserved example.com domain and phone-book names, so a fake can never be somebody's real address.
    """
    s = value.strip()
    if detector == "email":
        room = max(3, len(s) - len("@example.com"))
        return f"{_NAMES[min(16, room)]}@example.com"
    if detector == "ipv4":
        return "203.0.113.42"
    prefix = m.group(0) if (m := _PREFIX_RE.match(s)) and len(m.group(0)) <= len(s) * 0.6 else ""
    seed = hashlib.sha256(s.encode("utf-8")).digest()
    out = []
    for i, ch in enumerate(s[len(prefix):]):
        n = seed[i % len(seed)] + i * 7
        pool = "0123456789" if ch.isdigit() else "abcdefghjkmnpqrstuvwxyz" if ch.islower() else "ABCDEFGHJKLMNPQRSTUVWXYZ" if ch.isupper() else ""
        if not pool:
            out.append(ch)
            continue
        pick = pool[n % len(pool)]
        out.append(pick if pick != ch else pool[(n + 1) % len(pool)])
    return prefix + "".join(out)


def _hex(c: np.ndarray) -> str:
    b, g, rr = (int(round(float(v))) for v in c[:3])
    return f"#{rr:02x}{g:02x}{b:02x}"


def _as_rendered(bgr: np.ndarray, height: int) -> np.ndarray:
    """OpenCV decodes every video with the SD colour matrix (BT.601); browsers and our renderer use BT.709 for HD."""
    if height < 720:
        return bgr
    b, g, rr = (float(v) for v in bgr[:3])
    y = 0.299 * rr + 0.587 * g + 0.114 * b
    cb, cr = (b - y) / 1.772, (rr - y) / 1.402
    return np.clip(np.array([y + 1.8556 * cb, y - 0.1873 * cb - 0.4681 * cr, y + 1.5748 * cr]), 0, 255)


def match_style(frame: np.ndarray, rect: dict, text: str, start: int, end: int, detector: str) -> dict | None:
    """Measure how a piece of on-screen text is drawn, so a fake can be drawn the same way in its place.

    `rect` is the OCR box of the whole line in percent. Returns the box of just the secret (percent), the colours around
    and in it, the type size (px at 1080p, for a monospaced face with a 0.6 em advance) and where its line starts.
    """
    fh, fw = frame.shape[:2]
    x0, y0 = int(rect["x"] / 100 * fw), int(rect["y"] / 100 * fh)
    x1, y1 = int((rect["x"] + rect["w"]) / 100 * fw), int((rect["y"] + rect["h"]) / 100 * fh)
    pad = max(2, int((y1 - y0) * 0.2))
    ax, ay = max(0, x0 - pad), max(0, y0 - pad)
    line = frame[ay : min(fh, y1 + pad), ax : min(fw, x1 + pad)].astype(np.int32)
    if line.shape[0] < 8 or line.shape[1] < 12 or not text:
        return None
    flat = line.reshape(-1, 3)
    coarse = (flat // 12) @ np.array([1, 64, 4096])
    values, counts = np.unique(coarse, return_counts=True)
    bg = np.median(flat[coarse == values[np.argmax(counts)]], axis=0)
    away = np.abs(line - bg).sum(axis=2)
    ink = away > max(60, 0.34 * float(np.percentile(away, 99.5)))
    cols, rows = np.where(ink.any(axis=0))[0], np.where(ink.sum(axis=1) >= 2)[0]
    if len(cols) < 6 or len(rows) < 4:
        return None
    advance = (cols[-1] - cols[0] + 1) / max(1.0, len(text) - 0.16)
    left = cols[0] - advance * 0.08
    vx0, vx1 = left + advance * start, left + advance * end
    part = ink[:, max(0, int(vx0)) : int(math.ceil(vx1))]
    prow = np.where(part.any(axis=1))[0]
    if len(prow) < 4:
        return None
    dist = away[:, max(0, int(vx0)) : int(math.ceil(vx1))]
    pix = line[:, max(0, int(vx0)) : int(math.ceil(vx1))][dist > 0.8 * float(np.percentile(dist, 99))]
    fg = np.median(pix, axis=0) if len(pix) else 255 - bg
    size = advance / 0.6
    cover = float(part[prow[0] : prow[-1] + 1].mean())
    margin = advance * 0.12
    top, bottom = prow[0] - size * 0.16, prow[-1] + size * 0.16
    box = {"x": (ax + vx0 - margin) / fw * 100, "y": (ay + top) / fh * 100, "w": (vx1 - vx0 + 2 * margin) / fw * 100, "h": (bottom - top) / fh * 100}
    k = 1080 / fh
    return {
        "box": {q: round(v, 3) for q, v in box.items()},
        "text": shape_fake(text[start:end], detector),
        "bg": _hex(_as_rendered(bg, fh)), "fg": _hex(_as_rendered(fg, fh)),
        "size": round(size * k, 2), "weight": 700 if cover > 0.235 else 500,
        "x": round(margin * k, 2), "y": round((prow[0] - top) * k - 0.075 * size * k, 2),
    }


def _overlaps_any(start: int, end: int, taken: list[tuple[int, int]]) -> bool:
    return any(max(start, a) < min(end, b) for a, b in taken)


def detect_in_text(text: str, blocklist: list[str] | None = None) -> list[RawDetection]:
    """Run all offline secret & PII detectors on a single string."""
    if not text or not text.strip():
        return []

    hits: list[RawDetection] = []
    taken: list[tuple[int, int]] = []

    def add_hit(detector: str, label: str, group: str, conf: float, s: int, e: int, val: str | None = None, value: tuple[int, int] | None = None):
        raw = val if val is not None else text[s:e]
        hits.append(
            RawDetection(
                detector=detector,
                label=label,
                group=group,
                confidence=round(conf, 2),
                char_start=s,
                char_end=e,
                raw_value=raw,
                preview=mask_preview(raw, detector),
                lookalike=make_lookalike(raw, detector),
                value_start=value[0] if value else s,
                value_end=value[1] if value else e,
            )
        )
        taken.append((s, e))

    # 1. Provider secrets & tokens (likely_secret)
    provider_specs = [
        ("anthropic_key", "Anthropic API key", 0.99, _RE_ANTHROPIC),
        ("openai_key", "OpenAI API key", 0.96, _RE_OPENAI),
        ("stripe_key", "Stripe API key", 0.98, _RE_STRIPE),
        ("github_token", "GitHub token", 0.98, _RE_GITHUB),
        ("aws_access_key", "AWS access key", 0.98, _RE_AWS_ACCESS),
        ("google_api_key", "Google / OAuth key", 0.95, _RE_GOOGLE),
        ("slack_token", "Slack token / webhook", 0.97, _RE_SLACK),
        ("jwt", "JSON Web Token", 0.93, _RE_JWT),
        ("db_uri", "Database URL with credentials", 0.97, _RE_DB_URI),
    ]
    for det, label, conf, rx in provider_specs:
        for m in rx.finditer(text):
            val = m.group(0)
            if _is_placeholder(val) or _overlaps_any(m.start(), m.end(), taken):
                continue
            add_hit(det, label, "likely_secret", conf, m.start(), m.end(), val)

    for m in _RE_AWS_SECRET.finditer(text):
        if not _overlaps_any(m.start(), m.end(), taken) and not _is_placeholder(m.group(1)):
            add_hit("aws_secret_key", "AWS secret key", "likely_secret", 0.95, m.start(), m.end(), m.group(0))

    for m in _RE_BEARER.finditer(text):
        if not _overlaps_any(m.start(1), m.end(1), taken) and not _is_placeholder(m.group(1)):
            add_hit("high_entropy", "Bearer auth token", "likely_secret", 0.92, m.start(1), m.end(1), m.group(1))

    # 2. User blocklist (likely_secret)
    for term in blocklist or []:
        clean = term.strip()
        if not clean:
            continue
        rx = re.compile(rf"\b{re.escape(clean)}\b" if len(clean) <= 3 else re.escape(clean), re.IGNORECASE)
        for m in rx.finditer(text):
            if not _overlaps_any(m.start(), m.end(), taken):
                add_hit("blocklist", f"Blocklist match", "likely_secret", 0.99, m.start(), m.end(), m.group(0))

    # 3. .env secret assignments (likely_secret)
    for m in _RE_ENV.finditer(text):
        key, val = m.group(1), m.group(2)
        if not any(stem in key for stem in _ENV_KEY_STEMS):
            continue
        if _is_placeholder(val):
            continue
        val_start, val_end = m.start(2), m.end(2)
        if _overlaps_any(val_start, val_end, taken):
            continue
        # Localize box to the key=value span cleanly.
        kv_start = m.start(1)
        add_hit("env_secret", f".env assignment ({key})", "likely_secret", 0.91, kv_start, val_end, f"{key}={val}", value=(val_start, val_end))

    # 4. PII detectors (possible_pii)
    for m in _RE_CARD.finditer(text):
        digits = "".join(c for c in m.group(1) if c.isdigit())
        if luhn_valid(digits) and not _overlaps_any(m.start(1), m.end(1), taken):
            add_hit("credit_card", "Payment card number", "possible_pii", 0.88, m.start(1), m.end(1), m.group(1))

    for m in _RE_EMAIL.finditer(text):
        val = m.group(1)
        if _overlaps_any(m.start(1), m.end(1), taken):
            continue
        # Guard obvious code syntax edge cases like foo@bar.cpp
        tld = val.rsplit(".", 1)[-1].lower()
        if tld in {"cpp", "hpp", "tsx", "jsx", "mts", "mjs", "cjs", "py", "ts", "js", "rs", "go", "css", "png", "jpg", "mp4"}:
            continue
        add_hit("email", "Email address", "possible_pii", 0.85, m.start(1), m.end(1), val)

    for m in _RE_IPV4.finditer(text):
        val = m.group(1)
        if val in _IPV4_IGNORED or _overlaps_any(m.start(1), m.end(1), taken):
            continue
        prefix = text[: m.start(1)]
        if _VERSION_BEFORE_RE.search(prefix):
            continue
        add_hit("ipv4", "IPv4 address", "possible_pii", 0.78, m.start(1), m.end(1), val)

    for m in _RE_IPV6.finditer(text):
        val = m.group(1)
        if _overlaps_any(m.start(1), m.end(1), taken):
            continue
        # Must look like IPv6: either '::' compression with >= 2 colons, or >= 6 colon groups.
        colons = val.count(":")
        has_hex_alpha = any(c in "abcdefABCDEF" for c in val)
        if ("::" in val and colons >= 2 and len(val) >= 6) or (colons >= 5 and has_hex_alpha):
            add_hit("ipv6", "IPv6 address", "possible_pii", 0.78, m.start(1), m.end(1), val)

    # 5. Shannon-entropy unknown high-entropy token detector (likely_secret)
    has_ctx = bool(_CONTEXT_KEYWORDS_RE.search(text))
    for m in _RE_TOKEN.finditer(text):
        tok = m.group(0)
        if _overlaps_any(m.start(), m.end(), taken):
            continue
        if _is_placeholder(tok) or _is_camel_identifier(tok):
            continue
        # Skip path segments or URL query words with repeated normal words
        if tok.startswith(("http", "www", "D_", "C_")):
            continue
        if _benign_high_entropy(text, m.start(), tok):
            continue
        classes = sum(
            [
                any(c.islower() for c in tok),
                any(c.isupper() for c in tok),
                any(c.isdigit() for c in tok),
                any(not c.isalnum() for c in tok),
            ]
        )
        n_digits = sum(c.isdigit() for c in tok)
        ent = shannon_entropy(tok)
        in_context_secret = has_ctx and len(tok) >= 16 and classes >= 3 and n_digits >= 2 and ent >= 3.6
        standalone_secret = len(tok) >= 24 and classes >= 3 and n_digits >= 3 and ent >= 4.1
        if in_context_secret or standalone_secret:
            add_hit("high_entropy", "High-entropy token", "likely_secret", 0.80 if in_context_secret else 0.74, m.start(), m.end(), tok)

    return hits


def sub_rect(elem_rect: dict, text: str, char_start: int, char_end: int) -> dict:
    """Compute a padded percentage rect localized to [char_start, char_end) within `elem_rect`."""
    n = max(1, len(text))
    frac_x0 = max(0.0, min(1.0, char_start / n))
    frac_x1 = max(frac_x0, min(1.0, char_end / n))
    # If match spans most of the OCR element, cover the full box safely.
    if frac_x1 - frac_x0 >= 0.65:
        x = elem_rect["x"] - 0.6
        w = elem_rect["w"] + 1.2
    else:
        x = elem_rect["x"] + elem_rect["w"] * frac_x0 - 0.7
        w = max(4.0, elem_rect["w"] * (frac_x1 - frac_x0) + 1.4)
    y = elem_rect["y"] - 0.5
    h = elem_rect["h"] + 1.0
    x = max(0.0, round(x, 2))
    y = max(0.0, round(y, 2))
    w = min(100.0 - x, round(max(1.5, w), 2))
    h = min(100.0 - y, round(max(1.5, h), 2))
    return {"x": x, "y": y, "w": w, "h": h}


def detect_scene_changes(video: Path, sample_step: float = 0.25, mad_threshold: float = 12.0, min_gap: float = 0.6) -> list[float]:
    """Find post-cut timestamps via lightweight grayscale MAD on 160x90 frames."""
    cap = cv2.VideoCapture(str(video))
    if not cap.isOpened():
        return []
    cuts: list[float] = []
    try:
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        n_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        duration = n_frames / fps if n_frames > 0 else 0.0
        if duration <= 0:
            return []
        prev = None
        last_cut = -min_gap
        t = 0.0
        while t < duration:
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * fps))
            ok, frame = cap.read()
            if not ok or frame is None:
                break
            small = cv2.resize(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), (160, 90))
            if prev is not None:
                mad = float(cv2.absdiff(small, prev).mean())
                if mad >= mad_threshold and (t - last_cut) >= min_gap:
                    # Sample slightly after cut so frame transitions settle cleanly.
                    sample_t = min(max(0.0, duration - 0.05), round(t + 0.12, 2))
                    cuts.append(sample_t)
                    last_cut = t
            prev = small
            t += sample_step
    finally:
        cap.release()
    return cuts


def scan_video_observations(
    video: Path,
    step: float = 1.5,
    min_score: float = 0.65,
    include_scene_changes: bool = True,
) -> dict:
    """Run RapidOCR over a regular time grid plus scene-change timestamps."""
    engine = ocr_mod.get_engine()
    cap = cv2.VideoCapture(str(video))
    if not cap.isOpened():
        cap.release()
        raise RuntimeError(f"cannot open video: {video}")
    try:
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        n_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        duration = n_frames / fps if n_frames > 0 else 0.0
        w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        if w <= 0 or h <= 0 or duration <= 0:
            raise RuntimeError(f"invalid video {video} ({w}x{h}, {duration}s)")

        times: list[float] = []
        cur = 0.0
        while cur < duration - 1e-3:
            times.append(round(cur, 2))
            cur += step
        if include_scene_changes:
            for ct in detect_scene_changes(video):
                if all(abs(ct - existing) > 0.2 for existing in times):
                    times.append(ct)
        times = sorted(set(t for t in times if 0.0 <= t < duration))

        observations: list[dict] = []
        for idx, t in enumerate(times):
            # For whoever waits (app/server/redact.ts); the result itself goes to stdout.
            print(f"frame: {idx}/{len(times)}", file=sys.stderr, flush=True)
            t_next = times[idx + 1] if idx + 1 < len(times) else duration
            cap.set(cv2.CAP_PROP_POS_FRAMES, min(max(0, int(t * fps)), max(0, n_frames - 1)))
            ok, frame = cap.read()
            if not ok or frame is None:
                continue
            r = engine(frame)
            if r.boxes is None or r.txts is None or r.scores is None:
                continue
            for box, txt, score in zip(r.boxes, r.txts, r.scores):
                clean = txt.strip()
                if score >= min_score and len(clean) >= 4:
                    observations.append(
                        {
                            "text": clean,
                            "rect": ocr_mod._rect_pct(box, w, h),
                            "from": round(t, 2),
                            "to": round(min(duration, max(t + 0.1, t_next)), 2),
                        }
                    )
    finally:
        cap.release()
    return {"video": str(video), "width": w, "height": h, "duration": round(duration, 2), "step": step, "samples": len(times), "elements": observations}


def _rect_iou(a: dict, b: dict) -> float:
    ax0, ay0, ax1, ay1 = a["x"], a["y"], a["x"] + a["w"], a["y"] + a["h"]
    bx0, by0, bx1, by1 = b["x"], b["y"], b["x"] + b["w"], b["y"] + b["h"]
    ix0, iy0 = max(ax0, bx0), max(ay0, by0)
    ix1, iy1 = min(ax1, bx1), min(ay1, by1)
    if ix1 <= ix0 or iy1 <= iy0:
        return 0.0
    inter = (ix1 - ix0) * (iy1 - iy0)
    union = a["w"] * a["h"] + b["w"] * b["h"] - inter
    return inter / union if union > 0 else 0.0


def _rects_close(a: dict, b: dict, same_raw: bool = False) -> bool:
    if _rect_iou(a, b) >= 0.2:
        return True
    acx, acy = a["x"] + a["w"] / 2.0, a["y"] + a["h"] / 2.0
    bcx, bcy = b["x"] + b["w"] / 2.0, b["y"] + b["h"] / 2.0
    dy_limit = 9.0 if same_raw else 4.5
    return abs(acx - bcx) <= 7.0 and abs(acy - bcy) <= dy_limit


def _merge_rects(a: dict, b: dict) -> dict:
    x0 = min(a["x"], b["x"])
    y0 = min(a["y"], b["y"])
    x1 = max(a["x"] + a["w"], b["x"] + b["w"])
    y1 = max(a["y"] + a["h"], b["y"] + b["h"])
    return {"x": round(x0, 2), "y": round(y0, 2), "w": round(x1 - x0, 2), "h": round(y1 - y0, 2)}


def _add_matches(video: Path, tracks: list[dict]) -> None:
    """Measure each still hit in its own frame, for a lookalike that matches the shot (moving text keeps the plain cover)."""
    cap = cv2.VideoCapture(str(video))
    try:
        for tr in tracks:
            if len(tr["trackBoxes"]) > 1 or "\n" in tr["_line"][3]:
                continue
            t0, t1, rect, text, a, b = tr["_line"]
            cap.set(cv2.CAP_PROP_POS_MSEC, (t0 + min(t1, tr["end"])) / 2 * 1000)
            ok, frame = cap.read()
            if ok and (style := match_style(frame, rect, text, a, b, tr["detector"])):
                tr["match"] = style
                tr["lookalike"] = style["text"]
    finally:
        cap.release()


def track_observations(
    elements: list[dict],
    duration: float,
    step: float = 1.5,
    blocklist: list[str] | None = None,
    video: Path | None = None,
) -> list[dict]:
    """Detect secrets/PII across OCR observations and merge matching hits across frames."""
    max_gap = max(step * 1.6, 2.2)
    ordered = sorted(elements, key=lambda e: (float(e.get("from", 0.0)), float(e.get("rect", {}).get("y", 0.0))))

    tracks: list[dict] = []
    for elem in ordered:
        txt = str(elem.get("text", ""))
        rect = elem.get("rect")
        if not rect or not txt:
            continue
        t_from = float(elem.get("from", 0.0))
        t_to = min(duration, float(elem.get("to", t_from + step)))
        if t_to <= t_from:
            t_to = min(duration, t_from + 0.1)

        detections = detect_in_text(txt, blocklist=blocklist)
        if not detections:
            continue

        # Sort highest priority first so duplicate triggers collapse cleanly.
        detections.sort(key=lambda d: -_DETECTOR_PRIORITY.get(d.detector, 0))
        for det in detections:
            box = sub_rect(rect, txt, det.char_start, det.char_end)
            matched = None
            for tr in tracks:
                if tr["detector"] != det.detector:
                    continue
                if t_from - tr["end"] > max_gap:
                    continue
                if not _rects_close(tr["_last_box"], box, same_raw=(det.raw_value == tr["_raw"])):
                    continue
                if det.raw_value == tr["_raw"] or difflib.SequenceMatcher(None, det.raw_value, tr["_raw"]).ratio() >= 0.65:
                    matched = tr
                    break

            if matched is not None:
                matched["start"] = round(min(matched["start"], t_from), 2)
                matched["end"] = round(max(matched["end"], t_to), 2)
                matched["box"] = _merge_rects(matched["box"], box)
                matched["_last_box"] = box
                if matched["confidence"] < det.confidence:
                    matched["confidence"] = det.confidence
                # Record motion waypoints when center drifts meaningfully across frames.
                prev_pt = matched["trackBoxes"][-1]["box"]
                dx = abs((prev_pt["x"] + prev_pt["w"] / 2) - (box["x"] + box["w"] / 2))
                dy = abs((prev_pt["y"] + prev_pt["h"] / 2) - (box["y"] + box["h"] / 2))
                if dx >= 0.8 or dy >= 0.8:
                    matched["trackBoxes"].append({"t": round(t_from, 2), "box": box})
            else:
                tracks.append(
                    {
                        "id": f"r{len(tracks) + 1}",
                        "detector": det.detector,
                        "label": det.label,
                        "group": det.group,
                        "groupLabel": "Likely secret" if det.group == "likely_secret" else "Possible PII",
                        "confidence": det.confidence,
                        "preview": det.preview,
                        "lookalike": det.lookalike,
                        "start": round(t_from, 2),
                        "end": round(t_to, 2),
                        "box": box,
                        "trackBoxes": [{"t": round(t_from, 2), "box": box}],
                        "_last_box": box,
                        "_raw": det.raw_value,
                        "_line": (t_from, t_to, rect, txt, det.value_start if det.value_start >= 0 else det.char_start, det.value_end if det.value_end >= 0 else det.char_end),
                    }
                )

    if video is not None:
        _add_matches(video, tracks)
    out: list[dict] = []
    for idx, tr in enumerate(sorted(tracks, key=lambda r: (r["start"], -_DETECTOR_PRIORITY.get(r["detector"], 0)))):
        tr_clean = {k: v for k, v in tr.items() if not k.startswith("_")}
        tr_clean["id"] = f"r{idx + 1}"
        if len(tr_clean["trackBoxes"]) <= 1:
            tr_clean.pop("trackBoxes", None)
        out.append(tr_clean)
    return out


def scan_ocr_data(ocr_data: dict, blocklist: list[str] | None = None, video: Path | None = None) -> dict:
    """Detect and track secrets/PII from an already-computed ocr.json dictionary."""
    duration = float(ocr_data.get("duration") or 0.0)
    step = float(ocr_data.get("step") or 1.5)
    hits = track_observations(ocr_data.get("elements") or [], duration=duration, step=step, blocklist=blocklist, video=video)
    return {
        "video": ocr_data.get("video"),
        "width": int(ocr_data.get("width") or 1920),
        "height": int(ocr_data.get("height") or 1080),
        "duration": round(duration, 2),
        "samples": int(ocr_data.get("samples") or 0),
        "source": "ocr_cache",
        "disclaimer": DISCLAIMER,
        "hits": hits,
    }


def scan_video(
    video: Path,
    ocr_path: Path | None = None,
    step: float = 1.5,
    blocklist: list[str] | None = None,
    rescan: bool = False,
) -> dict:
    """Detect secrets/PII on a video, reusing ocr_path when available and rescan=False."""
    t0 = time.perf_counter()
    if ocr_path is not None and ocr_path.is_file() and not rescan:
        data = json.loads(ocr_path.read_text(encoding="utf-8"))
        res = scan_ocr_data(data, blocklist=blocklist, video=video)
        res["seconds"] = round(time.perf_counter() - t0, 2)
        return res

    data = scan_video_observations(video, step=step, include_scene_changes=True)
    hits = track_observations(data["elements"], duration=data["duration"], step=step, blocklist=blocklist, video=video)
    return {
        "video": str(video),
        "width": data["width"],
        "height": data["height"],
        "duration": data["duration"],
        "samples": data["samples"],
        "seconds": round(time.perf_counter() - t0, 2),
        "source": "video_ocr",
        "disclaimer": DISCLAIMER,
        "hits": hits,
    }


def _emit_cli_error(exc: BaseException) -> None:
    payload = {
        "code": getattr(exc, "code", type(exc).__name__),
        "packId": getattr(exc, "pack_id", None),
        "message": str(exc).strip() or type(exc).__name__,
    }
    print(f"CLS_ERROR_JSON:{json.dumps(payload, ensure_ascii=False)}", file=sys.stderr)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--video", type=Path, required=True)
    ap.add_argument("--ocr", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--step", type=float, default=1.5)
    ap.add_argument("--blocklist", type=str, default="")
    ap.add_argument("--rescan", action="store_true")
    args = ap.parse_args()
    terms = [t.strip() for t in args.blocklist.split(",") if t.strip()] if args.blocklist else None
    try:
        result = scan_video(args.video, ocr_path=args.ocr, step=args.step, blocklist=terms, rescan=args.rescan)
    except Exception as exc:
        if os.environ.get("CLS_DEBUG_TRACEBACK", "").strip().lower() in ("1", "true", "yes", "on"):
            raise
        _emit_cli_error(exc)
        sys.exit(2)
    payload = json.dumps(result, indent=1, ensure_ascii=False)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(payload, encoding="utf-8")
    print(payload)


if __name__ == "__main__":
    main()

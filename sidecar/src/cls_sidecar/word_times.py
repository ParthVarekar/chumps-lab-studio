"""Word times set right by the sound.

A recogniser knows what was said better than when: after a pause it is usually a tenth of a second off, which is three
frames, enough for a caption to come late or for a cut to clip the end of a word. The sound itself knows. Where a silence
ends, a word begins, and where a silence begins, a word has ended. Between two words without a pause nothing is changed.
"""

from __future__ import annotations

import numpy as np

HOP = 0.01  # seconds between two looks at the loudness
SILENCE = 0.09  # shorter gaps are part of a word (the closed lips of a "p")
REACH = 0.32  # how far a word may be moved
NOTICE = 0.06  # a word lasts at least this long


def silences(audio: np.ndarray, rate: int) -> list[tuple[float, float, float]] | None:
    """The stretches in which nobody speaks: begin, end, and where the sound before them is really over (the "t" of "part" comes
    after a short gap), in seconds. None when speech does not stand out from what else is heard."""
    hop = int(HOP * rate)
    n = len(audio) // hop
    if n < 30:
        return None
    loud = 20 * np.log10(np.sqrt((audio[: n * hop].astype(np.float64).reshape(n, hop) ** 2).mean(axis=1)) + 1e-6)
    loud = np.convolve(np.pad(loud, 1, mode="edge"), np.ones(3) / 3, mode="valid")
    # How quiet and how loud it is changes with the room and the distance to the microphone, so it is taken from around each moment.
    step, half = int(1 / HOP), int(6 / HOP)
    at = np.arange(0, n, step)
    low = np.array([np.percentile(loud[max(0, i - half) : i + half], 8) for i in at])
    high = np.array([np.percentile(loud[max(0, i - half) : i + half], 92) for i in at])
    if np.median(high - low) < 14:
        return None
    x = np.arange(n)
    floor, top = np.interp(x, at, low), np.interp(x, at, high)
    quiet = loud < floor + np.clip((top - floor) * 0.36, 6, 18)
    edges = np.flatnonzero(np.diff(np.concatenate([[False], quiet, [False]]).astype(np.int8)))
    out = [(a * HOP, b * HOP) for a, b in edges.reshape(-1, 2)]
    # A click or a breath of a few hundredths of a second does not end a silence.
    joined: list[tuple[float, float, float]] = []
    for a, b in out:
        if joined and a - joined[-1][1] < 0.06:
            first, _, over = joined[-1]
            joined[-1] = (first, b, a if a - first < 0.24 else over)
        else:
            joined.append((a, b, a))
    return [s for s in joined if s[1] - s[0] >= SILENCE]


def settle(words: list, audio: np.ndarray, rate: int, late: float = 0.0) -> list:
    """Moves the starts and ends of words (anything with .text, .start and .end, in order) to the sound. `late`: how much later
    than the sound this recogniser usually says a word begins."""
    if not words:
        return words
    n, length = len(words), len(audio) / rate
    start = [max(0.0, w.start - late) for w in words]
    still = [s for s in silences(audio, rate) or [] if s[1] < length - 0.03]

    # Between which two words is each silence? The word after it should have been said to begin about where it ends, the word
    # before it to begin before it, and a full stop or comma in front makes a pause likely.
    pairs = []
    for k, (a, b, _) in enumerate(still):
        for i in range(n):
            if start[i] > b + REACH:
                break
            if abs(start[i] - b) > REACH and not a < start[i] <= b or b - start[i] > 1.2:
                continue
            # (Said to begin in the silence and yet spoken before it: then it was said too late by a whole short word.)
            early = max(0.0, start[i - 1] - a + (0.16 if start[i - 1] > a else NOTICE)) if i else 0.0
            pause = 0.12 if i and words[i - 1].text[-1:] in ".,?!:;" else 0.0
            pairs.append((abs(start[i] - b) + early - pause, k, i))
    first_after: dict[int, int] = {}  # silence → word
    for _, k, i in sorted(pairs):
        if k in first_after or i in first_after.values():
            continue
        if all((k < m) == (i < j) for m, j in first_after.items()):
            first_after[k] = i
    fixed: dict[int, float] = {}
    for k, i in first_after.items():
        a, b, _ = still[k]
        fixed[i] = b
        if i and start[i - 1] > a - NOTICE:  # said to begin when it was over already
            start[i - 1] = a - 0.16
    for i, t in fixed.items():
        start[i] = t
    # Words that would now begin at the same time or in the wrong order share the room up to the next one that is right.
    for i in range(1, n):
        if i in fixed or start[i] >= start[i - 1] + NOTICE:
            continue
        j = i
        while j < n and j not in fixed and start[j] < start[i - 1] + NOTICE * (j - i + 1):
            j += 1
        room = (start[j] if j < n else length) - start[i - 1]
        for m in range(i, j):
            start[m] = start[i - 1] + min(0.12, max(0.02, room / (j - i + 1))) * (m - i + 1)

    before = [(k, s) for k, s in enumerate(still)]
    for i, w in enumerate(words):
        nxt = start[i + 1] if i + 1 < n else length
        end = min(max(w.end, start[i] + NOTICE), max(nxt, start[i] + 0.02))
        # Where it falls silent the word is over, unless that is only the closed mouth inside of it.
        gaps = [s for _, s in before if start[i] + NOTICE <= s[0] <= max(w.end, start[i] + 0.9) + 0.15 and s[1] <= nxt + 0.02]
        gap = next((s for s in gaps if s[1] - s[0] >= 0.2), gaps[-1] if gaps and gaps[-1][1] >= nxt - 0.12 else None)
        if gap:
            end = min(gap[2] + 0.02, nxt)
        w.start, w.end = start[i], end
    return words

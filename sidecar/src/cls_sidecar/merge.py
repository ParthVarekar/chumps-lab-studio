"""Keep the creator's decisions when the AI re-plans (blueprint §3.4: "lock a manually edited scene so
AI iterations do not overwrite it").

Layers, camera moves and moods that are locked or were edited by the user (meta.origin == "user") are
carried from the previous document into the new one, re-homed into whichever new beat contains their
time. AI-made items that collide with a kept item (same space, overlapping time and box) are dropped.
"""

from __future__ import annotations

import copy


def _keep(node: dict) -> bool:
    m = node.get("meta", {})
    return bool(m.get("locked")) or m.get("origin") == "user"


def _span(beat: dict, layer: dict) -> tuple[float, float]:
    s = beat["start"] + layer["enter"]["at"]
    e = beat["start"] + layer["exit"]["at"] if "exit" in layer else beat["end"]
    return s, e


def _boxes_overlap(a: dict, b: dict) -> bool:
    return a["x"] < b["x"] + b["w"] and b["x"] < a["x"] + a["w"] and a["y"] < b["y"] + b["h"] and b["y"] < a["y"] + a["h"]


def _beat_at(edd: dict, t: float) -> dict:
    if t < edd["beats"][0]["start"]:
        return edd["beats"][0]
    for b in edd["beats"]:
        if b["start"] <= t < b["end"]:
            return b
    return edd["beats"][-1]


def preserve_user_edits(old: dict | None, new: dict) -> tuple[dict, dict]:
    """Return (merged document, report). `old` may be None (first run)."""
    report = {"kept_layers": [], "kept_camera": 0, "kept_moods": 0, "dropped_ai": []}
    if not old:
        return new, report
    merged = copy.deepcopy(new)
    fps = merged.get("format", {}).get("fps", 30)

    for ob in old["beats"]:
        for layer in ob["layers"]:
            if not _keep(layer) or str(layer.get("meta", {}).get("reason", "")).startswith("continues header"):
                continue
            s, e = _span(ob, layer)
            nb = _beat_at(merged, s)
            # Drop AI items this kept layer collides with (unless the kept layer itself is disabled).
            if not layer.get("meta", {}).get("disabled"):
                for b in merged["beats"]:
                    keep = []
                    for l in b["layers"]:
                        ls, le = _span(b, l)
                        clash = (not _keep(l) and l.get("space", "screen") == layer.get("space", "screen") and ls < e and s < le
                                 and (_boxes_overlap(l["box"], layer["box"]) or l["component"] == layer["component"]))
                        if clash:
                            report["dropped_ai"].append(l["id"])
                        else:
                            keep.append(l)
                    b["layers"] = keep
            moved = copy.deepcopy(layer)
            b_dur = nb["end"] - nb["start"]
            enter_at = round(max(0.0, min(max(0.0, b_dur - 0.05), s - nb["start"])), 3)
            moved["enter"]["at"] = enter_at
            if "exit" in moved:
                ex = ob["start"] + layer["exit"]["at"]
                if ex < nb["end"] - 0.05 and ex - nb["start"] > enter_at + 0.05:
                    moved["exit"]["at"] = round(ex - nb["start"], 3)
                else:
                    del moved["exit"]
            existing = {l["id"] for l in nb["layers"]}
            if moved["id"] in existing:
                cand = f"{moved['id']}-kept"
                n = 2
                while cand in existing:
                    cand = f"{moved['id']}-kept-{n}"
                    n += 1
                moved["id"] = cand
            nb["layers"].append(moved)
            report["kept_layers"].append(moved["id"])

        for kind in ("camera", "moods"):
            for item in ob.get(kind, []):
                if not _keep(item):
                    continue
                t = ob["start"] + item["at"]
                nb = _beat_at(merged, t)
                moved = copy.deepcopy(item)
                b_dur = nb["end"] - nb["start"]
                moved["at"] = round(max(0.0, min(max(0.0, b_dur - 0.05), t - nb["start"])), 3)
                if kind == "camera":
                    # A kept zoom replaces AI zooms that start within its hold.
                    end = t + item.get("inFrames", 6) / fps + item["hold"]
                    nb["camera"] = [c for c in nb["camera"] if _keep(c) or not (t - 0.5 < nb["start"] + c["at"] < end)]
                nb[kind].append(moved)
                report["kept_camera" if kind == "camera" else "kept_moods"] += 1

    old_audio = old.get("audio") or {}
    merged.setdefault("audio", {})
    old_sfx = [s for s in old_audio.get("sfx", []) if _keep(s)]
    if old_sfx:
        cur_sfx = merged["audio"].setdefault("sfx", [])
        used_sfx = {c["id"] for c in cur_sfx}
        for s in old_sfx:
            sc = copy.deepcopy(s)
            if sc["id"] in used_sfx:
                cand = f"{sc['id']}-kept"
                n = 2
                while cand in used_sfx:
                    cand = f"{sc['id']}-kept-{n}"
                    n += 1
                sc["id"] = cand
            used_sfx.add(sc["id"])
            cur_sfx.append(sc)
        cur_sfx.sort(key=lambda c: c["at"])
    if old_audio.get("music") and not merged["audio"].get("music"):
        merged["audio"]["music"] = copy.deepcopy(old_audio["music"])
    if old.get("markers"):
        cur_mk = merged.setdefault("markers", [])
        seen_mk = {m["id"] for m in cur_mk}
        for m in old["markers"]:
            if m["id"] not in seen_mk:
                cur_mk.append(copy.deepcopy(m))
                seen_mk.add(m["id"])
        cur_mk.sort(key=lambda m: m["at"])
    return merged, report

"""Narration and footage to a checked Studio sequence, with an optional rendered export.

  uv run python -m cls_sidecar.prototype D:\\ChumpsLabStudio\\projects\\proto-linux-1001 [--replan] [--no-vl]

Expects in the project folder: media/footage.mp4, media/narration.m4a, media/narration_16k.wav.
Optional: reference/changes.json (scene-change events of the original edit, for the pacing comparison).
Use --legacy-v1 for the original EDD compiler and render. The default pipeline writes v2.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import TYPE_CHECKING

import cls_sidecar  # noqa: F401

if TYPE_CHECKING:
    from cls_sidecar.planner import BeatSheet, VisualPlan

ENGINE = Path(__file__).resolve().parents[3] / "engine"
APP = ENGINE.parent / "app"
TSX = ENGINE.parent / "node_modules" / "tsx" / "dist" / "cli.mjs"


def find_shortfalls(compiled, sheet: BeatSheet, plan: VisualPlan, profile: dict | None = None) -> list[dict]:
    """Beats whose compiled visual events (new layers + camera moves) fall short of their pacing target."""
    from cls_sidecar.planner import beat_target

    out = []
    firsts = [b.first_word for b in sheet.beats]
    for bi, (b, pb) in enumerate(zip(compiled.edd["beats"], sheet.beats)):
        layers = [l for l in b["layers"] if not str(l["meta"].get("reason", "")).startswith("continues header")]
        have = len(layers) + len(b["camera"])
        need = beat_target(b["end"] - b["start"], pb.pacing, profile)
        if have < need:
            planned = [
                f"{v.device} on word {v.anchor_word}"
                for v in plan.visuals
                if min(max(0, sum(1 for f in firsts if f <= v.anchor_word) - 1), len(sheet.beats) - 1) == bi
            ]
            dropped = [f"{d['device']}: {d['why']}" for d in compiled.dropped if d["id"].startswith(f"b{bi + 1}v")]
            out.append({"beat": bi, "start": b["start"], "end": b["end"], "have": have, "need": need, "planned": planned, "dropped": dropped,
                        "room": getattr(compiled, "room", {}).get(bi)})
    return out


def _load_or(path: Path, build):
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    data = build()
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")
    return data


def estimate_request_timeout_s(
    prompt_tokens_est: int,
    max_output_tokens: int,
    measured_tok_per_s: float | None = None,
    *,
    local: bool = True,
) -> float:
    """Estimate HTTP + worker timeout from request size and measured decode speed."""
    if not local:
        return 240.0
    tok_s = max(8.0, min(80.0, float(measured_tok_per_s or 14.0)))
    prefill_s = max(2.0, prompt_tokens_est / 160.0)
    decode_s = max(10.0, max_output_tokens / tok_s)
    est = (prefill_s + decode_s) * 1.6 + 30.0
    return round(max(120.0, min(480.0, est)), 1)


class TopupHandle:
    """Background top-up worker handle so late LLM completions are collected instead of dropped."""

    def __init__(self, call_fn, label: str, out_path: Path) -> None:
        self.label = label
        self.out_path = out_path
        self.box: dict = {}
        self.started = time.perf_counter()
        self.late = False
        self.merged = False

        def _run() -> None:
            try:
                self.box["result"] = call_fn()
            except Exception as exc:  # noqa: BLE001
                self.box["error"] = exc

        self.worker = threading.Thread(target=_run, daemon=True)
        self.worker.start()

    def join_soft(self, timeout_s: float) -> bool:
        self.worker.join(timeout=timeout_s)
        return "result" in self.box or "error" in self.box

    def collect(self, grace_timeout_s: float = 90.0) -> tuple[bool, float]:
        if "result" not in self.box and "error" not in self.box and self.worker.is_alive():
            self.late = True
            self.worker.join(timeout=max(0.0, grace_timeout_s))
        elapsed = round(time.perf_counter() - self.started, 2)
        return ("result" in self.box), elapsed


def run_topup_with_grace(call_fn, *, soft_timeout_s: float, grace_timeout_s: float = 90.0) -> tuple[str, object | None, float]:
    """Run `call_fn` cleanly keeping results that finish after `soft_timeout_s` within `grace_timeout_s`."""
    handle = TopupHandle(call_fn, "topup", Path("."))
    finished_early = handle.join_soft(soft_timeout_s)
    ok, elapsed = handle.collect(grace_timeout_s if not finished_early else 0.0)
    if ok:
        status = "on_time" if finished_early else "late_kept"
        return status, handle.box["result"], elapsed
    return "error" if "error" in handle.box else "timed_out", handle.box.get("error"), elapsed


def _prepare_edit(project: Path, replan: bool) -> dict:
    from cls_sidecar import asr, ocr
    from cls_sidecar.compiler import compile_plan
    from cls_sidecar.gateway import OpenRouterGateway
    from cls_sidecar.merge import preserve_user_edits
    from cls_sidecar.planner import BeatSheet, VisualPlan, plan_beats, plan_topup, plan_visuals, usage_of
    from cls_sidecar.style import default_profile, validate_style
    from cls_sidecar.vocab import restore_asr_result

    timings: dict[str, float] = {}
    requests: list[dict] = []
    t0 = time.perf_counter()

    words_doc = _load_or(project / "words.json", lambda: asr.transcribe(project / "media" / "narration_16k.wav"))
    timings["asr"] = time.perf_counter() - t0
    t1 = time.perf_counter()
    ocr_doc = _load_or(project / "ocr.json", lambda: ocr.scan(project / "media" / "footage.mp4"))
    timings["ocr"] = time.perf_counter() - t1
    words_doc = restore_asr_result(words_doc, ocr=ocr_doc.get("elements"), project_dir=project)
    # The speech model writes "<unk>" for sounds it can't spell (it heard "C++" as "C<unk>"): strip it, drop empty words.
    words = [{**w, "text": w["text"].replace("<unk>", "")} for w in words_doc["words"]]
    words = [w for w in words if w["text"].strip()]
    duration = round(ocr_doc["duration"], 3)
    studio = project / "studio.json"
    stored = json.loads(studio.read_text(encoding="utf-8-sig")).get("style") if studio.exists() else None
    profile = validate_style(stored["profile"]) if stored else default_profile()

    measured_tok_s: float | None = None

    def _update_tok_speed(raw: dict, lat: float) -> None:
        nonlocal measured_tok_s
        u = usage_of(raw)
        comp = u.get("completion_tokens")
        if comp and lat > 0.5:
            rate = comp / lat
            measured_tok_s = rate if measured_tok_s is None else (0.5 * measured_tok_s + 0.5 * rate)

    sheet_path, plan_path = project / "plan.beats.json", project / "plan.visuals.json"
    t2 = time.perf_counter()
    if replan or not sheet_path.exists():
        started = time.perf_counter()
        with OpenRouterGateway() as gw:
            sheet, raw = plan_beats(gw, words, profile)
        lat = time.perf_counter() - started
        _update_tok_speed(raw, lat)
        sheet_path.write_text(sheet.model_dump_json(indent=1), encoding="utf-8")
        requests.append({"call": "beat sheet", "latency_s": round(lat, 2), **usage_of(raw)})
    sheet = BeatSheet.model_validate_json(sheet_path.read_text(encoding="utf-8"))
    if replan or not plan_path.exists():
        started = time.perf_counter()
        with OpenRouterGateway() as gw:
            plan, raw = plan_visuals(gw, words, sheet, ocr_doc, profile)
        lat = time.perf_counter() - started
        _update_tok_speed(raw, lat)
        plan_path.write_text(plan.model_dump_json(indent=1), encoding="utf-8")
        requests.append({"call": "visual plan", "latency_s": round(lat, 2), **usage_of(raw)})
    plan = VisualPlan.model_validate_json(plan_path.read_text(encoding="utf-8"))

    compiled = compile_plan(words, sheet, plan, ocr_doc, duration, project, profile=profile)

    # Pacing top-up: request extra visuals for short beats, sized from decode rate; keep late workers instead of discarding.
    shortfalls = find_shortfalls(compiled, sheet, plan, profile)
    first_shortfalls = shortfalls
    pending_handles: list[TopupHandle] = []
    for round_no, name in enumerate(["plan.topup.json", "plan.topup2.json"], start=1):
        if round_no == 2:
            shortfalls = [s_ for s_ in find_shortfalls(compiled, sheet, plan, profile) if s_["have"] < s_["need"] / 2]
        if not shortfalls:
            break
        topup_path = project / name
        if replan and topup_path.exists():
            topup_path.unlink()
        if replan or not topup_path.exists():
            missing = sum(s_["need"] - s_["have"] for s_ in shortfalls)
            est_prompt = max(1500, len(shortfalls) * 600)
            est_out = min(4000, max(1800, missing * 140))
            timeout_budget = estimate_request_timeout_s(est_prompt, est_out, measured_tok_s)

            def _call(sf=shortfalls, http_timeout=timeout_budget):
                with OpenRouterGateway(timeout_s=http_timeout, max_retries=1) as topup_gateway:
                    return plan_topup(topup_gateway, words, sheet, ocr_doc, sf, profile)

            label = f"pacing top-up round {round_no} for {len(shortfalls)} beats"
            handle = TopupHandle(_call, label, topup_path)
            if handle.join_soft(timeout_budget):
                if "result" in handle.box:
                    extra, raw = handle.box["result"]
                    lat = round(time.perf_counter() - handle.started, 2)
                    _update_tok_speed(raw, lat)
                    topup_path.write_text(extra.model_dump_json(indent=1), encoding="utf-8")
                    handle.merged = True
                    requests.append({"call": label, "latency_s": lat, **usage_of(raw)})
                else:
                    why = str(handle.box.get("error", "request failed"))[:120]
                    requests.append({"call": f"{label} - skipped: {why}", "latency_s": round(time.perf_counter() - handle.started, 2)})
            else:
                # Worker is still generating: keep it alive and collect it before finalizing edd.json!
                handle.late = True
                pending_handles.append(handle)
        if topup_path.exists():
            extra = VisualPlan.model_validate_json(topup_path.read_text(encoding="utf-8"))
            plan = VisualPlan(visuals=plan.visuals + extra.visuals)
            compiled = compile_plan(words, sheet, plan, ocr_doc, duration, project, profile=profile)

    for handle in pending_handles:
        ok, elapsed = handle.collect(grace_timeout_s=120.0)
        if ok:
            extra, raw = handle.box["result"]
            handle.out_path.write_text(extra.model_dump_json(indent=1), encoding="utf-8")
            handle.merged = True
            plan = VisualPlan(visuals=plan.visuals + extra.visuals)
            compiled = compile_plan(words, sheet, plan, ocr_doc, duration, project, profile=profile)
            requests.append({"call": f"{handle.label} (kept late)", "latency_s": elapsed, **usage_of(raw)})
        else:
            why = str(handle.box.get("error", "no answer after grace period"))[:120]
            requests.append({"call": f"{handle.label} - skipped: {why}", "latency_s": elapsed})
    timings["planning"] = time.perf_counter() - t2
    edd_path = project / "edd.json"
    # Locked and user-edited items from the previous document survive the new AI plan.
    previous = json.loads(edd_path.read_text(encoding="utf-8")) if edd_path.exists() else None
    compiled.edd, merge_report = preserve_user_edits(previous, compiled.edd)
    tmp = edd_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(compiled.edd, indent=1, ensure_ascii=False), encoding="utf-8")
    tmp.replace(edd_path)

    return {
        "project": str(project), "duration_s": duration,
        "beats": len(compiled.edd["beats"]), "layers": sum(len(b["layers"]) for b in compiled.edd["beats"]),
        "camera_moves": sum(len(b["camera"]) for b in compiled.edd["beats"]),
        "moods": sum(len(b["moods"]) for b in compiled.edd["beats"]),
        "planned_visuals": len(plan.visuals), "asset_hits": compiled.asset_hits, "asset_misses": compiled.asset_misses,
        "dropped": compiled.dropped, "retargeted": compiled.retargeted, "converted": compiled.converted,
        "shortfalls_before_topup": first_shortfalls, "kept_user_edits": merge_report,
        "timings_s": timings, "requests": requests,
    }


def _run_v1(project: Path, replan: bool, use_vl: bool) -> Path:
    t0 = time.perf_counter()
    project = project.resolve()
    # Exit the ASR/OCR and layout worker before Chrome starts. This releases their native memory even when Qwen is resident.
    with tempfile.TemporaryDirectory(prefix=".planner-", dir=project) as work:
        plan_report = Path(work) / "report.json"
        args = [sys.executable, "-m", "cls_sidecar.prototype", str(project), "--legacy-v1",
                "--prepare-report", str(plan_report)]
        subprocess.run(args + (["--replan"] if replan else []), check=True)
        report = json.loads(plan_report.read_text(encoding="utf-8"))

    edd_path = project / "edd.json"
    t3 = time.perf_counter()
    render = project / "renders" / "legacy-auto-edit.mp4"
    r = subprocess.run(["node", str(TSX), "scripts/render.ts", str(edd_path), "--out", str(render), "--concurrency", "6"], cwd=ENGINE,
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        raise RuntimeError(f"render failed:\n{r.stdout[-3000:]}\n{r.stderr[-3000:]}")
    render_report = json.loads((render.parent / (render.name + ".report.json")).read_text(encoding="utf-8"))
    timings = report["timings_s"]
    timings["render"] = time.perf_counter() - t3

    from cls_sidecar import qa

    edd = json.loads(edd_path.read_text(encoding="utf-8"))
    ref = project / "reference" / "changes.json"
    reference = json.loads(ref.read_text(encoding="utf-8")) if ref.exists() else None
    geo = qa.geometry(edd, reference)

    vl_issues, vl_meta = [], []
    if use_vl:
        from cls_sidecar.gateway import OpenRouterGateway

        t4 = time.perf_counter()
        with OpenRouterGateway() as gw:
            vl_issues, vl_meta = qa.vl_review(gw, edd, render, project / "qa")
        timings["vl_review"] = time.perf_counter() - t4
        for m in vl_meta:
            u = m["usage"]
            report["requests"].append({"call": f"frame review sheet {m['sheet']}", "prompt_tokens": u.get("prompt_tokens"),
                                       "completion_tokens": u.get("completion_tokens"),
                                       "reasoning_tokens": (u.get("completion_tokens_details") or {}).get("reasoning_tokens")})
    timings["total"] = time.perf_counter() - t0

    report.update({
        "render": str(render), "geometry": geo, "vl_issues": vl_issues, "vl_sheets": vl_meta,
        "render_stats": {k: render_report[k] for k in ("totalFrames", "renderedFrames", "beatsSeconds", "renderFps", "totalSeconds")},
        "timings_s": {k: round(v, 1) for k, v in timings.items()},
    })
    (project / "prototype_report.json").write_text(json.dumps(report, indent=1, ensure_ascii=False), encoding="utf-8")
    write_markdown(project, report, edd, [])
    return project / "prototype_report.md"


def _studio(action: str, project: Path, payload: dict | None = None) -> dict:
    process = subprocess.run(["node", str(TSX), "scripts/auto-edit.mts", action, str(project)], cwd=APP,
                             input=None if payload is None else json.dumps(payload), capture_output=True,
                             text=True, encoding="utf-8", errors="replace")
    if process.returncode:
        raise RuntimeError(f"Studio {action}: {process.stderr.strip()[-1500:]}")
    return json.loads(process.stdout)


def _save_json(path: Path, value: dict) -> None:
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=1), encoding="utf-8")
    temp.replace(path)


def _prepare_v2(project: Path, use_vl: bool, style_only: bool = False) -> dict:
    from pydantic import ValidationError
    from cls_sidecar import asr, ocr
    from cls_sidecar.compiler import auto_edit_steps
    from cls_sidecar.gateway import GatewayError, OpenRouterGateway
    from cls_sidecar.planner import plan_auto_intents, plan_beats, plan_style_choices, usage_of
    from cls_sidecar.qa import review_v2_frames, v2_findings
    from cls_sidecar.style import validate_style
    from cls_sidecar.vocab import restore_asr_result

    started = time.perf_counter()
    words_doc = _load_or(project / "words.json", lambda: asr.transcribe(project / "media" / "narration_16k.wav"))
    ocr_doc = _load_or(project / "ocr.json", lambda: ocr.scan(project / "media" / "footage.mp4"))
    restored = restore_asr_result(words_doc, ocr=ocr_doc.get("elements"), project_dir=project)
    if restored.get("words") != words_doc.get("words"):
        _save_json(project / "words.json", restored)
    snapshot = _studio("snapshot", project)
    words = snapshot["words"]
    if not words:
        raise RuntimeError("Auto edit needs timed words in the active sequence.")
    requests = []
    perception = time.perf_counter() - started

    def timed(name, stage):
        mark = time.perf_counter()
        value, raw = stage()
        requests.append({"call": name, "latency_s": round(time.perf_counter() - mark, 2), **usage_of(raw)})
        return value

    def payload(steps, **extra):
        return {"version": snapshot["version"], "evidence": snapshot["evidence"], "steps": steps, "stylePlan": style_plan, **extra}

    with OpenRouterGateway() as gw:
        profile = validate_style(snapshot["styleProfile"])
        sheet = timed("v2 beat sheet", lambda: plan_beats(gw, words, profile))
        facts = {"duration": snapshot["duration"], "beats": [
            {"at": words[beat.first_word]["start"] if i else 0, "topic": beat.intent[:240], "pacing": beat.pacing}
            for i, beat in enumerate(sheet.beats)
        ]}
        style_input = {"version": snapshot["version"], "facts": facts}
        draft = _studio("style-draft", project, style_input)
        try:
            picks = timed("v2 style choices", lambda: plan_style_choices(gw, draft))
        except (GatewayError, ValidationError) as exc:
            requests.append({"call": "v2 style choices · deterministic defaults", "reason": str(exc)[:140]})
            picks = None
        style_plan = validate_style(_studio("style-plan", project, {**style_input, "picks": picks}), "plan")
        snapshot["stylePlan"] = style_plan
        _save_json(project / "plan.style.json", style_plan)
        print("\n".join(style_plan["summary"]), flush=True)
        if style_only:
            return style_plan
        plan = timed("v2 intent plan", lambda: plan_auto_intents(gw, snapshot, sheet))
    steps, conversion = auto_edit_steps(plan, snapshot)
    initial = _studio("preview", project, payload(steps))
    before = v2_findings(snapshot, sheet, initial, conversion)
    before["frame_findings"] = []
    if use_vl and initial["accepted"]:
        try:
            reviewed = _studio("preview", project, payload(steps, review=True))
            with OpenRouterGateway(timeout_s=90, max_retries=1) as gw:
                before["frame_findings"], frame_requests = review_v2_frames(gw, reviewed)
            requests.extend(frame_requests)
        except (GatewayError, RuntimeError, ValidationError) as exc:
            before["frame_review_error"] = str(exc)[:240]

    rejected_by_frame = {issue["id"] for issue in before["frame_findings"]}
    accepted = {event["id"] for event in initial["accepted"]} - rejected_by_frame
    final_steps = [step for step in steps if step["id"] in accepted]
    repair_info: dict = {"requested": False}
    if before["rejected"] or before["shortfalls"] or rejected_by_frame:
        repair_info = {"requested": True}
        feedback = {
            "rejected": before["rejected"][:15],
            "shortfalls": before["shortfalls"][:18],
            "frame_findings": before["frame_findings"],
            "accepted": [event for event in before["accepted"] if event["id"] in accepted],
        }
        try:
            with OpenRouterGateway(timeout_s=150, max_retries=1) as gw:
                repair = timed("v2 QA repair", lambda: plan_auto_intents(gw, snapshot, sheet, feedback))
            replacements, errors = auto_edit_steps(repair, snapshot, "repair")
            revised = _studio("preview", project, payload([*final_steps, *replacements]))
            repaired = {event["id"] for event in revised["accepted"]}
            if not accepted <= repaired:
                raise RuntimeError("A repair would displace an already checked visual.")
            final_steps += [step for step in replacements if step["id"] in repaired]
            repair_info.update({"accepted": len(repaired - accepted), "rejected": [*errors, *revised["issues"]]})
        except (GatewayError, RuntimeError, ValidationError) as exc:
            repair_info["error"] = str(exc)[:240]

    if not final_steps and any(section["devices"] and section["visualsPerMin"][1] for section in style_plan["sections"]):
        raise RuntimeError("Auto edit could not place a checked visual. Existing edits were kept.")
    result = _studio("commit", project, payload(final_steps))
    if not result["committed"]:
        raise RuntimeError("Auto edit did not update the sequence.")
    after = v2_findings(snapshot, sheet, result)
    _save_json(project / "plan.beats.v2.json", sheet.model_dump())
    _save_json(project / "plan.intents.json", {"steps": final_steps})
    return {
        "format": "v2", "duration_s": snapshot["duration"], "beats": len(sheet.beats), "style_plan": style_plan,
        "planned_visuals": len(plan.steps), "placed": result["accepted"], "removed": result["removed"],
        "preserved_clips": result["preserved"], "version": result["version"], "requests": requests,
        "qa_before": before, "qa_after": after, "repair": repair_info,
        "timings_s": {"perception": round(perception, 2), "plan_check_commit": round(time.perf_counter() - started - perception, 2)},
    }


def _write_v2_markdown(project: Path, report: dict) -> Path:
    path = project / "prototype_report.md"
    qa = report["qa_after"]
    rows = [
        f"# Studio auto edit for {project.name}", "",
        f"{report['duration_s']:.2f} s across {report['beats']} beats. "
        f"Placed {len(report['placed'])} checked visuals, preserved {report['preserved_clips']} protected clips.", "",
        f"QA rejected {len(report['qa_before']['rejected'])} initial steps. "
        f"Repair placed {report['repair'].get('accepted', 0)} additional visuals. "
        f"The pacing target was met in {len(report['style_plan']['sections']) - len(qa['shortfalls'])} of {len(report['style_plan']['sections'])} style sections.", "",
        "## Style plan", "", *(f"- {line}" for line in report["style_plan"]["summary"]), "",
        "## Applied visuals", "", "| Time | Intent | Placement |", "|---:|---|---|",
        *(f"| {step['at']:.2f} s | {step.get('device', step['intent'])} | {step['summary'].replace('|', '/')} |" for step in report["placed"]),
    ]
    if report.get("render"):
        rows += ["", f"Render at {report['render']}."]
    elif report.get("render_error"):
        rows += ["", report["render_error"]]
    path.write_text("\n".join(rows) + "\n", encoding="utf-8")
    return path


def run(project: Path, replan: bool, use_vl: bool, legacy_v1: bool = False,
        edit_only: bool = False, scale: float = 1.0) -> Path:
    if legacy_v1:
        return _run_v1(project, replan, use_vl)
    started = time.perf_counter()
    project = project.resolve()
    # The perception and planning worker exits before the full export starts.
    with tempfile.TemporaryDirectory(prefix=".planner-v2-", dir=project) as work:
        report_path = Path(work) / "report.json"
        args = [sys.executable, "-m", "cls_sidecar.prototype", str(project), "--prepare-report", str(report_path)]
        subprocess.run(args + ([] if use_vl else ["--no-vl"]), check=True)
        report = json.loads(report_path.read_text(encoding="utf-8"))
    if not edit_only:
        render = project / "renders" / "auto-edit-v2.mp4"
        mark = time.perf_counter()
        try:
            subprocess.run(["node", str(TSX), "scripts/export-seq.ts", str(project), "--out", str(render),
                            "--scale", str(scale)], cwd=ENGINE, check=True)
        except subprocess.CalledProcessError as exc:
            report["render_error"] = f"Studio export exited with code {exc.returncode}."
            report["timings_s"]["total"] = round(time.perf_counter() - started, 2)
            _save_json(project / "prototype_report.json", report)
            _write_v2_markdown(project, report)
            raise
        report["render"] = str(render)
        report["render_stats"] = json.loads(Path(str(render) + ".report.json").read_text(encoding="utf-8"))
        report["timings_s"]["render"] = round(time.perf_counter() - mark, 2)
    report["timings_s"]["total"] = round(time.perf_counter() - started, 2)
    _save_json(project / "prototype_report.json", report)
    return _write_v2_markdown(project, report)


def write_markdown(project: Path, rep: dict, edd: dict, words: list[dict]) -> None:
    L = [f"# Prototype run — {project.name}", "",
         f"Render: `{rep['render']}`  ", f"{rep['duration_s']} s · {rep['beats']} beats · {rep['layers']} layers · "
         f"{rep['camera_moves']} camera moves · {rep['moods']} moods (from {rep['planned_visuals']} planned visuals)", "",
         "## Decisions (every visual names its word)", "", "| Beat | Time | Component | What | Why |", "|---|---|---|---|---|"]
    for b in edd["beats"]:
        items = []
        for l in b["layers"]:
            pr = l["props"]
            raw_what = pr.get("text") or pr.get("title") or pr.get("command") or pr.get("code") or (Path(str(pr["src"])).stem if pr.get("src") else None) or pr.get("color") or ""
            items.append((b["start"] + l["enter"]["at"], l["component"], str(raw_what), str(l.get("meta", {}).get("reason", "") or "")))
        items += [(b["start"] + c["at"], "Camera", f"zoom to ({c['to']['x']:.0f},{c['to']['y']:.0f}) {c['to']['w']:.0f}%", str(c.get("meta", {}).get("reason", "") or "")) for c in b["camera"]]
        items += [(b["start"] + m["at"], "Mood", m["kind"], str(m.get("meta", {}).get("reason", "") or "")) for m in b["moods"]]
        for t, comp, what, why in sorted(items):
            safe_what = what.replace("|", "\\|").replace("\n", " ")
            safe_why = why.replace("|", "\\|").replace("\n", " ")
            L.append(f"| {b['id']} | {t:.1f}s | {comp} | {safe_what} | {safe_why} |")
    p = rep["geometry"]["pacing"]
    L += ["", "## Pacing", "", f"- Ours: {p['events']} visual events, **{p['per_min']}/min**, median gap {p['median_gap']} s, gaps > 5 s: {p['pct_gaps_gt_5s']} %"]
    if "reference" in p:
        L.append(f"- Original edit (same section, scene changes ≥ 0.10): {p['reference']['per_min']}/min, median gap {p['reference']['median_gap']} s")
    L += ["", "## Assets", "", f"- Logo hits: {', '.join(h['icon'] for h in rep['asset_hits']) or 'none'}",
          f"- Misses (fell back or used a placeholder): {json.dumps(rep['asset_misses'], ensure_ascii=False)}",
          f"- Dropped visuals: {json.dumps(rep['dropped'], ensure_ascii=False)}",
          f"- Retargeted (planner's target wasn't on screen at that moment): {json.dumps(rep.get('retargeted', []), ensure_ascii=False)}",
          f"- Turned into quick zooms on matching on-screen text (the original couldn't be placed): {json.dumps(rep.get('converted', []), ensure_ascii=False)}",
          f"- Beats short of their pacing target before the top-up request: "
          f"{[(s['beat'], s['have'], s['need']) for s in rep.get('shortfalls_before_topup', [])]} (beat, had, needed)", "",
          "## Geometry checks", ""]
    L += [f"- {i['type']} at {i['t']} s: {', '.join(i['layers'])} (severity {i['severity']})" for i in rep["geometry"]["issues"]] or ["- none"]
    L += ["", "## Super VL review", ""]
    for m in rep["vl_sheets"]:
        L.append(f"- Sheet {m['sheet']} ({m['tiles']} frames): {m['overall']}")
    L += [f"- [{i['type']}, sev {i['severity']}] {i['element']} @ {i['t']} s — {i['observation']} → {i['suggestion']}" for i in rep["vl_issues"]] or ["- no issues reported"]
    L += ["", "## Cost and time", "", f"- Timings (s): {rep['timings_s']}", f"- Render: {rep['render_stats']}"]
    for r in rep["requests"]:
        details = [r["model"]] if r.get("model") else []
        if r.get("latency_s") is not None:
            details.append(f"{r['latency_s']} s")
        if r.get("prompt_tokens") is not None:
            details.append(f"{r['prompt_tokens']} in / {r.get('completion_tokens')} out ({r.get('reasoning_tokens')} reasoning)")
        L.append(f"- {r['call']}" + (f": {', '.join(details)}" if details else ""))
    (project / "prototype_report.md").write_text("\n".join(L) + "\n", encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("project", type=Path)
    ap.add_argument("--replan", action="store_true")
    ap.add_argument("--no-vl", action="store_true")
    ap.add_argument("--legacy-v1", action="store_true")
    ap.add_argument("--edit-only", action="store_true")
    ap.add_argument("--style-plan-only", action="store_true", help="Show and save the native StylePlan before timeline editing")
    ap.add_argument("--scale", type=float, default=1.0)
    ap.add_argument("--prepare-report", type=Path, help=argparse.SUPPRESS)
    args = ap.parse_args()
    # The report has characters like "≥"; a Windows console (cp1252) would crash on them at the very end
    # and the app's AI re-plan button would report a failed run.
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if args.style_plan_only:
        if args.legacy_v1:
            ap.error("--style-plan-only requires the native sequence workflow")
        _prepare_v2(args.project.resolve(), False, style_only=True)
        return
    if args.prepare_report:
        report = _prepare_edit(args.project, args.replan) if args.legacy_v1 else _prepare_v2(args.project, not args.no_vl)
        args.prepare_report.write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
        return
    out = run(args.project, args.replan, not args.no_vl, args.legacy_v1, args.edit_only, args.scale)
    print(out.read_text(encoding="utf-8"))


if __name__ == "__main__":
    main()

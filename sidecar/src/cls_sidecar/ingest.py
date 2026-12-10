"""Project ingest (blueprint §5.2 stage 1): raw footage + narration → a ready project folder.

  uv run python -m cls_sidecar.ingest <project_name> --footage rec1.mp4 [rec2.mp4 …] --narration voice.wav
        [--script script.md] [--start 0] [--duration 78] [--no-asr] [--no-ocr]

Creates D:\\ChumpsLabStudio\\projects\\<project_name>\\ with:
  media/footage.mp4        1080p 30 fps proxy (several recordings are joined in order)
  media/narration.m4a      AAC for rendering;  media/narration_16k.wav  for speech-to-text
  analysis/media.json      ffprobe metadata of every source
  analysis/shots.json      shot boundaries in the proxy (scene changes ≥ 0.3)
  analysis/loudness.json   integrated loudness (LUFS) and true peak of the narration
  words.json, ocr.json     transcription and on-screen text (unless disabled)
  project.json             manifest
"""

from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import subprocess
import time
from pathlib import Path

import cls_sidecar  # noqa: F401
from cls_sidecar.paths import (
    PROJECTS_DIR,
    ensure_free_space,
    ffmpeg_h264_ladder,
    probe_ffmpeg,
    resolve_ffmpeg_binary,
)


def _run(args: list[str]) -> subprocess.CompletedProcess:
    r = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        raise RuntimeError(f"{args[0]} failed: {r.stderr[-1500:]}")
    return r


def probe(path: Path) -> dict:
    r = _run([resolve_ffmpeg_binary("ffprobe"), "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)])
    d = json.loads(r.stdout)
    streams = d.get("streams") or []
    v = next((s for s in streams if s.get("codec_type") == "video" and not (s.get("disposition") or {}).get("attached_pic")), None)
    a = next((s for s in streams if s.get("codec_type") == "audio"), None)
    rate_parts = str(v.get("r_frame_rate", "0/1") if v else "0/1").split("/")
    num = int(rate_parts[0] or 0)
    den = int(rate_parts[1]) if len(rate_parts) > 1 and rate_parts[1] else 1
    return {
        "path": str(path), "duration": round(float(d.get("format", {}).get("duration", 0) or 0), 3),
        "video": {"codec": v.get("codec_name"), "width": v.get("width"), "height": v.get("height"), "fps": round(num / max(1, den), 3)} if v else None,
        "audio": {"codec": a.get("codec_name"), "sample_rate": int(a.get("sample_rate", 0)), "channels": int(a.get("channels", 0))} if a else None,
    }


def make_proxy(sources: list[Path], out: Path, start: float | None, duration: float | None) -> None:
    """Join recordings and transcode to 1080p 30 fps H.264 using the LGPL-first encoder ladder."""
    ffmpeg_bin = resolve_ffmpeg_binary("ffmpeg")
    trim = (["-ss", str(start)] if start is not None else []) + (["-t", str(duration)] if duration is not None else [])
    vf = "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30"
    ladder = ffmpeg_h264_ladder(probe_ffmpeg(ffmpeg_bin), crf=19, gop=30)
    last_err: RuntimeError | None = None
    for enc in ladder:
        try:
            if len(sources) == 1:
                _run([ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-y", *trim, "-i", str(sources[0]), "-an", "-vf", vf, *enc, str(out)])
                return
            inputs = sum((["-i", str(s)] for s in sources), [])
            chains = "".join(f"[{i}:v]{vf}[v{i}];" for i in range(len(sources)))
            concat = "".join(f"[v{i}]" for i in range(len(sources))) + f"concat=n={len(sources)}:v=1:a=0[cat]"
            has_trim = start is not None or duration is not None
            last = "[cat]" + (f"trim=start={start or 0}" + (f":duration={duration}" if duration is not None else "") + ",setpts=PTS-STARTPTS[out]" if has_trim else "null[out]")
            _run([ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-y", *inputs, "-filter_complex", chains + concat + ";" + last,
                  "-map", "[out]", "-an", *enc, str(out)])
            return
        except RuntimeError as err:
            last_err = err
    if last_err is not None:
        raise last_err


def detect_shots(video: Path, threshold: float = 0.3) -> list[dict]:
    r = subprocess.run([resolve_ffmpeg_binary("ffmpeg"), "-hide_banner", "-nostats", "-i", str(video), "-vf",
                        f"select='gt(scene,{threshold})',metadata=print:file=-", "-an", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    cuts, t = [], None
    for line in r.stdout.splitlines():
        m = re.search(r"pts_time:([\d.]+)", line)
        if m:
            t = float(m.group(1))
        m = re.search(r"scene_score=([\d.]+)", line)
        if m and t is not None:
            cuts.append({"t": round(t, 3), "score": round(float(m.group(1)), 3)})
    return cuts


def loudness(audio: Path) -> dict:
    r = subprocess.run([resolve_ffmpeg_binary("ffmpeg"), "-hide_banner", "-nostats", "-i", str(audio), "-af", "loudnorm=print_format=json", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        return {}
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", r.stderr, re.S)
    if not m:
        return {}
    d = json.loads(m.group(0))
    lufs, tp, lra = float(d["input_i"]), float(d["input_tp"]), float(d["input_lra"])
    if not (math.isfinite(lufs) and math.isfinite(tp) and math.isfinite(lra)):
        return {}
    return {"integrated_lufs": lufs, "true_peak_db": tp, "lra": lra,
            "youtube_target_lufs": -14.0, "gain_to_target_db": round(-14.0 - lufs, 2)}


def ingest(name: str, footage: list[Path], narration: Path, script: Path | None = None, start: float | None = None,
           duration: float | None = None, asr_on: bool = True, ocr_on: bool = True) -> Path:
    if not name or not name.strip() or "/" in name or "\\" in name or ".." in name:
        raise ValueError(f"invalid project name: {name!r}")
    project = (PROJECTS_DIR / name).resolve()
    if project.parent != PROJECTS_DIR.resolve():
        raise ValueError(f"project escapes projects folder: {name!r}")
    ensure_free_space()
    (project / "media").mkdir(parents=True, exist_ok=True)
    (project / "analysis").mkdir(exist_ok=True)
    timings: dict[str, float] = {}

    t = time.perf_counter()
    sources = [probe(p) for p in footage] + [probe(narration)]
    (project / "analysis" / "media.json").write_text(json.dumps(sources, indent=1), encoding="utf-8")
    timings["probe"] = time.perf_counter() - t

    t = time.perf_counter()
    make_proxy(footage, project / "media" / "footage.mp4", start, duration)
    timings["proxy"] = time.perf_counter() - t

    t = time.perf_counter()
    ffmpeg_bin = resolve_ffmpeg_binary("ffmpeg")
    trim = (["-ss", str(start)] if start else []) + (["-t", str(duration)] if duration else [])
    _run([ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-y", *trim, "-i", str(narration), "-vn", "-c:a", "aac", "-b:a", "192k",
          str(project / "media" / "narration.m4a")])
    _run([ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-y", "-i", str(project / "media" / "narration.m4a"), "-ac", "1", "-ar", "16000",
          "-c:a", "pcm_s16le", str(project / "media" / "narration_16k.wav")])
    (project / "analysis" / "loudness.json").write_text(json.dumps(loudness(project / "media" / "narration.m4a"), indent=1), encoding="utf-8")
    timings["audio"] = time.perf_counter() - t

    t = time.perf_counter()
    shots = detect_shots(project / "media" / "footage.mp4")
    (project / "analysis" / "shots.json").write_text(json.dumps(shots, indent=1), encoding="utf-8")
    timings["shots"] = time.perf_counter() - t

    if script:
        shutil.copyfile(script, project / "script.md")
    ocr_data = None
    if ocr_on:
        from cls_sidecar import ocr

        t = time.perf_counter()
        ocr_data = ocr.scan(project / "media" / "footage.mp4")
        (project / "ocr.json").write_text(json.dumps(ocr_data, indent=1, ensure_ascii=False), encoding="utf-8")
        timings["ocr"] = time.perf_counter() - t
    if asr_on:
        from cls_sidecar import asr, vocab

        t = time.perf_counter()
        asr_data = asr.transcribe(project / "media" / "narration_16k.wav")
        script_data = None
        if script and script.is_file():
            raw_script = script.read_text(encoding="utf-8")
            script_data = json.loads(raw_script) if script.suffix == ".json" else raw_script
        asr_data = vocab.restore_asr_result(
            asr_data,
            script=script_data,
            ocr=(ocr_data or {}).get("elements") if ocr_data else None,
            project_dir=project,
        )
        (project / "words.json").write_text(json.dumps(asr_data, indent=1, ensure_ascii=False), encoding="utf-8")
        timings["asr"] = time.perf_counter() - t

    manifest = {"name": name, "created": time.strftime("%Y-%m-%dT%H:%M:%S"), "sources": [str(p) for p in footage],
                "narration": str(narration), "script": str(script) if script else None, "trim": {"start": start, "duration": duration},
                "shots": len(shots), "timings_s": {k: round(v, 1) for k, v in timings.items()}}
    (project / "project.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    return project


def main() -> None:
    ap = argparse.ArgumentParser(description="Ingest raw footage + narration into a studio project")
    ap.add_argument("name")
    ap.add_argument("--footage", type=Path, nargs="+", required=True)
    ap.add_argument("--narration", type=Path, required=True)
    ap.add_argument("--script", type=Path)
    ap.add_argument("--start", type=float)
    ap.add_argument("--duration", type=float)
    ap.add_argument("--no-asr", action="store_true")
    ap.add_argument("--no-ocr", action="store_true")
    a = ap.parse_args()
    project = ingest(a.name, a.footage, a.narration, a.script, a.start, a.duration, not a.no_asr, not a.no_ocr)
    print(json.dumps(json.loads((project / "project.json").read_text(encoding="utf-8")), indent=1))


if __name__ == "__main__":
    main()

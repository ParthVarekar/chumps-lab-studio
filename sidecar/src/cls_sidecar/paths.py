"""Where the studio keeps its heavy files, and guards that keep them off C:.

Resolution order mirrors app/shared/app-paths.ts:
  1. CLS_STUDIO_ROOT env var
  2. %APPDATA%\\ChumpsLabStudio\\config.json (`studioRoot`)
  3. Existing legacy D:\\ChumpsLabStudio (auto-adopted when projects/, library/, or models/ exists)
  4. OS default user data directory (%LOCALAPPDATA%\\ChumpsLabStudio on Windows)
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Mapping

APP_FOLDER_NAME = "ChumpsLabStudio"
DEFAULT_LEGACY_ROOT = Path(r"D:\ChumpsLabStudio")


def resolve_config_dir(
    env: Mapping[str, str] | None = None,
    home: Path | None = None,
    platform: str | None = None,
) -> Path:
    e = os.environ if env is None else env
    plat = sys.platform if platform is None else platform
    hm = Path.home() if home is None else home
    override = (e.get("CLS_CONFIG_DIR") or "").strip()
    if override:
        return Path(override).resolve()
    if plat == "win32":
        appdata = (e.get("APPDATA") or "").strip()
        base = Path(appdata) if appdata else hm / "AppData" / "Roaming"
        return base / APP_FOLDER_NAME
    if plat == "darwin":
        return hm / "Library" / "Application Support" / APP_FOLDER_NAME
    xdg = (e.get("XDG_CONFIG_HOME") or "").strip()
    base = Path(xdg) if xdg else hm / ".config"
    return base / APP_FOLDER_NAME


def _default_data_dir(e: Mapping[str, str], plat: str, hm: Path) -> Path:
    if plat == "win32":
        local_app = (e.get("LOCALAPPDATA") or "").strip()
        base = Path(local_app) if local_app else hm / "AppData" / "Local"
        return base / APP_FOLDER_NAME
    if plat == "darwin":
        return hm / "Library" / "Application Support" / APP_FOLDER_NAME
    xdg = (e.get("XDG_DATA_HOME") or "").strip()
    base = Path(xdg) if xdg else hm / ".local" / "share"
    return base / APP_FOLDER_NAME


def _read_settings_studio_root(config_file: Path) -> Path | None:
    if not config_file.is_file():
        return None
    try:
        data = json.loads(config_file.read_text(encoding="utf-8"))
        val = data.get("studioRoot") if isinstance(data, dict) else None
        if isinstance(val, str) and val.strip():
            return Path(val.strip()).resolve()
    except Exception:
        return None
    return None


def _has_existing_data(root: Path) -> bool:
    return any((root / sub).exists() for sub in ("projects", "library", "models"))


def resolve_studio_root(
    env: Mapping[str, str] | None = None,
    config_dir: Path | None = None,
    legacy_root: Path | str | None = None,
    home: Path | None = None,
    platform: str | None = None,
) -> tuple[Path, str]:
    """Return `(studio_root_path, source)` using env > settings > adopted > localappdata."""
    e = os.environ if env is None else env
    plat = sys.platform if platform is None else platform
    hm = Path.home() if home is None else home

    env_root = (e.get("CLS_STUDIO_ROOT") or "").strip()
    if env_root:
        return Path(env_root).resolve(), "env"

    cfg_dir = resolve_config_dir(e, hm, plat) if config_dir is None else Path(config_dir)
    from_settings = _read_settings_studio_root(cfg_dir / "config.json")
    if from_settings is not None:
        return from_settings, "settings"

    if legacy_root is None:
        legacy_candidate = DEFAULT_LEGACY_ROOT if plat == "win32" else None
    elif str(legacy_root).strip():
        legacy_candidate = Path(str(legacy_root).strip())
    else:
        legacy_candidate = None

    if legacy_candidate is not None and _has_existing_data(legacy_candidate):
        return legacy_candidate.resolve(), "adopted"

    return _default_data_dir(e, plat, hm).resolve(), "localappdata"


def resolve_resources_dir(env: Mapping[str, str] | None = None) -> Path:
    e = os.environ if env is None else env
    override = (e.get("CLS_RESOURCES_DIR") or "").strip()
    if override:
        return Path(override).resolve()
    return Path(__file__).resolve().parents[3]


STUDIO_ROOT, STUDIO_ROOT_SOURCE = resolve_studio_root()
RESOURCES_DIR = resolve_resources_dir()
CACHE_DIR = STUDIO_ROOT / "cache"
PROJECTS_DIR = STUDIO_ROOT / "projects"
LIBRARY_DIR = STUDIO_ROOT / "library"
MODELS_DIR = STUDIO_ROOT / "models"

# Refuse to start heavy work when the cache drive is nearly full (blueprint risk #6).
MIN_FREE_BYTES = 5 * 1024**3


def configure_cache_env() -> None:
    """Point third-party caches at the studio root unless the user already chose a location."""
    os.environ.setdefault("HF_HOME", str(CACHE_DIR / "huggingface"))
    os.environ.setdefault("TORCH_HOME", str(CACHE_DIR / "torch"))
    # CUDA's JIT kernel cache defaults to %APPDATA%\NVIDIA\ComputeCache on C: (~1 GB after one run).
    os.environ.setdefault("CUDA_CACHE_PATH", str(CACHE_DIR / "cuda"))
    os.environ.setdefault("CUDA_CACHE_MAXSIZE", str(4 * 1024**3))
    # Windows symlinks need Developer Mode; without it the HF cache would warn and duplicate files.
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")


def ensure_free_space(path: Path = STUDIO_ROOT, min_free: int = MIN_FREE_BYTES) -> int:
    """Raise if the drive holding `path` has less than `min_free` bytes free; return bytes free."""
    target = path
    while not target.exists() and target.parent != target:
        target = target.parent
    free = shutil.disk_usage(target).free
    if free < min_free:
        raise RuntimeError(
            f"Only {free / 1024**3:.1f} GB free on the drive holding {path}; "
            f"need at least {min_free / 1024**3:.0f} GB. Free some space first."
        )
    return free


def resolve_ffmpeg_binary(
    name: str = "ffmpeg",
    env: Mapping[str, str] | None = None,
    resources_dir: Path | None = None,
    platform: str | None = None,
) -> str:
    """Resolve ffmpeg or ffprobe cleanly: CLS_FFMPEG/CLS_FFPROBE -> <resources>/bin -> repo/app/bin -> PATH."""
    if name not in ("ffmpeg", "ffprobe"):
        raise ValueError(f"Unsupported binary name: {name!r}")
    e = os.environ if env is None else env
    plat = sys.platform if platform is None else platform
    override = (e.get("CLS_FFMPEG" if name == "ffmpeg" else "CLS_FFPROBE") or "").strip()
    if override:
        return override
    exe = f"{name}.exe" if plat == "win32" else name
    res = resolve_resources_dir(e) if resources_dir is None else Path(resources_dir)
    repo_root = Path(__file__).resolve().parents[3]
    for candidate in (res / "bin" / exe, repo_root / "app" / "bin" / exe):
        if candidate.is_file():
            return str(candidate)
    return name


def parse_ffmpeg_build(version_output: str, encoder_output: str = "") -> dict[str, object]:
    """Parse ffmpeg `-version` and `-encoders` output into licence + H.264 encoder capabilities."""
    m_cfg = re.search(r"^configuration:\s*(.*)$", version_output or "", re.M)
    configuration = m_cfg.group(1) if m_cfg else ""
    flags = set(configuration.split())
    m_ver = re.search(r"ffmpeg version (\S+)", version_output or "", re.I)
    encoders = re.findall(r"^\s*[VAS][A-Z.]{5}\s+([\w-]+)", encoder_output or "", re.M)
    return {
        "version": m_ver.group(1) if m_ver else None,
        "configuration_known": bool(configuration),
        "gpl": "--enable-gpl" in flags or "--enable-gplv3" in flags,
        "nonfree": "--enable-nonfree" in flags,
        "encoders": encoders,
    }


def probe_ffmpeg(executable: str | None = None, env: Mapping[str, str] | None = None) -> dict[str, object]:
    """Probe the active FFmpeg executable's licence flags and H.264 encoders."""
    exe = executable or resolve_ffmpeg_binary("ffmpeg", env=env)
    kw: dict[str, object] = {"capture_output": True, "text": True, "encoding": "utf-8", "errors": "replace", "timeout": 5}
    if sys.platform == "win32" and hasattr(subprocess, "CREATE_NO_WINDOW"):
        kw["creationflags"] = subprocess.CREATE_NO_WINDOW
    try:
        ver = subprocess.run([exe, "-version"], **kw)  # type: ignore[arg-type]
    except OSError:
        return {"ok": False, "executable": exe, **parse_ffmpeg_build("", "")}
    ok = ver.returncode == 0 and bool(ver.stdout)
    enc_out = ""
    if ok:
        try:
            enc = subprocess.run([exe, "-hide_banner", "-encoders"], **kw)  # type: ignore[arg-type]
            enc_out = enc.stdout or ""
        except OSError:
            enc_out = ""
    return {"ok": ok, "executable": exe, **parse_ffmpeg_build(ver.stdout if ok else "", enc_out)}


def ffmpeg_h264_ladder(
    build: Mapping[str, object] | None = None,
    *,
    crf: int = 19,
    gop: int = 30,
    force_cpu: bool | None = None,
) -> list[list[str]]:
    """Build an LGPL-first H.264 encoder ladder matching engine/scripts/lib/hw.ts."""
    if force_cpu is None:
        force_cpu = (os.environ.get("CLS_FORCE_CPU") or "").strip().lower() in ("1", "true", "yes")
    table: dict[str, list[str]] = {
        "h264_nvenc": ["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-cq", str(crf), "-g", str(gop), "-pix_fmt", "yuv420p"],
        "h264_qsv": ["-c:v", "h264_qsv", "-global_quality", str(crf), "-g", str(gop), "-pix_fmt", "nv12"],
        "h264_amf": ["-c:v", "h264_amf", "-rc", "cqp", "-qp_i", str(crf), "-qp_p", str(crf), "-g", str(gop), "-pix_fmt", "yuv420p"],
        "h264_mf": ["-c:v", "h264_mf", "-hw_encoding", "0", "-rate_control", "pc_vbr", "-b:v", "12M", "-g", str(gop), "-pix_fmt", "nv12"],
        "libopenh264": ["-c:v", "libopenh264", "-rc_mode", "bitrate", "-b:v", "12M", "-g", str(gop), "-pix_fmt", "yuv420p"],
        "libx264": ["-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf), "-g", str(gop), "-pix_fmt", "yuv420p"],
    }
    sw = ("h264_mf", "libopenh264", "libx264")
    order = sw if force_cpu else ("h264_nvenc", "h264_qsv", "h264_amf", *sw)
    gpl_ok = bool(build.get("gpl")) if build else False
    avail_raw = build.get("encoders") if build else None
    avail = set(avail_raw) if isinstance(avail_raw, (list, tuple, set)) else set()
    if avail:
        chosen = [table[name] for name in order if name in avail and (name != "libx264" or gpl_ok)]
        if chosen:
            return chosen
    # No probed encoder list available (e.g., stub or offline): return LGPL-only ladder, unless GPL is explicit.
    return [table[name] for name in order if name != "libx264" or gpl_ok]

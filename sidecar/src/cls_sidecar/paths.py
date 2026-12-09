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
import shutil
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

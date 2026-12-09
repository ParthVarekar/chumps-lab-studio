"""Chumps Lab Studio ML sidecar."""

# Strict Offline Mode (CLS_OFFLINE=1) must be in place before any submodule loads: the gateway reads CLS_AI on import.
from cls_sidecar.offline import install as _install_offline_guard

_install_offline_guard()

from cls_sidecar.paths import configure_cache_env  # noqa: E402

# Runs before any submodule imports a model library, so downloads land on D:.
configure_cache_env()

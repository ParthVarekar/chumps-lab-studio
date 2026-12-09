"""Strict Offline Mode for the sidecar (CLS_OFFLINE=1): this process may talk only to this computer.

Installed from cls_sidecar/__init__.py, so it runs before any submodule (the gateway reads CLS_AI when it loads).
Enforced at the socket level: socket.socket.connect / connect_ex (which httpx, urllib, requests, ssl and asyncio
all end up calling) and socket.getaddrinfo. A non-loopback destination raises OfflineBlocked before any packet
leaves. It also forces the local model (CLS_AI=qwen) and stops model libraries from trying to download
(HF_HUB_OFFLINE etc.), so cached models load without a network round-trip.
Extra hosts (for example a model server on your LAN): CLS_OFFLINE_ALLOW=host1,host2.
"""

from __future__ import annotations

import ipaddress
import os
import socket

_ON = os.environ.get("CLS_OFFLINE", "").strip().lower() in ("1", "true", "yes", "on")
_EXTRA = {h.strip().lower() for h in os.environ.get("CLS_OFFLINE_ALLOW", "").split(",") if h.strip()}


class OfflineBlocked(ConnectionRefusedError):
    """Raised instead of connecting anywhere but this computer while Strict Offline Mode is on."""

    def __init__(self, what: str, host: object) -> None:
        super().__init__(f"Strict Offline Mode: blocked {what} to {host} (CLS_OFFLINE=1 allows only this computer)")


def is_local_host(host: object) -> bool:
    if host is None or host == "" or host == b"":
        return True
    h = host.decode() if isinstance(host, (bytes, bytearray)) else str(host)
    h = h.strip().strip("[]").lower()
    if h in ("localhost", "::", "0.0.0.0") or h.endswith(".localhost"):
        return True
    try:
        ip = ipaddress.ip_address(h.split("%")[0])
        return ip.is_loopback or ip.is_unspecified or (getattr(ip, "ipv4_mapped", None) is not None and ip.ipv4_mapped.is_loopback)
    except ValueError:
        return h in _EXTRA


def _check(sock: socket.socket, address: object) -> None:
    if sock.family in (socket.AF_INET, socket.AF_INET6) and isinstance(address, tuple) and not is_local_host(address[0]):
        raise OfflineBlocked("a connection", address[0])


def install() -> bool:
    """Install the guard if CLS_OFFLINE is on (idempotent). Returns whether it is active."""
    if not _ON:
        return False
    if getattr(socket, "_cls_offline", False):
        return True
    os.environ["CLS_AI"] = "qwen"
    for k in ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_DATASETS_OFFLINE"):
        os.environ[k] = "1"

    orig_connect, orig_connect_ex, orig_gai = socket.socket.connect, socket.socket.connect_ex, socket.getaddrinfo

    def connect(self: socket.socket, address: object) -> None:
        _check(self, address)
        return orig_connect(self, address)

    def connect_ex(self: socket.socket, address: object) -> int:
        _check(self, address)
        return orig_connect_ex(self, address)

    def getaddrinfo(host: object, *args: object, **kwargs: object):  # noqa: ANN202
        if not is_local_host(host):
            raise OfflineBlocked("a DNS lookup", host)
        return orig_gai(host, *args, **kwargs)

    socket.socket.connect = connect  # type: ignore[method-assign]
    socket.socket.connect_ex = connect_ex  # type: ignore[method-assign]
    socket.getaddrinfo = getaddrinfo  # type: ignore[assignment]
    socket._cls_offline = True  # type: ignore[attr-defined]
    return True


def active() -> bool:
    return bool(getattr(socket, "_cls_offline", False))

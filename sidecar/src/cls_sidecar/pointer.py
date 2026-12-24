"""Notes where the pointer is while the screen is being recorded: its way, its shape, clicks, and shortcuts.

The recording itself is made without the pointer; the editor draws a smooth one of its own along this way, zooms to where was
clicked, and shows the shortcuts that were pressed. Windows only, nothing to install.

What is typed is none of our business: a key is only looked at while Ctrl, Alt or the Windows key is held, or if it is a
function key. Nothing leaves this computer.

    python -m cls_sidecar.pointer <out.jsonl> --target screen:0:0 [--keys]

One JSON list per line, times in seconds since 1970 (the page that records uses the same clock):
    ["at", t, x, y, w, h]      the recorded place on the desktop, in real pixels; again when a window moves
    ["m", t, x, y, shape]      the pointer; shape is arrow, text, hand, size, other or none (hidden)
    ["d", t, button] ["u", t, button]     a button goes down, up: 1 left, 2 right, 3 middle
    ["k", t, "Ctrl+Shift+P"]   a shortcut
    ["z", t]                   the shortcut for zooming in at the pointer
It ends when its input closes or says "stop".
"""

from __future__ import annotations

import argparse
import ctypes
import json
import re
import sys
import threading
import time
from ctypes import wintypes

BEAT = 1 / 120
SHAPES = {32512: "arrow", 32513: "text", 32649: "hand", 32642: "size", 32643: "size", 32644: "size", 32645: "size", 32646: "size", 32650: "arrow", 32514: "arrow", 32515: "arrow"}
#: Keys that can be part of a shortcut, as they are written on the keys.
NAMES = {0x08: "Backspace", 0x09: "Tab", 0x0D: "Enter", 0x1B: "Esc", 0x20: "Space", 0x21: "PgUp", 0x22: "PgDn", 0x23: "End", 0x24: "Home", 0x25: "←", 0x26: "↑", 0x27: "→", 0x28: "↓", 0x2D: "Insert", 0x2E: "Delete",
         0xBB: "+", 0xBC: ",", 0xBD: "-", 0xBE: ".", 0xBF: "/", 0xC0: "`", **{c: chr(c) for c in (*range(0x30, 0x3A), *range(0x41, 0x5B))}, **{0x60 + n: str(n) for n in range(10)}}
FUNCTION = {0x6F + n: f"F{n}" for n in range(1, 13)}
CTRL, SHIFT, ALT, RIGHT_ALT, WIN = 0x11, 0x10, 0x12, 0xA5, (0x5B, 0x5C)


class CursorInfo(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.DWORD), ("flags", wintypes.DWORD), ("hCursor", wintypes.HANDLE), ("ptScreenPos", wintypes.POINT)]


class Desktop:
    """The few calls into Windows."""

    def __init__(self) -> None:
        self.user = ctypes.WinDLL("user32", use_last_error=True)
        self.dwm = ctypes.WinDLL("dwmapi")
        # Real pixels on every screen, whatever its scaling.
        try:
            self.user.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
        except (AttributeError, OSError):
            self.user.SetProcessDPIAware()
        self.user.LoadCursorW.restype = wintypes.HANDLE
        self.user.LoadCursorW.argtypes = [wintypes.HINSTANCE, ctypes.c_void_p]
        self.user.GetAsyncKeyState.restype = ctypes.c_short
        self.shapes = {self.user.LoadCursorW(None, ctypes.c_void_p(i)): name for i, name in SHAPES.items()}

    def pointer(self) -> tuple[int, int, str]:
        info = CursorInfo(cbSize=ctypes.sizeof(CursorInfo))
        if not self.user.GetCursorInfo(ctypes.byref(info)):
            p = wintypes.POINT()
            self.user.GetCursorPos(ctypes.byref(p))
            return p.x, p.y, "arrow"
        return info.ptScreenPos.x, info.ptScreenPos.y, self.shapes.get(info.hCursor, "other") if info.flags & 1 else "none"

    def key(self, code: int) -> tuple[bool, bool]:
        """Is it down now; was it pressed since the last look (a tap can be shorter than our beat)."""
        s = self.user.GetAsyncKeyState(code)
        return bool(s & 0x8000), bool(s & 1)

    def place(self, target: str) -> tuple[int, int, int, int] | None:
        """Where the recorded screen or window is. Chrome names them screen:<number>:0 and window:<handle>:0."""
        m = re.match(r"(screen|window):(-?\d+)", target)
        if not m:
            return None
        n = int(m[2])
        if m[1] == "window":
            r = wintypes.RECT()
            if self.dwm.DwmGetWindowAttribute(wintypes.HWND(n), 9, ctypes.byref(r), ctypes.sizeof(r)) != 0 and not self.user.GetWindowRect(wintypes.HWND(n), ctypes.byref(r)):
                return None
            return r.left, r.top, r.right - r.left, r.bottom - r.top
        return screens(self.user).get(n) or next(iter(screens(self.user).values()), None)


def screens(user: ctypes.WinDLL) -> dict[int, tuple[int, int, int, int]]:
    """The screens by the number Chrome gives them: their place in the list of display devices."""

    class Device(ctypes.Structure):
        _fields_ = [("cb", wintypes.DWORD), ("DeviceName", wintypes.WCHAR * 32), ("DeviceString", wintypes.WCHAR * 128), ("StateFlags", wintypes.DWORD), ("DeviceID", wintypes.WCHAR * 128), ("DeviceKey", wintypes.WCHAR * 128)]

    class Mode(ctypes.Structure):
        _fields_ = [("dmDeviceName", wintypes.WCHAR * 32), ("dmSpecVersion", wintypes.WORD), ("dmDriverVersion", wintypes.WORD), ("dmSize", wintypes.WORD), ("dmDriverExtra", wintypes.WORD), ("dmFields", wintypes.DWORD),
                    ("x", wintypes.LONG), ("y", wintypes.LONG), ("orientation", wintypes.DWORD), ("fixed", wintypes.DWORD), ("color", wintypes.SHORT), ("duplex", wintypes.SHORT), ("yres", wintypes.SHORT), ("tt", wintypes.SHORT), ("collate", wintypes.SHORT),
                    ("form", wintypes.WCHAR * 32), ("logpixels", wintypes.WORD), ("bits", wintypes.DWORD), ("w", wintypes.DWORD), ("h", wintypes.DWORD), ("flags", wintypes.DWORD), ("hz", wintypes.DWORD), ("rest", wintypes.DWORD * 8)]

    found: dict[int, tuple[int, int, int, int]] = {}
    for n in range(16):
        d = Device(cb=ctypes.sizeof(Device))
        if not user.EnumDisplayDevicesW(None, n, ctypes.byref(d), 0):
            break
        if d.StateFlags & 1:
            mode = Mode(dmSize=ctypes.sizeof(Mode))
            if user.EnumDisplaySettingsExW(d.DeviceName, -1, ctypes.byref(mode), 0):
                found[n] = (mode.x, mode.y, mode.w, mode.h)
    return found


def parse(shortcut: str) -> tuple[set[str], int] | None:
    """The keys to hold and the code of the one to press. None: not a shortcut this can watch."""
    *hold, press = [p.strip() for p in shortcut.split("+")] if shortcut.strip() else [""]
    code = next((c for c, n in {**NAMES, **FUNCTION}.items() if n == press.upper() or n == press), None)
    return (set(hold), code) if code and set(hold) <= {"Ctrl", "Alt", "Shift", "Win"} else None


def main() -> int:
    ap = argparse.ArgumentParser(description="Notes the way of the pointer, clicks and shortcuts while the screen is recorded.")
    ap.add_argument("out")
    ap.add_argument("--target", default="screen:0:0")
    ap.add_argument("--keys", action="store_true", help="also shortcuts")
    ap.add_argument("--zoom", default="", help="the shortcut that zooms, such as Ctrl+Shift+L")
    ap.add_argument("--seconds", type=float, default=0, help="stop by itself (for tests)")
    args = ap.parse_args()
    if sys.platform != "win32":
        print("[pointer] only on Windows", file=sys.stderr)
        return 2

    over = threading.Event()

    def ear() -> None:
        for line in sys.stdin:
            if line.strip() == "stop":
                break
        over.set()

    threading.Thread(target=ear, daemon=True).start()
    desktop, began = Desktop(), time.time()
    with open(args.out, "w", encoding="utf-8") as out:
        def note(*what: object) -> None:
            out.write(json.dumps(what, ensure_ascii=False, separators=(",", ":")) + "\n")

        last: tuple[int, int, str] | None = None
        place: tuple[int, int, int, int] | None = None
        buttons = {1: False, 2: False, 4: False}
        held: set[int] = set()
        zoom, zooming = parse(args.zoom), False
        looked = saved = 0.0
        for code in (*buttons, *NAMES, *FUNCTION):
            desktop.key(code)  # what was pressed before this does not count
        print("[pointer] ready", flush=True)
        while not over.is_set() and (not args.seconds or time.time() - began < args.seconds):
            t = time.time()
            if t - looked > 0.25:  # a window can be moved or resized
                looked = t
                now = desktop.place(args.target)
                if now and now != place:
                    place = now
                    note("at", round(t, 4), *place)
            p = desktop.pointer()
            if p != last:
                last = p
                note("m", round(t, 4), *p)
            for code, was in buttons.items():
                down, tapped = desktop.key(code)
                name = {1: 1, 2: 2, 4: 3}[code]
                if (down or tapped) and not was:
                    note("d", round(t, 4), name)
                if not down and (was or tapped):
                    note("u", round(t, 4), name)
                buttons[code] = down
            if zoom:
                hold = {n for n, k in (("Ctrl", CTRL), ("Alt", ALT), ("Shift", SHIFT)) if desktop.key(k)[0]} | ({"Win"} if any(desktop.key(k)[0] for k in WIN) else set())
                down, tapped = desktop.key(zoom[1])
                if (down or tapped) and hold == zoom[0] and not zooming:
                    note("z", round(t, 4))
                    print("[pointer] zoom", flush=True)
                zooming = down
            if args.keys:
                # The right Alt key writes characters such as @ and € on many keyboards: that is typing.
                strong = [n for n, k in (("Ctrl", CTRL), ("Alt", ALT)) if desktop.key(k)[0]] + (["Win"] if any(desktop.key(k)[0] for k in WIN) else [])
                look = ({**NAMES, **FUNCTION} if strong else FUNCTION) if not desktop.key(RIGHT_ALT)[0] else {}
                if desktop.key(SHIFT)[0] and strong:
                    strong.append("Shift")
                for code, name in look.items():
                    down, _ = desktop.key(code)
                    if down and code not in held and not (zoom and code == zoom[1] and set(strong) == zoom[0]):
                        note("k", round(t, 4), "+".join([*strong, name]))
                    (held.add if down else held.discard)(code)
                if not strong:
                    held.difference_update(NAMES)
            if t - saved > 1:
                saved = t
                out.flush()
            time.sleep(max(0.0, BEAT - (time.time() - t)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

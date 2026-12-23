"""What one rented machine does in the scout: say in seconds whether it can draw, and film Lattice only if told to.

Runs inside Modal, as a Function or as a Sandbox. It never talks to Modal itself: `python -m spawn_lattice_stream.box`
prints one JSON line when it starts, one with its answer, then waits for "go" on its input before it films.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
import time
from pathlib import Path

from spawn_lattice_stream.graphics import _find, ready, said

FILM_SECONDS = 240

# Opens every graphics device through EGL alone, with no Chrome and no screen. A crash here ends only this little program.
_EGL = """
import ctypes, sys
egl = ctypes.CDLL("libEGL.so.1")
find = egl.eglGetProcAddress; find.restype = ctypes.c_void_p; find.argtypes = [ctypes.c_char_p]
P, I = ctypes.c_void_p, ctypes.c_int
devices = ctypes.CFUNCTYPE(ctypes.c_uint, I, ctypes.POINTER(P), ctypes.POINTER(I))(find(b"eglQueryDevicesEXT"))
display = ctypes.CFUNCTYPE(P, ctypes.c_uint, P, P)(find(b"eglGetPlatformDisplayEXT"))
egl.eglInitialize.argtypes = [P, P, P]; egl.eglQueryString.argtypes = [P, I]; egl.eglQueryString.restype = ctypes.c_char_p
found, count = (P * 16)(), I()
devices(16, found, ctypes.byref(count))
for device in found[:count.value]:
    screen = display(0x313F, device, None)
    if screen and egl.eglInitialize(screen, None, None):
        print(egl.eglQueryString(screen, 0x3053).decode())
"""


def driver() -> dict:
    """Whether this machine has the graphics half of the driver, and whether it really opens the chip."""
    began = time.monotonic()
    name, _, version = said("nvidia-smi", "--query-gpu=name,driver_version", "--format=csv,noheader").partition(", ")
    found = ready()
    egl = "NVIDIA" in said(sys.executable, "-c", _EGL) if found["egl"] else False
    video = said("ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=1", "-c:v", "h264_nvenc", "-f", "null", "-")
    failed = [lines[-1] for lines in found["tried"].values() if lines]
    return {
        "device": name[:40], "driver": version[:20],
        "place": f"{os.environ.get('MODAL_CLOUD_PROVIDER', '?').replace('CLOUD_PROVIDER_', '')} {os.environ.get('MODAL_REGION', '?')}".lower(),
        "libraries": bool(_find("libGLX_nvidia.so.*") or _find("libEGL_nvidia.so.*")),
        "vulkan": bool(found["vulkan"]), "egl": egl, "video": not video,
        "draws": bool(found["vulkan"]) or egl,
        "why": "" if found["vulkan"] or not failed else failed[-1][:200],
        "seconds": round(time.monotonic() - began, 1),
    }


def age() -> float:
    """Seconds this machine had been up when it was asked, for the bill."""
    try:
        return round(float(Path("/proc/uptime").read_text().split()[0]), 1)
    except (OSError, ValueError, IndexError):
        return 0.0


def film(seen: dict, out: Path, token: str, chrome: str, attempt=None) -> dict:
    """Opens the real Lattice in the order most likely to work, and stops at the first clip."""
    from spawn_lattice_stream.probe import _try

    attempt = attempt or _try
    out.mkdir(parents=True, exist_ok=True)
    until, answer = time.monotonic() + FILM_SECONDS, {"lattice": "NOT_TRIED"}
    for way in (["webgpu", "webgl"] if seen["vulkan"] else []) + (["egl"] if seen["egl"] else []):
        left = until - time.monotonic()
        if left < 60:
            break
        try:
            found = asyncio.run(asyncio.wait_for(attempt(chrome, way, token), left))
        except Exception as error:
            answer = {"way": way, "lattice": type(error).__name__}
            continue
        for name, data in found.pop("files", {}).items():
            (out / f"{way}-{name}").write_bytes(data)
        answer = {"way": way, "lattice": found.get("lattice", "NO_CHROME"), **{
            k: found[k] for k in ("frames_a_second", "encode_speed", "sound", "load_seconds", "error") if k in found}}
        if answer["lattice"] == "UP":
            answer["clip"] = f"{way}-clip.mp4"
            break
    return answer


def main(out: str, chrome: str) -> None:
    def say(line: dict) -> None:
        print(json.dumps(line), flush=True)

    say({"up": age()})
    seen = driver()
    say(seen)
    if seen["draws"] and sys.stdin.readline().strip() == "go":
        say(film(seen, Path(out), os.environ.get("SPAWN_LATTICE_STREAM_SPAWN_TOKEN", ""), chrome))


if __name__ == "__main__":
    main(*sys.argv[1:3])

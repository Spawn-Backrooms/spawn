"""Finding the NVIDIA graphics driver on the rented machine, and pointing Chrome at it.

The host's driver is mounted into the machine. NVIDIA's tools leave out the graphics half unless the image asks
with NVIDIA_DRIVER_CAPABILITIES, and some hosts do not mount the small file that tells the Vulkan loader
where the driver is. So this looks at what is there, writes that file where it is missing, and keeps
the first one that really opens the chip.
"""

from __future__ import annotations

import glob
import json
import os
import platform
import re
import subprocess
from pathlib import Path

LIBRARIES = ("/usr/lib/x86_64-linux-gnu", "/usr/lib64", "/usr/lib", "/usr/local/lib")
MANIFESTS = ("/etc/vulkan/icd.d", "/usr/share/vulkan/icd.d")
EGL_MANIFEST = "/usr/share/glvnd/egl_vendor.d/10_nvidia.json"
# Either library holds the Vulkan driver. On some hosts only the second one opens without a screen.
DRIVERS = ("libGLX_nvidia.so.0", "libEGL_nvidia.so.0")
NOTHING = "/nonexistent/nvidia_icd.json"


def said(*args: str, env: dict | None = None) -> str:
    try:
        done = subprocess.run(args, capture_output=True, text=True, timeout=30, env={**os.environ, **(env or {})})
        return (done.stdout + done.stderr).strip()[-20000:]
    except (OSError, subprocess.TimeoutExpired) as error:
        return type(error).__name__


def _find(pattern: str) -> list[str]:
    return sorted({path for folder in LIBRARIES for path in glob.glob(f"{folder}/{pattern}")})


def _write(folder: Path, name: str, library: str, version: str | None) -> str:
    folder.mkdir(parents=True, exist_ok=True)
    driver = {"library_path": library, **({"api_version": version} if version else {})}
    path = folder / name
    path.write_text(json.dumps({"file_format_version": "1.0.0", "ICD": driver}))
    return str(path)


def ready(ask=said, folder: Path = Path("/tmp/spawn-graphics")) -> dict:
    """Points this process, and every Chrome it starts, at the NVIDIA driver. Says what it found.

    Mesa's software driver is on the machine too. It is never picked, because spawn.co refuses to draw with it.
    """
    mounted = [path for place in MANIFESTS for path in sorted(glob.glob(f"{place}/*nvidia*.json"))]
    choices = mounted + [_write(folder, f"{name.split('.')[0]}.json", name, "1.3.0") for name in DRIVERS if _find(name)]
    tried, works = {}, None
    for path in choices:
        answer = ask("vulkaninfo", "--summary", env={"VK_DRIVER_FILES": path, "VK_ICD_FILENAMES": path})
        tried[path] = re.findall(r"deviceName\s*=\s*(.+)", answer) or [line[-300:] for line in answer.splitlines() if line.strip()][-4:]
        if "DRIVER_ID_NVIDIA_PROPRIETARY" in answer:
            works = path
            break
    os.environ["VK_DRIVER_FILES"] = os.environ["VK_ICD_FILENAMES"] = works or NOTHING
    egl = None
    if _find("libEGL_nvidia.so.0"):
        egl = EGL_MANIFEST if Path(EGL_MANIFEST).exists() else _write(folder, "egl.json", "libEGL_nvidia.so.0", None)
        os.environ["__EGL_VENDOR_LIBRARY_FILENAMES"] = egl
    return {"vulkan": works, "egl": egl, "tried": tried}


def with_screen(display: str, ask=said, folder: Path = Path("/tmp/spawn-graphics")) -> dict[str, str]:
    """The Vulkan driver file that opens the chip while this screen is there. One of NVIDIA's two libraries talks to the
    screen first and can fail on one that is not NVIDIA's own."""
    now = os.environ.get("VK_DRIVER_FILES")
    if now in (None, NOTHING):
        return {}
    for path in dict.fromkeys([now, *(_write(folder, f"{name.split('.')[0]}.json", name, "1.3.0") for name in DRIVERS if _find(name))]):
        env = {"VK_DRIVER_FILES": path, "VK_ICD_FILENAMES": path}
        if "DRIVER_ID_NVIDIA_PROPRIETARY" in ask("vulkaninfo", "--summary", env={**env, "DISPLAY": display}):
            return env
    return {}


def inventory(ask=said) -> dict:
    """What the host gave this machine. For a report, so a failed check explains itself."""
    libraries = [path for name in ("libnvidia-*.so.*", "libGLX_nvidia.so.*", "libEGL_nvidia.so.*", "libcuda.so.*") for path in _find(name)]
    manifests = {}
    for path in [path for place in (*MANIFESTS, str(Path(EGL_MANIFEST).parent)) for path in sorted(glob.glob(f"{place}/*.json"))]:
        try:
            manifests[path] = json.loads(Path(path).read_text())["ICD"]["library_path"]
        except (OSError, ValueError, KeyError, TypeError) as error:
            manifests[path] = type(error).__name__
    return {
        "capabilities": os.environ.get("NVIDIA_DRIVER_CAPABILITIES", "not set"),
        "libraries": sorted({Path(path).name for path in libraries}),
        "manifests": manifests,
        "devices": sorted(glob.glob("/dev/nvidia*") + glob.glob("/dev/dri/*")),
        "missing": {name: re.findall(r"(\S+) => not found", ask("ldd", _find(name)[0])) if _find(name) else "not mounted" for name in DRIVERS},
        "kernel": platform.release(),
    }

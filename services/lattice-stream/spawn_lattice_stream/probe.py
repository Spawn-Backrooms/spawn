"""What can be learned about a rented machine without Chrome, and about a Chrome that does not answer.

Every question has its own time limit, because a broken graphics driver often hangs instead of failing. A program that
hangs is asked where it hangs before it is killed.
"""

from __future__ import annotations

import glob
import os
import re
import shutil
import time
from pathlib import Path

from spawn_lattice_stream.graphics import DRIVERS, LIBRARIES, _find, _write, installer, inventory, ready, said, stuck

# The parts of NVIDIA's driver that draw. A host can mount the driver and leave some of these out.
DRAWING_PARTS = ("libnvidia-glcore", "libnvidia-eglcore", "libnvidia-tls", "libnvidia-glsi", "libnvidia-glvkspirv", "libnvidia-gpucomp")
GPUCOMP_SINCE = 535
# Blurs five moving pictures on the chip and brings them back as 8 by 4 grey dots.
DRAW = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-init_hw_device", "vulkan=v:0", "-filter_hw_device", "v", "-f", "lavfi",
        "-i", "testsrc2=s=640x360:r=10", "-frames:v", "5", "-vf",
        "format=yuv420p,hwupload,avgblur_vulkan=sizeX=3,hwdownload,format=yuv420p,scale=8:4,format=gray,format=rgb24", "-f", "framemd5", "-"]
LIMIT = 15


def version() -> str:
    found = re.search(r"^\d+(\.\d+){1,2}$", said("nvidia-smi", "--query-gpu=driver_version", "--format=csv,noheader"), re.M)
    return found[0] if found else ""


def missing(driver: str) -> list[str]:
    major = int(driver.split(".")[0] or 0) if driver else 0
    return [name for name in DRAWING_PARTS if not _find(f"{name}.so.*") and (name != "libnvidia-gpucomp" or major >= GPUCOMP_SINCE)]


def repair(driver: str, parts: list[str]) -> str:
    """Takes the parts that the host left out from NVIDIA's own installer of the same version."""
    try:
        opened = installer(driver)
        put = [shutil.copy(opened / f"{name}.so.{driver}", LIBRARIES[0]) for name in parts if (opened / f"{name}.so.{driver}").exists()]
    except OSError as error:
        return f"could not add {', '.join(parts)}: {error}"
    said("ldconfig")
    return f"added {', '.join(Path(path).name for path in put) or 'nothing'}, from NVIDIA's installer"


def _timed(*args: str, env: dict | None = None) -> tuple[str, str]:
    began = time.monotonic()
    answer = said(*args, env=env, limit=LIMIT)
    return answer, f"{time.monotonic() - began:.1f} s"


def about(driver: str) -> str:
    """The machine and the parts of the driver, as plain lines."""
    found, space = inventory(), os.statvfs("/dev/shm") if Path("/dev/shm").exists() else None
    memory = re.search(r"MemAvailable:\s*(\d+)", Path("/proc/meminfo").read_text())
    kernel = Path("/proc/driver/nvidia/version")
    suffixes = sorted({match[1] for name in found["libraries"] if (match := re.search(r"\.so\.(\d{3}\.[\d.]+)$", name))})
    return "\n".join([
        said("nvidia-smi", "--query-gpu=name,driver_version,vbios_version,display_active,compute_mode,memory.used,memory.total", "--format=csv,noheader")[:300],
        f"driver of the host's kernel: {kernel.read_text().splitlines()[0][:160] if kernel.exists() else 'not shown'}",
        f"driver libraries here: {', '.join(suffixes) or 'none'}{'  (NOT THE SAME VERSION)' if driver and set(suffixes) - {driver} else ''}",
        f"drawing parts left out: {', '.join(missing(driver)) or 'none'}",
        f"libraries that do not load: {found['missing']}",
        f"driver files: {found['manifests']}",
        f"devices: {' '.join(found['devices'])}",
        f"shared memory: {space.f_blocks * space.f_frsize // 2**20 if space else 0} MB, free memory: {int(memory[1]) // 1024 if memory else '?'} MB, "
        f"processors: {os.cpu_count()}, kernel {found['kernel']}, asked for: {found['capabilities']}",
        "all: " + " ".join(name.replace("libnvidia-", "") for name in found["libraries"]),
    ])


def vulkan(screens: dict[str, dict]) -> str:
    """Opens the chip through each of NVIDIA's two libraries, with each kind of screen, and has it draw."""
    lines = []
    for library in DRIVERS:
        if not _find(library):
            lines.append(f"{library}: not mounted")
            continue
        path = _write(Path("/tmp/spawn-graphics"), f"{library.split('.')[0]}.json", library, "1.3.0")
        for name, more in screens.items():
            env = {"VK_DRIVER_FILES": path, "VK_ICD_FILENAMES": path, **more}
            answer, took = _timed("vulkaninfo", "--summary", env=env)
            lines.append(f"{library}, {name}: {_opened(answer)} ({took})")
            if "NVIDIA_PROPRIETARY" in answer:
                lines.append(f"  drawing: {draws(env)}")
    return "\n".join(lines)


def _opened(answer: str) -> str:
    names, info = re.findall(r"deviceName\s*=\s*(.+)", answer), re.findall(r"driverInfo\s*=\s*(.+)", answer)
    return f"opens {', '.join(names)}, driver {', '.join(info)}" if names else "FAILS " + _short(answer, 1500)


def draws(env: dict | None = None) -> str:
    answer, took = _timed(*DRAW, env=env)
    pictures = re.findall(r"^0,.*,\s*([0-9a-f]{32})$", answer, re.M)
    return f"draws, {len(set(pictures))} different pictures ({took})" if len(set(pictures)) > 1 else f"FAILS ({took}) {_short(answer, 1500)}"


def opengl(screens: dict[str, dict]) -> str:
    lines = []
    for name, more in screens.items():
        answer, took = _timed(shutil.which("eglinfo") or "eglinfo.x86_64-linux-gnu", "-B", env=more)
        kept = [line.strip() for line in answer.splitlines() if re.search(r"platform|renderer|error|failed|Timeout|^ *#", line, re.I)]
        lines.append(f"{name} ({took}): " + ("; ".join(dict.fromkeys(kept)) or "no answer")[:1500])
    return "\n".join(lines)


def cube(env: dict) -> str:
    """Whether the driver can show anything on the virtual screen by itself. Chrome is told not to need that."""
    answer, took = _timed("vkcube", "--c", "30", env=env)
    return f"{took}: {_short(answer, 600) or 'showed 30 pictures'}"


def _short(words: str, most: int) -> str:
    return "\n".join(line[:240] for line in words.splitlines() if line.strip())[-most:]


def children(parent: int) -> dict[int, str]:
    """Every program that this one started, with what kind of Chrome process it is."""
    family, found = {}, {}
    for path in glob.glob("/proc/[0-9]*/stat"):
        try:
            number, words = int(path.split("/")[2]), Path(path).read_text().rsplit(")", 1)[1].split()
            family.setdefault(int(words[1]), []).append(number)
        except (OSError, IndexError, ValueError):
            continue
    waiting = [parent]
    while waiting:
        for number in family.get(waiting.pop(), []):
            waiting.append(number)
            try:
                words = Path(f"/proc/{number}/cmdline").read_bytes().replace(b"\0", b" ").decode(errors="replace")
            except OSError:
                continue
            kind = re.search(r"--type=([\w-]+)", words)
            found[number] = kind[1] if kind else words[:40]
    return found


def graphics_process(parent: int) -> str:
    """Where Chrome's graphics process is right now, and which driver it loaded."""
    found = [number for number, kind in children(parent).items() if kind == "gpu-process"]
    if not found:
        return "Chrome has no graphics process: it ended, or never started"
    lines = []
    for number in found:
        try:
            maps = Path(f"/proc/{number}/maps").read_text()
        except OSError:
            maps = ""
        loaded = sorted({Path(line.split()[-1]).name for line in maps.splitlines() if re.search(r"nvidia|vulkan|libEGL|libGLES|lvp|swiftshader", line, re.I)})
        lines += [f"graphics process {number}, loaded: {' '.join(loaded) or 'nothing'}", stuck(number)]
    return "\n".join(lines)


__all__ = ["about", "children", "cube", "draws", "graphics_process", "missing", "opengl", "ready", "repair", "version", "vulkan"]

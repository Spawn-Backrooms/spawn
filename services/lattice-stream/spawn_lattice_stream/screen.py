"""A screen for Chrome to draw on.

Chrome without a screen draws WebGPU on the chip but leaves its canvas out of every picture of the page. So Chrome gets
a screen: a virtual one in memory, or, where that is not enough, a real X server on the graphics card with no monitor.
"""

from __future__ import annotations

import asyncio
import contextlib
import ctypes
import os
import re
import shutil
import signal
import tempfile
from pathlib import Path

from spawn_lattice_stream.graphics import installer, said

MODULES = Path("/usr/lib/xorg/modules")
MADE = Path("/opt/nvidia-screen")


class ScreenError(RuntimeError):
    pass


def bus_id(hexadecimal: str) -> str:
    """00000000:0A:00.0, as nvidia-smi says it, to PCI:10@0:0:0, as X wants it."""
    found = re.fullmatch(r"([0-9A-F]+):([0-9A-F]+):([0-9A-F]+)\.([0-9A-F]+)", hexadecimal.strip(), re.I)
    if not found:
        raise ScreenError("no graphics card was named")
    domain, bus, device, function = (int(part, 16) for part in found.groups())
    return f"PCI:{bus}@{domain}:{device}:{function}"


def card_config(bus: str, width: int, height: int, modules: list[str]) -> str:
    paths = "\n".join(f'  ModulePath "{path}"' for path in modules)
    return f"""Section "ServerFlags"
  Option "AutoAddGPU" "false"
  Option "AutoAddDevices" "false"
  Option "BlankTime" "0"
EndSection
Section "Files"
{paths}
EndSection
Section "ServerLayout"
  Identifier "layout"
  Screen "screen"
EndSection
Section "Device"
  Identifier "card"
  Driver "nvidia"
  BusID "{bus}"
  Option "AllowEmptyInitialConfiguration" "true"
  Option "HardDPMS" "false"
EndSection
Section "Screen"
  Identifier "screen"
  Device "card"
  DefaultDepth 24
  SubSection "Display"
    Depth 24
    Virtual {width} {height}
  EndSubSection
EndSection
"""


def driver_modules(ask=said) -> list[str]:
    """Where X finds NVIDIA's half of itself. Most hosts leave it out, so it is taken from NVIDIA's own installer of the same version."""
    if (MODULES / "drivers/nvidia_drv.so").exists():
        return [str(MODULES)]
    if (MADE / "extensions/libglxserver_nvidia.so").exists():
        return [str(MADE), str(MODULES)]
    version = (ask("nvidia-smi", "--query-gpu=driver_version", "--format=csv,noheader").splitlines() or [""])[0].strip()
    try:
        opened = installer(version)
        for name, place in (("nvidia_drv.so", "drivers/nvidia_drv.so"), (f"libglxserver_nvidia.so.{version}", "extensions/libglxserver_nvidia.so")):
            (MADE / place).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(opened / name, MADE / place)
    except OSError as error:
        raise ScreenError(str(error)) from None
    return [str(MADE), str(MODULES)]


def furnish(display: str) -> None:
    """Makes the one name that Chrome expects from a desktop.

    When a recording of a tab starts, Chrome looks through all windows for WM_STATE. A window manager normally creates that
    name. Without one Chrome asks for a property with no name, X answers BadAtom, and Xlib then ends the whole Chrome.
    With `-noreset` X keeps the name when this connection closes.
    """
    x = ctypes.CDLL("libX11.so.6")
    x.XOpenDisplay.restype, x.XOpenDisplay.argtypes = ctypes.c_void_p, [ctypes.c_char_p]
    x.XInternAtom.restype, x.XInternAtom.argtypes = ctypes.c_ulong, [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int]
    x.XCloseDisplay.argtypes = [ctypes.c_void_p]
    opened = x.XOpenDisplay(display.encode())
    if not opened:
        raise ScreenError(f"{display} does not answer")
    made = x.XInternAtom(opened, b"WM_STATE", 0)
    x.XCloseDisplay(opened)
    if not made:
        raise ScreenError("WM_STATE could not be made")


@contextlib.asynccontextmanager
async def screen(kind: str | None, width: int, height: int):
    """Yields what Chrome needs in its environment. `kind` is None, "virtual" or "card"."""
    if kind is None:
        yield {}
        return
    width, height = width + 64, height + 200  # the window has a frame of its own
    folder = tempfile.mkdtemp(prefix="spawn-screen-")
    said_log = open(Path(folder, "x.log"), "wb")
    if kind == "virtual":
        command = ["Xvfb", "-noreset", "-screen", "0", f"{width}x{height}x24"]
    else:
        modules = await asyncio.to_thread(driver_modules)
        bus = bus_id(said("nvidia-smi", "--query-gpu=pci.bus_id", "--format=csv,noheader").splitlines()[0])
        config = Path(folder, "xorg.conf")
        config.write_text(card_config(bus, width, height, modules))
        with contextlib.suppress(OSError):
            os.symlink("/dev/ptmx", "/dev/tty7")  # a container has no terminal, and X insists on one
        command = ["Xorg", "vt7", "-noreset", "-novtswitch", "-sharevts", "-config", str(config), "-logfile", str(Path(folder, "xorg.log"))]
    reading, writing = os.pipe()
    process = await asyncio.create_subprocess_exec(
        *command, "-displayfd", str(writing), "-nolisten", "tcp", stdin=asyncio.subprocess.DEVNULL, stdout=said_log, stderr=said_log,
        pass_fds=[writing], start_new_session=True)
    os.close(writing)
    try:
        number = await asyncio.wait_for(asyncio.to_thread(os.read, reading, 16), 25)
        if not number.strip():
            raise ScreenError(_why(folder))
        display = f":{number.decode().strip()}"
        await asyncio.to_thread(furnish, display)
        yield {"DISPLAY": display}
    except TimeoutError:
        raise ScreenError(f"X did not start. {_why(folder)}") from None
    finally:
        if process.returncode is None:
            await end(process)
        os.close(reading)
        said_log.close()
        shutil.rmtree(folder, ignore_errors=True)


async def end(process) -> None:
    """Kills it with all that it started. One that hangs inside a driver may not even die, and is left behind."""
    with contextlib.suppress(ProcessLookupError):
        os.killpg(process.pid, signal.SIGKILL)
    with contextlib.suppress(TimeoutError):
        await asyncio.wait_for(process.wait(), 5)


def _why(folder: str) -> str:
    lines = [line for name in ("xorg.log", "x.log") if Path(folder, name).exists() for line in Path(folder, name).read_text(errors="replace").splitlines()]
    return " ".join([line.strip() for line in lines if "(EE)" in line and "unknown." not in line] or lines[-4:])[:400]

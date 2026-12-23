"""One short paid check of the rented machine: which graphics setting draws Lattice, how fast, with what sound."""

from __future__ import annotations

import asyncio
import json
import re
import subprocess
import tempfile
import time
from pathlib import Path

from spawn_lattice_stream.chrome import GRAPHICS, Chrome, ChromeError
from spawn_lattice_stream.encoder import frame
from spawn_lattice_stream.game import CONSTELLATION, RAIL, GameError, Lattice
from spawn_lattice_stream.policy import FPS, SIZES

RECORD_SECONDS = 20

_CHIP = """(async () => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
  const adapter = navigator.gpu && await navigator.gpu.requestAdapter();
  const compat = navigator.gpu && await navigator.gpu.requestAdapter({ featureLevel: 'compatibility' });
  const say = a => a ? [a.info.vendor, a.info.architecture, a.info.description, a.info.isFallbackAdapter ? 'software' : 'chip'].filter(Boolean).join(' ') : null;
  return { webgl2: gl ? gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : null, webgpu: say(adapter), webgpuCompatible: say(compat) };
})()"""


def _said(*args: str) -> str:
    try:
        done = subprocess.run(args, capture_output=True, text=True, timeout=30)
        return (done.stdout + done.stderr).strip()[-4000:]
    except (OSError, subprocess.TimeoutExpired) as error:
        return f"{type(error).__name__}"


def _hardware_encoder() -> str:
    said = _said("ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=1",
                 "-c:v", "h264_nvenc", "-f", "null", "-")
    return said or "works"


async def _try(chrome_path: str, graphics: str, token: str) -> dict:
    width, height, kbps = SIZES["1080p"]
    found: dict = {}
    files: dict[str, bytes] = {}
    try:
        async with Chrome(chrome_path, graphics, width, height, FPS, RAIL) as chrome:
            found["chip"] = await chrome.run(chrome.game, _CHIP)
            if not token:
                return {**found, "files": files}
            began = time.monotonic()
            try:
                game = Lattice(chrome, token)
                await game.show(CONSTELLATION)
                found["lattice"], found["stream_mode"] = "UP", game.streaming
            except GameError as error:
                found["lattice"] = error.code
                if error.code != "NO_CONSTELLATION":  # then the game is up all the same, and worth measuring
                    files["page.png"] = await chrome.picture()
                    return {**found, "files": files}
            found["load_seconds"] = round(time.monotonic() - began, 1)
            await asyncio.sleep(5)
            media, clip = await chrome.record(20_000_000), bytearray()
            until = time.monotonic() + RECORD_SECONDS
            while time.monotonic() < until:
                try:
                    clip += await asyncio.wait_for(media.get(), 2)
                except TimeoutError:
                    pass
            files["page.png"] = await chrome.picture()
    except ChromeError as error:
        return {**found, "error": str(error), "files": files}
    with tempfile.TemporaryDirectory() as folder:
        source, out = Path(folder, "clip.webm"), Path(folder, "clip.mp4")
        source.write_bytes(clip)
        found["frames_a_second"] = _frame_rate(source)
        began = time.monotonic()
        _said("ffmpeg", "-loglevel", "error", "-i", str(source), "-vf", f"fps={FPS},{frame(width, height, RAIL)}", "-c:v", "libx264", "-preset", "veryfast",
              "-b:v", f"{kbps}k", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", str(out))
        # Above 1 the machine keeps up while live.
        found["encode_speed"] = round(RECORD_SECONDS / (time.monotonic() - began), 2)
        found["sound"] = next((line.split("]")[-1].strip() for line in _said(
            "ffmpeg", "-hide_banner", "-i", str(source), "-vn", "-af", "volumedetect", "-f", "null", "-",
        ).splitlines() if "mean_volume" in line), "none")
        if out.exists():
            files["clip.mp4"] = out.read_bytes()
    return {**found, "files": files}


def _frame_rate(path: Path) -> float:
    """Distinct pictures a second. A repeated picture does not count, so a slow game cannot hide."""
    said = _said("ffmpeg", "-loglevel", "quiet", "-nostats", "-progress", "pipe:1", "-i", str(path), "-an",
                 "-vf", "mpdecimate=hi=64:lo=32:frac=0.01", "-fps_mode", "passthrough", "-f", "null", "-")
    frames = re.findall(r"^frame=(\d+)$", said, re.M)
    return round(int(frames[-1]) / RECORD_SECONDS, 1) if frames else 0.0


async def check(chrome_path: str, token: str) -> dict:
    result = {
        "machine": _said("nvidia-smi", "--query-gpu=name,driver_version", "--format=csv,noheader"),
        "vulkan": [line.strip() for line in _said("vulkaninfo", "--summary").splitlines() if "deviceName" in line],
        "hardware_encoder": _hardware_encoder(),
        "tries": {},
    }
    for graphics in [name for name in GRAPHICS if name != "software"]:
        result["tries"][graphics] = await _try(chrome_path, graphics, token)
    return result


def save(result: dict, out: str) -> None:
    folder = Path(out)
    folder.mkdir(parents=True, exist_ok=True)
    for graphics, found in result["tries"].items():
        for name, data in found.pop("files").items():
            Path(folder, f"{graphics}-{name}").write_bytes(data)
    text = json.dumps(result, indent=2)
    Path(folder, "probe.json").write_text(text + "\n")
    print(text)
    print(f"✓ saved in {folder}/")

"""One short paid check of the rented machine: which graphics setting draws Lattice, how fast, with what sound."""

from __future__ import annotations

import asyncio
import json
import re
import tempfile
import time
from pathlib import Path

from spawn_lattice_stream.chrome import Chrome, ChromeError
from spawn_lattice_stream.encoder import frame
from spawn_lattice_stream.game import CONSTELLATION, RAIL, GameError, Lattice
from spawn_lattice_stream.graphics import inventory, ready, said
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


def _hardware_encoder() -> str:
    answer = said("ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=1",
                  "-c:v", "h264_nvenc", "-f", "null", "-")
    return "works" if not answer else answer.splitlines()[0][-200:]


async def _try(chrome_path: str, graphics: str, token: str) -> dict:
    width, height, kbps = SIZES["1080p"]
    found: dict = {}
    files: dict[str, bytes] = {}
    try:
        async with Chrome(chrome_path, graphics, width, height, FPS, RAIL, log=True) as chrome:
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
                    files["gpu.txt"] = (await chrome.graphics()).encode()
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
        said("ffmpeg", "-loglevel", "error", "-i", str(source), "-vf", f"fps={FPS},{frame(width, height, RAIL)}", "-c:v", "libx264", "-preset", "veryfast",
             "-b:v", f"{kbps}k", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", str(out))
        # Above 1 the machine keeps up while live.
        found["encode_speed"] = round(RECORD_SECONDS / (time.monotonic() - began), 2)
        found["sound"] = next((line.split("]")[-1].strip() for line in said(
            "ffmpeg", "-hide_banner", "-i", str(source), "-vn", "-af", "volumedetect", "-f", "null", "-",
        ).splitlines() if "mean_volume" in line), "none")
        if out.exists():
            files["clip.mp4"] = out.read_bytes()
    return {**found, "files": files}


def _frame_rate(path: Path) -> float:
    """Distinct pictures a second. A repeated picture does not count, so a slow game cannot hide."""
    answer = said("ffmpeg", "-loglevel", "quiet", "-nostats", "-progress", "pipe:1", "-i", str(path), "-an",
                  "-vf", "mpdecimate=hi=64:lo=32:frac=0.01", "-fps_mode", "passthrough", "-f", "null", "-")
    frames = re.findall(r"^frame=(\d+)$", answer, re.M)
    return round(int(frames[-1]) / RECORD_SECONDS, 1) if frames else 0.0


async def check(chrome_path: str, token: str) -> dict:
    driver = ready()
    result = {
        "machine": said("nvidia-smi", "--query-gpu=name,driver_version", "--format=csv,noheader"),
        "driver": driver, "host": inventory(), "hardware_encoder": _hardware_encoder(), "tries": {},
    }
    ways = ["webgl", "webgpu"] if driver["vulkan"] else []
    for graphics in ways:
        result["tries"][graphics] = await _try(chrome_path, graphics, token)
    if driver["egl"] and not best(result):
        result["tries"]["egl"] = await _try(chrome_path, "egl", token)
    return result


def best(result: dict) -> str | None:
    """The setting that drew Lattice with the most distinct pictures a second."""
    drew = {name: found.get("frames_a_second", 0) for name, found in result["tries"].items() if found.get("lattice") == "UP"}
    return max(drew, key=drew.get) if drew else None


def save(result: dict, out: str) -> None:
    folder = Path(out)
    folder.mkdir(parents=True, exist_ok=True)
    for graphics, found in result["tries"].items():
        for name, data in found.pop("files", {}).items():
            Path(folder, f"{graphics}-{name}").write_bytes(data)
    text = json.dumps(result, indent=2)
    Path(folder, "probe.json").write_text(text + "\n")
    print(text)
    print(f"✓ saved in {folder}/")

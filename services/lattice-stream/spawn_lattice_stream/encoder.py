"""FFmpeg: the recording in, one steady H.264 and AAC stream out."""

from __future__ import annotations

import asyncio
import contextlib
import time
from collections import deque

from spawn_lattice_stream.policy import SOUND_KBPS

KEYFRAME_SECONDS = 3  # what X asks for
STUCK_SECONDS = 45


def command(target: str, width: int, height: int, fps: int, kbps: int, side: int = 0) -> list[str]:
    """`side` is the part of the recording to cut off on the left and on the right."""
    # One output only. With a second one, FFmpeg outlives a lost connection and nobody notices.
    return [
        "ffmpeg", "-hide_banner", "-loglevel", "warning", "-nostats", "-progress", "pipe:1", "-stats_period", "1",
        "-fflags", "+genpts", "-f", "webm", "-i", "pipe:0", "-map", "0:v:0", "-map", "0:a:0",
        "-vf", f"fps={fps},{frame(width, height, side)}", "-af", "aresample=async=1000:first_pts=0", *shape(fps, kbps), target,
    ]


def shape(fps: int, kbps: int) -> list[str]:
    """How everything on air is made. `splice` can join two pieces only because both were made exactly like this."""
    keyframes = str(fps * KEYFRAME_SECONDS)
    return [
        "-pix_fmt", "yuv420p", "-color_range", "tv", "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "high", "-level", "4.1", "-bf", "0",
        "-b:v", f"{kbps}k", "-minrate", f"{kbps}k", "-maxrate", f"{kbps}k", "-bufsize", f"{kbps * 2}k",
        "-x264-params", "nal-hrd=cbr:force-cfr=1", "-g", keyframes, "-keyint_min", keyframes, "-sc_threshold", "0",
        "-c:a", "aac", "-b:a", f"{SOUND_KBPS}k", "-ar", "48000", "-ac", "2",
        "-f", "mpegts", "-muxdelay", "0", "-muxpreload", "0", "-flush_packets", "1",
    ]


def frame(width: int, height: int, side: int) -> str:
    return f"scale={width + 2 * side}:{height}" + (f",crop={width}:{height}" if side else "")


class Encoder:
    """One FFmpeg run. When it ends or gets stuck, the streamer makes a new one."""

    def __init__(self, target: str, width: int, height: int, fps: int, kbps: int, side: int = 0):
        self.target = target
        self.args = command(target, width, height, fps, kbps, side)
        self.log: deque[str] = deque(maxlen=20)
        self.behind = False
        self.sent = 0
        self._moved = time.monotonic()
        self._process = None
        self._tasks: list[asyncio.Task] = []

    async def start(self, media: asyncio.Queue) -> None:
        pipe = asyncio.subprocess.PIPE
        self._moved = time.monotonic()
        self._process = await asyncio.create_subprocess_exec(*self.args, stdin=pipe, stdout=pipe, stderr=pipe)
        self._tasks = [asyncio.create_task(job) for job in (self._feed(media), self._count(), self._listen())]

    @property
    def running(self) -> bool:
        return self._process is not None and self._process.returncode is None

    @property
    def sending(self) -> bool:
        """True while the picture goes out."""
        return self.running and self.sent > 0 and time.monotonic() - self._moved < 10

    @property
    def broken(self) -> str | None:
        """Why this run has to be replaced, or None."""
        if not self.running:
            return "; ".join(list(self.log)[-3:]) or "FFmpeg ended"
        if self.behind:
            return "it fell behind"
        if time.monotonic() - self._moved > STUCK_SECONDS:
            return "nothing went through"
        return None

    async def _feed(self, media: asyncio.Queue) -> None:
        with contextlib.suppress(BrokenPipeError, ConnectionResetError):
            while True:
                chunk = await media.get()
                # 200 ms a chunk: this far behind, the stream would never catch up by itself.
                self.behind = self.behind or media.qsize() > 100
                self._process.stdin.write(chunk)
                await self._process.stdin.drain()

    async def _count(self) -> None:
        async for line in self._process.stdout:
            name, _, value = line.decode(errors="replace").strip().partition("=")
            if name == "total_size" and value.isdigit() and int(value) > self.sent:
                self.sent, self._moved = int(value), time.monotonic()

    async def _listen(self) -> None:
        async for line in self._process.stderr:
            self.log.append(line.decode(errors="replace").strip()[:300])

    async def stop(self) -> None:
        for task in self._tasks:
            task.cancel()
        if self.running:
            # Closing the input lets FFmpeg finish. A stuck one is killed.
            with contextlib.suppress(Exception):
                self._process.stdin.close()
            try:
                await asyncio.wait_for(self._process.wait(), 3)
            except TimeoutError:
                self._process.kill()
                await self._process.wait()

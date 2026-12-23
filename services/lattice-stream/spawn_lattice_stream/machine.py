"""What runs on the rented machine: checks the driver, opens Lattice, and sends the picture to the relay.

The machine belongs to a stranger. It gets no account token, no stream key and no Vast.ai key of ours. It holds one
key of its own that works only while it is the machine in use, and asks the relay for a one-use login link when
Chrome has to sign in.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

import websockets

from spawn_lattice_stream.broadcast import Broadcast
from spawn_lattice_stream.chrome import Chrome, ChromeError
from spawn_lattice_stream.game import SIDE, GameError, Lattice, is_spawn
from spawn_lattice_stream.graphics import inventory, ready, said
from spawn_lattice_stream.policy import FPS, SIZE
from spawn_lattice_stream.splice import PACKET

ASK_SECONDS = 15
# The hub is down that long only when nobody is watching over this machine any more.
ALONE_SECONDS = 1200
SLOW_RECONNECTS = 4  # each time FFmpeg fell behind. More than this within ten minutes means the machine is too slow
_CHIP = """(async () => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
  const adapter = navigator.gpu && await navigator.gpu.requestAdapter().catch(() => null);
  return `${gl ? gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : ''} / ${adapter ? adapter.info.vendor : ''}`;
})()"""


class Line:
    """The machine's connection to the relay, or to both relays while one part of the stream follows another."""

    def __init__(self, hub: str, key: str):
        self.hub, self.key = hub, key
        self.stop, self.heard = False, time.monotonic()
        self.port, self.latest = 0, {}
        self._feeds: dict[str, asyncio.Task] = {}
        self._open: dict[str, tuple] = {}
        self._waiting: dict[int, asyncio.Future] = {}
        self._asked, self._now = 0, asyncio.Event()

    async def __aenter__(self) -> "Line":
        self._server = await asyncio.start_server(self._take, "127.0.0.1", 0, limit=1 << 22)
        self.port = self._server.sockets[0].getsockname()[1]
        self._asking = asyncio.create_task(self._ask())
        return self

    async def __aexit__(self, *_exc) -> None:
        for task in (self._asking, *self._feeds.values()):
            task.cancel()
        self._server.close()

    async def _ask(self) -> None:
        refused = 0
        while True:
            try:
                answer = await asyncio.to_thread(self._what_now)
                self.heard, refused = time.monotonic(), 0
                self.stop = self.stop or answer["stop"]
                for address in answer["feeds"]:
                    if address not in self._feeds:
                        self._feeds[address] = asyncio.create_task(self._feed(address))
                for address in set(self._feeds) - set(answer["feeds"]):
                    self._feeds.pop(address).cancel()
            except PermissionError:
                refused += 1  # another machine has taken over
                self.stop = self.stop or refused >= 3
            except (OSError, ValueError, KeyError):
                self.stop = self.stop or time.monotonic() - self.heard > ALONE_SECONDS
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self._now.wait(), ASK_SECONDS if self._feeds and not refused else 3)
            self._now.clear()

    def _what_now(self) -> dict:
        request = urllib.request.Request(f"{self.hub}/v1/machine", headers={"authorization": f"Bearer {self.key}", "user-agent": "spawn-lattice-stream"})
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return json.loads(response.read(65536))
        except urllib.error.HTTPError as error:
            raise (PermissionError if error.code == 401 else OSError)() from None

    async def _feed(self, address: str) -> None:
        while True:
            with contextlib.suppress(OSError, TimeoutError, websockets.WebSocketException):
                async with websockets.connect(address, additional_headers={"Authorization": f"Bearer {self.key}"}, max_size=65536, ping_timeout=20) as socket:
                    queue: asyncio.Queue = asyncio.Queue(maxsize=600)
                    self._open[address] = (socket, queue)
                    if self.latest:
                        await socket.send(json.dumps(self.latest))
                    sending = asyncio.create_task(self._send(socket, queue))
                    try:
                        async for message in socket:
                            self._answered(json.loads(message))
                    finally:
                        sending.cancel()
                        self._open.pop(address, None)
            self._now.set()  # a line that ended may mean that the stream did
            await asyncio.sleep(2)

    async def _send(self, socket, queue) -> None:
        with contextlib.suppress(websockets.ConnectionClosed):
            while True:
                await socket.send(await queue.get())

    async def _take(self, reader, writer) -> None:
        """What FFmpeg makes, in whole packets."""
        with contextlib.suppress(asyncio.IncompleteReadError, ConnectionError):
            while True:
                chunk = await reader.readexactly(PACKET * 7 * 10)
                for _socket, queue in list(self._open.values()):
                    if queue.full():  # the line is too slow. A clean gap is better than falling further behind
                        while not queue.empty():
                            queue.get_nowait()
                    queue.put_nowait(chunk)
        writer.close()

    def say(self, word: dict) -> None:
        self.latest = {**self.latest, **word}
        for _socket, queue in list(self._open.values()):
            if not queue.full():
                queue.put_nowait(json.dumps(word))

    def _answered(self, message: dict) -> None:
        waiting = self._waiting.pop(message.get("login"), None)
        if waiting and not waiting.done():
            waiting.set_result(message)

    async def login(self) -> str:
        """A one-use link that signs Chrome in. The relay holds the account; this machine never sees its token."""
        for _ in range(20):
            if self._open:
                self._asked += 1
                self._waiting[self._asked] = answer = asyncio.get_running_loop().create_future()
                next(iter(self._open.values()))[1].put_nowait(json.dumps({"login": self._asked}))
                with contextlib.suppress(TimeoutError):
                    message = await asyncio.wait_for(answer, 40)
                    if not is_spawn(message.get("url")):
                        raise GameError(message.get("error") or "LOGIN_LINK_FAILED")
                    return message["url"]
            await asyncio.sleep(2)
        raise GameError("LOGIN_LINK_FAILED")


def motion(before: bytes | None, now: bytes) -> float:
    """How much the picture changed, 0 to 255 a dot."""
    return sum(abs(a - b) for a, b in zip(before, now, strict=True)) / len(now) if before else 0.0


async def chips(chrome_path: str, driver: dict) -> dict[str, str]:
    """Which settings reach an NVIDIA chip, and what each one found."""
    found = {}
    for graphics in (["webgpu", "webgl"] if driver["vulkan"] else []) + (["egl"] if driver["egl"] else []):
        try:
            async with Chrome(chrome_path, graphics, 1280, 720, FPS) as chrome:
                found[graphics] = await chrome.run(chrome.game, _CHIP, timeout=40)
        except ChromeError as error:
            found[graphics] = str(error)
    return found


async def run(line: Line, chrome_path: str, until: float, ways: list[str] | None = None, make_game=Lattice, **options) -> str:
    """Returns why it ended."""
    if ways is None:
        line.say({"state": "checking the driver"})
        driver = await asyncio.to_thread(ready)
        found = await chips(chrome_path, driver)
        ways = [name for name, chip in found.items() if re.search("nvidia|geforce|rtx", chip, re.I)]
        card = await asyncio.to_thread(said, "nvidia-smi", "--query-gpu=name,driver_version", "--format=csv,noheader")
        line.say({"card": card[:120], "chips": found, "libraries": len(inventory()["libraries"])})
        if not ways:
            return "NO_DRIVER"
    before: bytes | None = None
    slow: list[float] = []

    def seen(look: bytes) -> None:
        nonlocal before
        line.say({"motion": round(motion(before, look), 2)})
        before = look

    def beat(word: dict) -> None:
        if word["reconnects"] > len(slow):
            slow.append(time.monotonic())
        line.say(word)

    def stopped() -> bool:
        return line.stop or len([at for at in slow if time.monotonic() - at < 600]) > SLOW_RECONNECTS

    reason = "NO_GRAPHICS"
    for graphics in ways:
        reason = await Broadcast(
            open_chrome=lambda way=graphics: Chrome(chrome_path, way, *SIZE[:2], FPS, SIDE),
            open_game=lambda chrome: make_game(chrome, line.login, arrived=lambda place: line.say({"place": place})),
            target=f"tcp://127.0.0.1:{line.port}", size=SIZE, fps=FPS, side=SIDE, seconds_left=lambda: until - time.time(),
            beat=beat, stopped=stopped, seen=seen, **options,
        ).run()
        if reason != "NO_GRAPHICS":
            break
    return "TOO_SLOW" if reason == "STOPPED" and not line.stop else reason


async def main() -> int:
    hub, key = os.environ.pop("SPAWN_LATTICE_HUB"), os.environ.pop("SPAWN_LATTICE_KEY")
    until = float(os.environ.pop("SPAWN_LATTICE_UNTIL"))
    async with Line(hub, key) as line:
        try:
            reason = await run(line, sys.argv[1], until)
        except Exception as error:
            print(f"failed: {type(error).__name__}: {str(error)[:500]}", flush=True)
            reason = "MACHINE_FAILED"
        print(reason, flush=True)
        if reason not in ("STOPPED", "TIME_UP"):
            line.say({"state": "failed", "failed": reason})
            await asyncio.sleep(20)  # so that the relay hears it, and deletes this machine
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))

"""What runs on the rented machine: checks the driver, opens Lattice, and sends the picture to the relay.

The machine belongs to a stranger. It gets no account token, no stream key and no Vast.ai key of ours. It holds one
key of its own that works only while it is the machine in use, and asks the relay for a way in when Chrome has to sign
in: the sign-in that an earlier machine made, or else a one-use login link.

A private check first asks the graphics driver itself, without Chrome. Then it tries one way of drawing after the other,
each in a Chrome of its own with a time limit, until one shows the real game, and films that. All it learns goes into
one report, sent again after every step.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import functools
import json
import os
import re
import sys
import time
import traceback
import urllib.error
import urllib.request

import websockets

from spawn_lattice_stream import probe, ways
from spawn_lattice_stream.broadcast import DRAWING, Broadcast
from spawn_lattice_stream.chrome import Chrome, tidy
from spawn_lattice_stream.game import SIDE, GameError, Lattice, is_spawn
from spawn_lattice_stream.graphics import inventory, ready, said
from spawn_lattice_stream.policy import CHECK_FILM_SECONDS, CLUB_SHARE, FPS, SIZE
from spawn_lattice_stream.report import Report
from spawn_lattice_stream.screen import ScreenError, screen
from spawn_lattice_stream.splice import PACKET

ASK_SECONDS = 15
BEAT_SECONDS = 10  # it says that it is alive that often, however long a step takes
# The hub is down that long only when nobody is watching over this machine any more.
ALONE_SECONDS = 1200
SLOW_RECONNECTS = 4  # each time FFmpeg fell behind. More than this within ten minutes means the machine is too slow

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
        self.job: dict = {}  # what the hub said last
        self.files: dict[str, str] = {}
        self.report = Report(lambda words: self.keep("report.txt", words.encode()))

    async def __aenter__(self) -> "Line":
        self._server = await asyncio.start_server(self._take, "127.0.0.1", 0, limit=1 << 22)
        self.port = self._server.sockets[0].getsockname()[1]
        self._asking, self._beating = asyncio.create_task(self._ask()), asyncio.create_task(self._beat())
        return self

    async def __aexit__(self, *_exc) -> None:
        for task in (self._asking, self._beating, *self._feeds.values()):
            task.cancel()
        self._server.close()

    async def _beat(self) -> None:
        while True:
            await asyncio.sleep(BEAT_SECONDS)
            for _socket, queue in list(self._open.values()):
                if not queue.full():
                    queue.put_nowait(json.dumps({"alive": True}))

    async def _ask(self) -> None:
        refused = 0
        while True:
            try:
                answer = await asyncio.to_thread(self._what_now)
                self.heard, refused, self.job = time.monotonic(), 0, answer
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
                    for word in (self.latest, *({"file": name, "data": data} for name, data in self.files.items())):
                        if word:
                            await socket.send(json.dumps(word))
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

    def keep(self, name: str, data: bytes) -> None:
        """A picture or a report for the person who runs this. The relay keeps it. The name says which machine it came from."""
        name = f"m{self.job.get('machine', 1)}-{name}"
        self.files[name] = base64.b64encode(data[:300_000]).decode()
        for _socket, queue in list(self._open.values()):
            if not queue.full():
                queue.put_nowait(json.dumps({"file": name, "data": self.files[name]}))

    def _answered(self, message: dict) -> None:
        waiting = self._waiting.pop(message.get("login"), None)
        if waiting and not waiting.done():
            waiting.set_result(message)

    async def login(self, fresh: bool = False) -> dict:
        """A way in for Chrome: an earlier sign-in, or a one-use link. The relay holds the account; this machine never sees its token."""
        for _ in range(20):
            if self._open:
                self._asked += 1
                self._waiting[self._asked] = answer = asyncio.get_running_loop().create_future()
                next(iter(self._open.values()))[1].put_nowait(json.dumps({"login": self._asked, "fresh": fresh}))
                with contextlib.suppress(TimeoutError):
                    message = await asyncio.wait_for(answer, 40)
                    if message.get("cookies"):
                        return {"cookies": message["cookies"]}
                    if not is_spawn(message.get("url")):
                        raise GameError(message.get("error") or "LOGIN_LINK_FAILED")
                    return {"url": message["url"]}
            await asyncio.sleep(2)
        raise GameError("LOGIN_LINK_FAILED")

    def signed(self, cookies: list[dict]) -> None:
        """Hands a sign-in that worked back to the relay, for the machine that may follow this one."""
        for _socket, queue in list(self._open.values()):
            if cookies and not queue.full():
                queue.put_nowait(json.dumps({"signed": cookies}))


def motion(before: bytes | None, now: bytes) -> float:
    """How much the picture changed, 0 to 255 a dot."""
    return sum(abs(a - b) for a, b in zip(before, now, strict=True)) / len(now) if before else 0.0


async def examine(line: Line) -> None:
    """All that this machine's driver can say without Chrome."""
    report, driver = line.report, await asyncio.to_thread(probe.version)
    report.add("Machine and driver", await asyncio.to_thread(probe.about, driver))
    if lost := await asyncio.to_thread(probe.missing, driver):
        line.say({"state": "adding what the host left out of the driver"})
        report.add("Repair", await asyncio.to_thread(probe.repair, driver, lost))
    async with contextlib.AsyncExitStack() as stack:
        screens: dict[str, dict] = {"no screen": {"DISPLAY": ""}}
        line.say({"state": "asking the driver itself"})
        try:
            screens["virtual screen"] = await stack.enter_async_context(screen("virtual", *SIZE[:2]))
        except (ScreenError, OSError) as error:
            report.add("Virtual screen", f"did not start: {error}")
        report.add("Vulkan without Chrome", await asyncio.to_thread(probe.vulkan, screens))
        report.add("OpenGL without Chrome", await asyncio.to_thread(probe.opengl, screens))
        await asyncio.to_thread(ready)
        if len(screens) > 1:
            report.add("Showing something on the virtual screen", await asyncio.to_thread(probe.cube, screens["virtual screen"]))


async def run(line: Line, chrome_path: str, until: float, names: list[str] | None = None, make_game=Lattice, film_seconds: float = CHECK_FILM_SECONDS,
              card: dict | None = None, **options) -> str:
    """Returns why it ended. `names` and `card` replace what is tried in tests."""
    for _ in range(30):  # the hub says whether this is a check, and which way a check found
        if line.job:
            break
        await asyncio.sleep(1)
    check, tried, report, about = bool(line.job.get("check")), {}, line.report, {}

    def told(name: str, found: dict) -> None:
        tried[name] = {**tried.get(name, {}), **found}
        print(f"{name}: {found}", flush=True)
        line.say({"tried": tried})
        report.add("Ways to draw", "\n".join(f"{way}: {json.dumps(what)}" for way, what in tried.items()))
        if found.get("problem") and (words := about.get(f"trouble-{name}.txt") or about.get(f"card-{name}.txt")):
            report.add(f"Chrome, {name}", words.decode()[:7000])

    def keep(name: str, data: bytes) -> None:
        line.keep(name, data)
        about[name] = data

    line.say({"state": "checking the driver"})
    if names is None:
        version = await asyncio.to_thread(said, "nvidia-smi", "--query-gpu=name,driver_version", "--format=csv,noheader")
        line.say({"card": version[:120], "libraries": len(inventory()["libraries"])})
        if check:
            await examine(line)
        driver = await asyncio.to_thread(ready)
        report.add("The driver file Chrome gets", json.dumps(driver, indent=1))
        if not driver["vulkan"] and not driver["egl"]:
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

    been: list[str] = []

    def arrived(place: str) -> None:
        been.append(place)
        line.say({"place": place, "been": been[-12:]})

    reason, profile = "NO_WAY_TO_DRAW", ways.fresh_profile()
    line.say({"state": "trying ways to draw"})
    async for way in ways.find(chrome_path, (*SIZE[:2], FPS), keep, told, line.job.get("way"), names, **(card or {})):
        async def verified(chrome: Chrome, problem: str | None, way=way) -> None:
            told(way, {"lattice": problem or "SHOWN", "lattice_pictures": round(await chrome.pace(3), 1)})
            line.keep(f"lattice-{way}.jpg", await chrome.frame())
            if problem:
                words = await chrome.graphics()
                line.keep(f"lattice-{way}.txt", words.encode())
                report.add(f"Lattice, {way}", f"{problem}\n{words}")
            else:
                line.say({"way": way})

        line.say({"state": "opening the game"})
        reason = await Broadcast(
            open_chrome=lambda way=way: Chrome(chrome_path, way, *SIZE[:2], FPS, SIDE, profile, functools.partial(report.add, f"Chrome with the game, {way}")),
            open_game=lambda chrome: make_game(chrome, line.login, arrived=arrived, signed=line.signed, club_share=line.job.get("club_share", CLUB_SHARE)),
            target=f"tcp://127.0.0.1:{line.port}", size=SIZE, fps=FPS, side=SIDE, seconds_left=lambda: until - time.time(),
            beat=beat, stopped=stopped, seen=seen, verified=verified, enough=film_seconds if check else None, **options,
        ).run()
        if reason not in DRAWING | {"NO_GRAPHICS", "CHROME_ENDED"}:
            break
        line.say({"state": "trying ways to draw"})
    if names is None and not any(found.get("chip") and not found["problem"] for found in tried.values()):
        # The same Chrome on the same screen without the card. If that fails too, another card would change nothing.
        told("software-screen", found := await ways.try_way(chrome_path, "software-screen", (*SIZE[:2], FPS), keep, chip=re.compile("swiftshader")))
        if (found["problem"] or "").startswith("DID_NOT_RUN"):
            return "SETUP_BROKEN"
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
            line.report.add("This package's own error", tidy(traceback.format_exc()))
        print(reason, flush=True)
        line.report.add("End", reason)
        if reason not in ("STOPPED", "TIME_UP"):
            line.say({"state": "done"} if reason == "ENOUGH" else {"state": "failed", "failed": reason})
            await asyncio.sleep(20)  # so that the relay hears it, and deletes this machine
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))

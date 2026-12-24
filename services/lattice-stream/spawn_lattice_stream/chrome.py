"""One Chrome, driven over its DevTools socket, that shows a tab and records it.

The picture and the sound both come from Chrome's own tab capture. Lattice draws with WebGPU, and Chrome without a
screen leaves a WebGPU canvas out of that picture, although it does draw it. See `screen`.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import itertools
import json
import os
import re
import shutil
import tempfile
from collections import deque
from http import HTTPStatus
from pathlib import Path
from typing import NamedTuple

import websockets
from websockets.asyncio.server import serve

from spawn_lattice_stream import probe
from spawn_lattice_stream.graphics import with_screen
from spawn_lattice_stream.screen import ScreenError, end, screen

RECORDER = Path(__file__).with_name("capture.html")
TESTCARD = Path(__file__).with_name("testcard.html")
SOURCE_TITLE = "spawn-stream-source"
SOURCE_PAGE = f"<!doctype html><title>{SOURCE_TITLE}</title><body style='background:#05070a'>"

BASE_FLAGS = [
    "--no-sandbox",  # the container is the sandbox, and Chrome's own needs privileges it lacks
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-dev-shm-usage",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--hide-scrollbars",
    "--autoplay-policy=no-user-gesture-required",
    f"--auto-select-tab-capture-source-by-title={SOURCE_TITLE}",
    "--remote-debugging-port=0",
]

_GPU = ["--use-angle=vulkan", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--enable-unsafe-webgpu",
        "--enable-dawn-features=allow_unsafe_apis,disable_adapter_blocklist"]
_VULKAN = "--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan"
_SOFT = ["--enable-features=Vulkan", "--use-angle=vulkan", "--use-vulkan=swiftshader", "--use-webgpu-adapter=swiftshader",
         "--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--disable-vulkan-surface"]


class Way(NamedTuple):
    screen: str | None  # None, "virtual" or "card"
    flags: list[str]
    software: bool = False  # draws with the software chip that comes with Chrome, whatever driver the machine has


# The ways to run Chrome so that it draws on the graphics chip and the drawing ends up in the picture.
WAYS = {
    # A virtual screen. Chrome puts the page together on the chip and copies the result to the screen, because NVIDIA's
    # driver cannot show anything on a virtual screen itself.
    "screen": Way("virtual", [*_GPU, _VULKAN, "--disable-vulkan-surface"]),
    # No X at all, in case the trouble is there. Without a screen Chrome puts the page together on the chip only while it may use Vulkan's own surface.
    # With `--disable-vulkan-surface` it does that in software and leaves the WebGPU canvas out, as on 23 December 2026.
    "headless": Way(None, [*_GPU, "--enable-features=Vulkan"]),
    # The driver shows the picture on the virtual screen itself. NVIDIA's did that for vkcube on three cards.
    "screen-surface": Way("virtual", [*_GPU, _VULKAN]),
    "screen-plain": Way("virtual", [*_GPU, "--enable-features=Vulkan", "--disable-vulkan-surface"]),
    # A real X server on the card, with no monitor. The driver shows everything itself, as on a desktop.
    "card": Way("card", [*_GPU, _VULKAN]),
}
# No chip. For this package's own tests, and to tell a bad card from a bad setup. spawn.co refuses to draw this way.
TEST_WAYS = {
    "software": Way(None, ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]),
    "software-screen": Way("virtual", _SOFT, True),
    "software-no-screen": Way(None, _SOFT, True),
    "software-headless": Way(None, [flag for flag in _SOFT if flag != "--disable-vulkan-surface"], True),
}


# Lines in Chrome's log that every container gets and that say nothing.
_NOISE = re.compile(r"dbus|StackChildLayer|google_apis|gcm|PulseAudio|alsa|icc profile|idle_linux|DevTools listening", re.I)


class ChromeError(RuntimeError):
    pass


def tidy(words: str) -> str:
    """Without what follows a web address, which can hold a sign-in, and without anything that looks like a token."""
    return re.sub(r"\b(sak_\w+|eyJ[\w.-]+)", "(hidden)", re.sub(r"([a-z]+://[^\s?#\"')]+)[?#][^\s\"')]*", r"\1", words))


class Chrome:
    def __init__(self, binary: str, way: str, width: int, height: int, fps: int, side: int = 0, profile: Path | None = None, explain=None):
        """`side` is how much of the page to leave out of the picture on the left and on the right. A `profile` folder is
        kept, so that the next Chrome does not have to fetch the whole game again. When Chrome fails, `explain` is given
        a text that says where it hangs or how it ended, before it is closed."""
        self.explain, self.step = explain, "starting"
        self.binary, self.way, self.kept = binary, {**WAYS, **TEST_WAYS}[way], profile
        self.width, self.height, self.fps, self.side = width + 2 * side, height, fps, side
        self.port = 0
        self.notes: deque[str] = deque(maxlen=80)  # what the pages complained about
        self.media: asyncio.Queue[bytes] | None = None
        self._ids = itertools.count(1)
        self._waiting: dict[int, asyncio.Future] = {}
        self._process = self._socket = self._server = self._reader = self._log = None
        self._profile = ""
        self._stack = contextlib.AsyncExitStack()

    async def __aenter__(self) -> "Chrome":
        try:
            await self._open()
        except BaseException as error:
            await self._leave(error)
            raise
        return self

    async def __aexit__(self, _kind, error, _trace) -> None:
        await self._leave(error)

    async def _leave(self, error: BaseException | None) -> None:
        try:
            if self.explain and isinstance(error, (ChromeError, TimeoutError, asyncio.CancelledError)):
                with contextlib.suppress(TimeoutError, OSError):
                    self.explain(await asyncio.wait_for(self.trouble(error), 45))
        finally:
            await self._close()

    # ---- start and stop

    async def _open(self) -> None:
        self._server = await serve(self._receive, "127.0.0.1", 0, process_request=self._page, max_size=None)
        self.port = self._server.sockets[0].getsockname()[1]
        try:
            shown = await self._stack.enter_async_context(screen(self.way.screen, self.width, self.height))
            if self.way.software:
                chip = str(Path(self.binary).with_name("vk_swiftshader_icd.json"))
                shown = {**shown, "VK_DRIVER_FILES": chip, "VK_ICD_FILENAMES": chip}
            elif shown:
                self.step = "asking the driver about the screen"
                shown |= await asyncio.to_thread(with_screen, shown["DISPLAY"])
        except (ScreenError, OSError) as error:
            raise ChromeError(f"no screen: {error}") from error
        self._profile = str(self.kept) if self.kept else tempfile.mkdtemp(prefix="spawn-stream-")
        address = Path(self._profile, "DevToolsActivePort")
        for left in (address, *Path(self._profile).glob("Singleton*")):  # by a Chrome that was killed
            left.unlink(missing_ok=True)
        self._log = open(Path(self._profile, "said.log"), "wb")
        self._process = await asyncio.create_subprocess_exec(
            self.binary, *BASE_FLAGS, *(["--ozone-platform=x11", "--window-position=0,0"] if self.way.screen else ["--headless=new"]), *self.way.flags,
            *(["--enable-logging=stderr"] if self.explain else []),
            f"--user-data-dir={self._profile}", f"--window-size={self.width},{self.height}", "about:blank",
            stdout=asyncio.subprocess.DEVNULL, stderr=self._log, start_new_session=True, env={**os.environ, **shown},
        )
        self.step = "starting Chrome"
        for _ in range(300):
            if self._process.returncode is not None:
                raise ChromeError(f"Chrome ended while starting, code {self._process.returncode}")
            lines = address.read_text().split() if address.exists() else []
            if len(lines) == 2:
                break
            await asyncio.sleep(0.1)
        else:
            raise ChromeError("Chrome did not start")
        self._socket = await websockets.connect(f"ws://127.0.0.1:{lines[0]}{lines[1]}", max_size=None)
        self._reader = asyncio.create_task(self._read())
        self.game = await self._window(f"http://127.0.0.1:{self.port}/source")
        await self._listen(self.game)
        self.recorder = await self._window(f"http://127.0.0.1:{self.port}/recorder")
        # The capture starts on our own page, by its title. The game opens in the same tab later.
        self.captured = await self.run(self.recorder, f"begin({json.dumps(self._shape())})", gesture=True)

    async def _close(self) -> None:
        if self._reader:
            self._reader.cancel()
        if self._socket:
            with contextlib.suppress(Exception):
                await asyncio.wait_for(self._socket.close(), 3)
        if self._process and self._process.returncode is None:
            await end(self._process)
        if self._server:
            self._server.close()
        if self._log:
            self._log.close()
        if self._profile and not self.kept:
            shutil.rmtree(self._profile, ignore_errors=True)
        await self._stack.aclose()

    def _shape(self) -> dict:
        return {"width": self.width, "height": self.height, "fps": self.fps, "side": self.side}

    @property
    def alive(self) -> bool:
        return bool(self._process and self._process.returncode is None and self._reader and not self._reader.done())

    # ---- the local server: two pages, and the recording coming back

    def _page(self, connection, request):
        pages = {"/source": SOURCE_PAGE, "/recorder": RECORDER.read_text("utf-8"), "/testcard": TESTCARD.read_text("utf-8")}
        if request.path == "/media":
            return None
        body = pages.get(request.path)
        if body is None:
            return connection.respond(HTTPStatus.NOT_FOUND, "")
        response = connection.respond(HTTPStatus.OK, body)
        del response.headers["Content-Type"]
        response.headers["Content-Type"] = "text/html; charset=utf-8"
        return response

    async def _receive(self, connection) -> None:
        queue = self.media
        try:
            async for chunk in connection:
                if queue is not None and isinstance(chunk, bytes):
                    await queue.put(chunk)
        except websockets.ConnectionClosed:
            pass  # a new recording, or Chrome ending, cuts the old one off

    # ---- DevTools

    async def _read(self) -> None:
        try:
            with contextlib.suppress(websockets.ConnectionClosed):
                await self._answers()
        finally:  # nobody will answer any more, so nobody waits for the rest of their time
            for waiting in self._waiting.values():
                if not waiting.done():
                    waiting.set_exception(ConnectionError())

    async def _answers(self) -> None:
        async for raw in self._socket:
            message = json.loads(raw)
            if "method" in message:
                self._note(message)
                continue
            waiting = self._waiting.pop(message.get("id"), None)
            if waiting and not waiting.done():
                if "error" in message:
                    waiting.set_exception(ChromeError(message["error"].get("message", "DevTools error")))
                else:
                    waiting.set_result(message.get("result", {}))

    def _note(self, message: dict) -> None:
        """Keeps errors of the pages, the frames inside them included. A frame of another site is a session of its own."""
        told, method = message.get("params", {}), message["method"]
        if method == "Target.attachedToTarget":
            asyncio.ensure_future(self._listen(told["sessionId"]))
        elif method == "Runtime.exceptionThrown":
            detail = told["exceptionDetails"]
            self._say(detail.get("exception", {}).get("description") or detail.get("text"))
        elif method == "Runtime.consoleAPICalled" and told["type"] in ("error", "warning"):
            self._say(" ".join(str(one.get("value") or one.get("description") or "") for one in told["args"]))
        elif method == "Log.entryAdded" and told["entry"]["level"] in ("error", "warning"):
            self._say(f"{told['entry']['text']} {told['entry'].get('url', '')}")

    def _say(self, words) -> None:
        self.notes.append(tidy(str(words))[:300])

    async def _listen(self, session: str) -> None:
        with contextlib.suppress(ChromeError):
            for method in ("Runtime.enable", "Log.enable"):
                await self.send(method, session=session, timeout=10)
            await self.send("Target.setAutoAttach", {"autoAttach": True, "waitForDebuggerOnStart": False, "flatten": True}, session, timeout=10)

    async def send(self, method: str, params: dict | None = None, session: str | None = None, timeout: float = 30) -> dict:
        number = next(self._ids)
        self._waiting[number] = future = asyncio.get_running_loop().create_future()
        message = {"id": number, "method": method, "params": params or {}}
        called = re.match(r"\w+(?=\()", str((params or {}).get("expression", "")))
        self.step = f"{called[0]}() in the page" if called else method
        step = self.step
        if session:
            message["sessionId"] = session
        try:
            await self._socket.send(json.dumps(message))
            return await asyncio.wait_for(future, timeout)
        except TimeoutError as error:
            raise ChromeError(f"no answer in {timeout:g} s at {step}") from error
        except (ConnectionError, websockets.ConnectionClosed) as error:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self._process.wait(), 3)
            code = self._process.returncode
            raise ChromeError(f"Chrome {'cut the line' if code is None else f'ended, code {code},'} at {step}") from error
        finally:
            self._waiting.pop(number, None)

    async def _window(self, url: str) -> str:
        target = await self.send("Target.createTarget", {
            "url": url, "newWindow": True, "width": self.width, "height": self.height,
        })
        attached = await self.send("Target.attachToTarget", {"targetId": target["targetId"], "flatten": True})
        session = attached["sessionId"]
        await self.send("Page.enable", session=session)
        await self.send("Emulation.setDeviceMetricsOverride", {
            "width": self.width, "height": self.height, "deviceScaleFactor": 1, "mobile": False,
        }, session)
        await self.send("Emulation.setFocusEmulationEnabled", {"enabled": True}, session)
        for _ in range(100):
            if await self.run(session, "document.readyState === 'complete' && location.href !== 'about:blank'"):
                return session
            await asyncio.sleep(0.05)
        raise ChromeError("a local page did not open")

    async def run(self, session: str, expression: str, gesture: bool = False, timeout: float = 30):
        answer = await self.send("Runtime.evaluate", {
            "expression": expression, "awaitPromise": True, "returnByValue": True, "userGesture": gesture,
        }, session, timeout)
        if "exceptionDetails" in answer:
            detail = answer["exceptionDetails"]
            raise ChromeError(str(detail.get("exception", {}).get("description") or detail.get("text"))[:300])
        return answer["result"].get("value")

    # ---- what the streamer asks for

    async def open(self, url: str) -> None:
        answer = await self.send("Page.navigate", {"url": url}, self.game, timeout=60)
        if answer.get("errorText"):
            raise ChromeError(f"the page did not open: {answer['errorText']}")

    async def press(self, key: str, seconds: float = 0) -> None:
        """One key, held for that long, sent to whichever frame has the focus."""
        named = {"Escape": 27, "ArrowLeft": 37, "ArrowRight": 39}
        stroke = {"key": key, "code": key, "windowsVirtualKeyCode": named[key]} if key in named else {
            "key": key, "code": f"Key{key.upper()}", "windowsVirtualKeyCode": ord(key.upper())}
        await self.send("Input.dispatchKeyEvent", {"type": "rawKeyDown", **stroke}, self.game)
        try:
            await asyncio.sleep(seconds)
        finally:
            await self.send("Input.dispatchKeyEvent", {"type": "keyUp", **stroke}, self.game)

    def logged(self, most: int = 45) -> str:
        """What Chrome wrote, without the lines that every container gets."""
        log = Path(self._profile, "said.log")
        if not self._profile or not log.exists():
            return "nothing"
        lines = [tidy(re.sub(r"^\[\d+:\d+:\d+/", "[", line))[:260] for line in log.read_text(errors="replace").splitlines() if line.strip() and not _NOISE.search(line)]
        lines = [line for at, line in enumerate(lines) if not at or line[16:] != lines[at - 1][16:]]
        return "\n".join([*lines[:most // 2], "[...]", *lines[-most // 2:]] if len(lines) > most else lines) or "nothing"

    async def trouble(self, error: BaseException) -> str:
        """Why this Chrome failed, asked while it is still there: where it stopped, whether it runs, where its graphics
        process hangs, and what it wrote."""
        code = self._process and self._process.returncode
        lines = [f"stopped at: {self.step}", f"error: {type(error).__name__} {tidy(str(error))[:200]}",
                 f"Chrome: {'was not started' if not self._process else 'still runs' if code is None else f'ended with code {code}'}"]
        if self._process and code is None:
            lines.append(await asyncio.to_thread(probe.graphics_process, self._process.pid))
            try:
                about = (await self.send("SystemInfo.getInfo", timeout=6))["gpu"]
                lines.append(tidy(json.dumps({"devices": about.get("devices"), "status": about.get("featureStatus"), "problems": about.get("driverBugWorkarounds")}))[:2500])
            except (ChromeError, KeyError) as again:
                lines.append(f"Chrome's own report about the chip: {again}")
        return "\n".join([*lines, "Chrome's log:", self.logged()])

    async def graphics(self) -> str:
        """Why Chrome does or does not draw on the chip: what it logged, then its own chrome://gpu page. Leaves the game."""
        logged = self.logged(60)
        await self.open("chrome://gpu")
        page = ""
        for _ in range(20):
            await asyncio.sleep(0.5)
            page = await self.run(self.game, "document.querySelector('info-view')?.shadowRoot?.textContent || ''")
            if "Graphics Feature Status" in page and "GL_RENDERER" in page:
                break
        page = page[max(0, page.find("Graphics Feature Status")):]
        return "\n".join(["# What the pages complained about", *self.notes, "", "# What Chrome said", logged, "", "# chrome://gpu", re.sub(r"\n\s*\n+", "\n", page)[:60000]])

    async def cookies(self, origin: str) -> list[dict]:
        """The sign-in that this Chrome holds at that site."""
        found = (await self.send("Network.getCookies", {"urls": [f"{origin}/"]}, self.game))["cookies"]
        keep = ("name", "value", "domain", "path", "expires", "httpOnly", "secure", "sameSite")
        return [{name: one[name] for name in keep if name in one and not (name == "expires" and one[name] < 0)} for one in found]

    async def take_cookies(self, cookies: list[dict]) -> None:
        await self.send("Network.setCookies", {"cookies": cookies}, self.game)

    async def record(self, bitrate: int) -> asyncio.Queue:
        """A new recording from its first byte. The one before it ends."""
        self.media = asyncio.Queue(maxsize=300)
        await self.run(self.recorder, f"record({json.dumps({'port': self.port, 'videoBitrate': bitrate})})")
        return self.media

    async def look(self) -> bytes:
        """What is being recorded right now, as 64 by 36 grey dots."""
        return base64.b64decode(await self.run(self.recorder, "look()"))

    async def frame(self) -> bytes:
        """The same, as a small JPEG."""
        return base64.b64decode(await self.run(self.recorder, "frame()"))

    async def pace(self, seconds: float = 4) -> float:
        """How many new pictures a second the recording gets."""
        before = await self.run(self.recorder, "pictures")
        await asyncio.sleep(seconds)
        return (await self.run(self.recorder, "pictures") - before) / seconds

    async def picture(self) -> bytes:
        return base64.b64decode((await self.send("Page.captureScreenshot", {"format": "png"}, self.game))["data"])

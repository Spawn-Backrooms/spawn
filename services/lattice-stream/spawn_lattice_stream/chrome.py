"""One headless Chrome, driven over its DevTools socket, that shows a tab and records it.

Headless Chrome has no screen to grab, and the NVIDIA driver cannot present to a virtual one, so the
picture and the sound both come from Chrome's own tab capture.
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
import signal
import tempfile
from http import HTTPStatus
from pathlib import Path

import websockets
from websockets.asyncio.server import serve

RECORDER = Path(__file__).with_name("capture.html")
SOURCE_TITLE = "spawn-stream-source"
SOURCE_PAGE = f"<!doctype html><title>{SOURCE_TITLE}</title><body style='background:#05070a'>"

BASE_FLAGS = [
    "--headless=new",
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

_GPU = ["--use-angle=vulkan", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--enable-unsafe-webgpu"]
_DAWN = "--enable-dawn-features=allow_unsafe_apis,disable_adapter_blocklist"
# How Chrome may reach the graphics chip. `probe` finds the one Lattice draws with.
GRAPHICS = {
    # WebGL and page compositing on the chip; WebGPU only in compatibility mode.
    "webgl": [*_GPU, _DAWN, "--use-webgpu-adapter=opengles"],
    # WebGL and full WebGPU on the chip; the page around the game is composited in software.
    "webgpu": [*_GPU, _DAWN, "--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan", "--disable-vulkan-surface"],
    # WebGL through OpenGL instead of Vulkan, for a host whose Vulkan driver does not open.
    "egl": ["--use-gl=angle", "--use-angle=gl-egl", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--enable-unsafe-webgpu",
            _DAWN, "--use-webgpu-adapter=opengles"],
    # No chip. Only for this package's own tests; spawn.co refuses to draw this way.
    "software": ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
}


class ChromeError(RuntimeError):
    pass


class Chrome:
    def __init__(self, binary: str, graphics: str, width: int, height: int, fps: int, side: int = 0, log: bool = False):
        """`side` is how much of the page to leave out of the picture on the left and on the right. `log` keeps what Chrome says."""
        self.binary, self.flags = binary, GRAPHICS[graphics]
        self.width, self.height, self.fps, self.side = width + 2 * side, height, fps, side
        self.port, self.log = 0, log
        self.media: asyncio.Queue[bytes] | None = None
        self._ids = itertools.count(1)
        self._waiting: dict[int, asyncio.Future] = {}
        self._process = self._socket = self._server = self._reader = self._log = None
        self._profile = ""

    async def __aenter__(self) -> "Chrome":
        try:
            await self._open()
        except BaseException:
            await self._close()
            raise
        return self

    async def __aexit__(self, *_exc) -> None:
        await self._close()

    # ---- start and stop

    async def _open(self) -> None:
        self._server = await serve(self._receive, "127.0.0.1", 0, process_request=self._page, max_size=None)
        self.port = self._server.sockets[0].getsockname()[1]
        self._profile = tempfile.mkdtemp(prefix="spawn-stream-")
        self._log = open(Path(self._profile, "said.log") if self.log else os.devnull, "wb")
        self._process = await asyncio.create_subprocess_exec(
            self.binary, *BASE_FLAGS, *self.flags, f"--user-data-dir={self._profile}",
            f"--window-size={self.width},{self.height}", "about:blank",
            stdout=asyncio.subprocess.DEVNULL, stderr=self._log, start_new_session=True,
        )
        address = Path(self._profile, "DevToolsActivePort")
        for _ in range(300):
            if self._process.returncode is not None:
                raise ChromeError("Chrome ended while starting")
            lines = address.read_text().split() if address.exists() else []
            if len(lines) == 2:
                break
            await asyncio.sleep(0.1)
        else:
            raise ChromeError("Chrome did not start")
        self._socket = await websockets.connect(f"ws://127.0.0.1:{lines[0]}{lines[1]}", max_size=None)
        self._reader = asyncio.create_task(self._read())
        self.game = await self._window(f"http://127.0.0.1:{self.port}/source")
        self.recorder = await self._window(f"http://127.0.0.1:{self.port}/recorder")
        # The capture starts on our own page, by its title. The game opens in the same tab later.
        self.captured = await self.run(self.recorder, f"begin({json.dumps(self._shape())})", gesture=True)

    async def _close(self) -> None:
        if self._reader:
            self._reader.cancel()
        if self._socket:
            with contextlib.suppress(Exception):
                await self._socket.close()
        if self._process and self._process.returncode is None:
            with contextlib.suppress(ProcessLookupError):
                os.killpg(self._process.pid, signal.SIGKILL)
            await self._process.wait()
        if self._server:
            self._server.close()
        if self._log:
            self._log.close()
        if self._profile:
            shutil.rmtree(self._profile, ignore_errors=True)

    def _shape(self) -> dict:
        return {"width": self.width, "height": self.height, "fps": self.fps, "side": self.side}

    @property
    def alive(self) -> bool:
        return bool(self._process and self._process.returncode is None and self._reader and not self._reader.done())

    # ---- the local server: two pages, and the recording coming back

    def _page(self, connection, request):
        pages = {"/source": SOURCE_PAGE, "/recorder": RECORDER.read_text("utf-8")}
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
        with contextlib.suppress(websockets.ConnectionClosed):
            await self._answers()

    async def _answers(self) -> None:
        async for raw in self._socket:
            message = json.loads(raw)
            waiting = self._waiting.pop(message.get("id"), None)
            if waiting and not waiting.done():
                if "error" in message:
                    waiting.set_exception(ChromeError(message["error"].get("message", "DevTools error")))
                else:
                    waiting.set_result(message.get("result", {}))

    async def send(self, method: str, params: dict | None = None, session: str | None = None, timeout: float = 30) -> dict:
        number = next(self._ids)
        self._waiting[number] = future = asyncio.get_running_loop().create_future()
        message = {"id": number, "method": method, "params": params or {}}
        if session:
            message["sessionId"] = session
        try:
            await self._socket.send(json.dumps(message))
            return await asyncio.wait_for(future, timeout)
        except (TimeoutError, websockets.ConnectionClosed) as error:
            raise ChromeError(f"{method} got no answer") from error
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

    async def graphics(self) -> str:
        """Why Chrome does or does not draw on the chip: what it logged, then its own chrome://gpu page. Leaves the game."""
        log = Path(self._profile, "said.log")
        logged = log.read_text(errors="replace").splitlines() if log.exists() else []
        about = [re.sub(r"[a-z]+://\S+", "(address)", line)[:300] for line in logged if re.search(r"gpu|vulkan|angle|egl|dawn|viz", line, re.I)]
        await self.open("chrome://gpu")
        page = ""
        for _ in range(20):
            await asyncio.sleep(0.5)
            page = await self.run(self.game, "document.querySelector('info-view')?.shadowRoot?.textContent || ''")
            if "Graphics Feature Status" in page and "GL_RENDERER" in page:
                break
        return "\n".join(about[-60:]) + "\n\n" + re.sub(r"\n\s*\n+", "\n", page)[:60000]

    async def record(self, bitrate: int) -> asyncio.Queue:
        """A new recording from its first byte. The one before it ends."""
        self.media = asyncio.Queue(maxsize=300)
        await self.run(self.recorder, f"record({json.dumps({'port': self.port, 'videoBitrate': bitrate})})")
        return self.media

    async def look(self) -> bytes:
        """What is being recorded right now, as 64 by 36 grey dots."""
        return base64.b64decode(await self.run(self.recorder, "look()"))

    async def picture(self) -> bytes:
        return base64.b64decode((await self.send("Page.captureScreenshot", {"format": "png"}, self.game))["data"])

"""Getting into Lattice the way spawn.co asks scripted browsers to, and reading what its page says.

spawn.co turns away a browser that a script drives unless it is signed in: "POST /api/agent/v1/login-link"
with an agent account's token answers a link that signs one browser in once. See spawn.co/llms.txt.
"""

from __future__ import annotations

import asyncio
import json
import re
import urllib.error
import urllib.request
from urllib.parse import quote, urlsplit

ORIGIN = "https://www.spawn.co"
WORLD = "/@backroom/lattice"
CONSTELLATION = "constellation"  # the game's own slowly turning view of every room
LOAD_SECONDS = 90
VIEW_SECONDS = 40
RAIL = 64  # Spawn keeps its own buttons in the last 48 pixels of the page, on the right
LOST_LOOKS = 3  # one missing look is only the game redrawing its buttons

# Read from the page around the game.
_READ = """(() => {
  const frame = [...document.querySelectorAll('iframe')].find(f => f.clientWidth > innerWidth / 2);
  const box = document.querySelector('[role=alertdialog],[role=dialog]');
  return {
    game: !!frame,
    host: location.host,
    says: ((box && box.innerText) || (frame ? '' : document.body && document.body.innerText) || '').slice(0, 600),
  };
})()"""
_FOCUS = """(() => {
  const frame = [...document.querySelectorAll('iframe')].find(f => f.clientWidth > innerWidth / 2);
  if (frame) frame.focus();
  return !!frame;
})()"""
# The game is one drawing, but Spawn can also write its buttons into the game's page, for screen readers.
# This asks for them once, presses what leads to the wanted view, and says what the game showed before that.
_BUTTONS = """((wanted) => {
  const frame = [...document.querySelectorAll('iframe')].find(f => f.clientWidth > innerWidth / 2);
  let inside = null;
  try { inside = frame && frame.contentDocument; } catch {}
  if (!inside) return { all: false, every: false, map: false, any: false, stream: false, clear: false };
  const read = inside.getElementById('roles');
  if (read) read.click();
  const name = b => (b.getAttribute('aria-label') || b.textContent).trim();
  const buttons = [...inside.querySelectorAll('button')].filter(b => b !== read);
  const every = buttons.find(b => /^\\W*all\\b/i.test(name(b)));
  const map = buttons.find(b => /constellation/i.test(name(b)));
  const all = !!every && name(every).startsWith('\u25cf');
  const stream = every && buttons.find(b => /^\\W*stream\\b/i.test(name(b)));
  const press = wanted === 'all' ? !all && (every || map) : wanted === 'stream' && stream;
  if (press) press.click();
  return {
    all, every: !!every, map: !!map, any: buttons.length > 0, stream: !!stream,
    clear: buttons.every(b => /stream|exit|controls/i.test(name(b))),
  };
})(%s)"""

_REASONS = [
    ("NO_GRAPHICS", re.compile(r"graphics chip|graphics acceleration|cannot draw|WebGPU", re.I)),
    ("NOT_SIGNED_IN", re.compile(r"as a guest|log in, or open|automated tool", re.I)),
    ("NO_GAME", re.compile(r"no game here", re.I)),
]


class GameError(RuntimeError):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def path_for(scene: str) -> str:
    return WORLD if scene == CONSTELLATION else f"{WORLD}?linkQuery={quote(f'room={scene}', safe='')}"


def side_for(scenes: list[str]) -> int:
    """How much wider than the stream the page is, on each side, so that Spawn's rail falls outside the picture.

    The view of all rooms keeps everything in the middle. A room has buttons at both edges, so it gets the whole page.
    """
    return RAIL if all(scene == CONSTELLATION for scene in scenes) else 0


def login_link(token: str, scene: str, opener=urllib.request.urlopen) -> str:
    """A one-use address that signs Chrome in and lands in the scene. Never print it."""
    request = urllib.request.Request(
        f"{ORIGIN}/api/agent/v1/login-link", data=json.dumps({"next": path_for(scene)}).encode(), method="POST",
        headers={"content-type": "application/json", "authorization": f"Bearer {token}", "user-agent": "spawn-lattice-stream"},
    )
    try:
        with opener(request, timeout=20) as response:
            url = json.loads(response.read(65536)).get("url")
    except urllib.error.HTTPError as error:
        raise GameError("TOKEN_REFUSED" if error.code in (401, 403) else "LOGIN_LINK_FAILED") from None
    except (OSError, ValueError, AttributeError):
        raise GameError("LOGIN_LINK_FAILED") from None
    parts = urlsplit(url) if isinstance(url, str) else None
    if not parts or (parts.scheme, parts.netloc) not in (("https", "www.spawn.co"), ("https", "spawn.co")):
        raise GameError("LOGIN_LINK_FAILED")
    return url


class Lattice:
    def __init__(self, chrome, token: str, link=login_link, load_seconds: float = LOAD_SECONDS):
        self.chrome, self.token, self.link, self.load_seconds = chrome, token, link, load_seconds
        self.signed_in = False
        self.scene, self.lost, self.streaming = "", 0, False

    async def show(self, scene: str) -> None:
        """Opens a scene and returns once the game is up. Raises GameError with the reason if it is not."""
        try:
            await self._show(scene)
        except GameError as error:
            if error.code != "NOT_SIGNED_IN":
                raise
            self.signed_in = False
            await self._show(scene)

    async def _show(self, scene: str) -> None:
        if self.signed_in:
            url = ORIGIN + path_for(scene)
        else:
            url = await asyncio.to_thread(self.link, self.token, scene)
        self.scene, self.streaming = "", False
        await self.chrome.open(url)
        self.signed_in = True
        steady = 0
        for _ in range(int(self.load_seconds)):
            await asyncio.sleep(1)
            page = await self.look()
            # A help box can flash up while the page starts, so a refusal counts only once it stays.
            steady = steady + 1 if page["refused"] or page["game"] else 0
            if steady >= 5:
                break
        else:
            raise GameError("NOT_LOADED")
        if page["refused"]:
            raise GameError(page["refused"])
        await self._arrange(scene)
        self.scene, self.lost = scene, 0

    async def _arrange(self, scene: str) -> None:
        """Closes the welcome card a new player gets, then opens the view of all rooms, the only one that turns."""
        for second in range(VIEW_SECONDS):
            view = await self._buttons("all" if scene == CONSTELLATION else None)
            if view["all"]:
                return await self._hide_buttons()
            if scene != CONSTELLATION and view["map"]:
                return
            # The card hides the game's own buttons and lets no other key through.
            if view["any"] and not view["every"] and second % 4 == 3:
                await self.chrome.run(self.chrome.game, _FOCUS)
                await self.chrome.press("Escape")
            await asyncio.sleep(1)
        if scene == CONSTELLATION:
            raise GameError("NO_CONSTELLATION")

    async def _hide_buttons(self) -> None:
        """Starts the game's own stream mode where it has one. Without it the view of all rooms stays, buttons and all."""
        self.streaming = (await self._buttons("stream"))["stream"]
        for _ in range(5 if self.streaming else 0):
            await asyncio.sleep(1)
            if (await self._buttons())["clear"]:
                return

    async def _buttons(self, press: str | None = None) -> dict:
        return await self.chrome.run(self.chrome.game, _BUTTONS % json.dumps(press))

    async def look(self) -> dict:
        page = await self.chrome.run(self.chrome.game, _READ)
        reason = next((code for code, words in _REASONS if words.search(page["says"])), None)
        if self.scene == CONSTELLATION and page["game"] and not reason:
            view = await self._buttons()
            # Stream mode takes the game's buttons away, so then their absence is the good sign.
            self.lost = 0 if view["all"] or (self.streaming and view["clear"]) else self.lost + 1
            reason = "VIEW_LOST" if self.lost >= LOST_LOOKS else None
        return {"game": page["game"], "refused": reason}

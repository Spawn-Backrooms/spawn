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

# Read from the page around the game. The game itself runs in a frame this cannot see into.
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
        if scene == CONSTELLATION:
            await asyncio.sleep(5)
            await self.chrome.run(self.chrome.game, _FOCUS)
            await self.chrome.press("v")

    async def look(self) -> dict:
        page = await self.chrome.run(self.chrome.game, _READ)
        reason = next((code for code, words in _REASONS if words.search(page["says"])), None)
        return {"game": page["game"], "refused": reason}

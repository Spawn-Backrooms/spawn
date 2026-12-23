"""Getting into Lattice the way spawn.co asks scripted browsers to, and showing visitors around in it.

spawn.co turns away a browser that a script drives unless it is signed in: "POST /api/agent/v1/login-link"
with an agent account's token answers a link that signs one browser in once. See spawn.co/llms.txt.
"""

from __future__ import annotations

import asyncio
import contextlib
import itertools
import json
import re
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit

ORIGIN = "https://www.spawn.co"
WORLD = "/@backroom/lattice"
LOAD_SECONDS = 90
START_SECONDS = 40
# The page is this much wider than the picture on each side. Spawn's own buttons on the right, and most of the game's on
# the left, fall outside. Nothing on the page is changed.
SIDE = 96
STUCK_SECONDS = 150  # the longest that one stop may take

# Read from the page around the game. Spawn's own cards over the game are closed the way a visitor closes them.
_READ = """(() => {
  const frame = [...document.querySelectorAll('iframe')].find(f => f.clientWidth > innerWidth / 2);
  const box = document.querySelector('[role=alertdialog],[role=dialog]');
  const says = ((box && box.innerText) || (frame ? '' : document.body && document.body.innerText) || '').slice(0, 600);
  if (frame) {
    const name = b => (b.getAttribute('aria-label') || b.textContent).trim();
    for (const wanted of [/^not now$/i, /^(close|dismiss)$/i]) {
      const button = [...document.querySelectorAll('button')].find(b => wanted.test(name(b)) && b.getClientRects().length);
      if (button) { button.click(); break; }
    }
  }
  return { game: !!frame, says };
})()"""
_FOCUS = """(() => {
  const frame = [...document.querySelectorAll('iframe')].find(f => f.clientWidth > innerWidth / 2);
  if (frame) frame.focus();
  return !!frame;
})()"""
# The game is one drawing, but Spawn can also write its buttons into the game's page, for screen readers.
# This asks for them once, presses the first one whose name fits, and says which buttons there were before that.
_BUTTONS = """((wanted) => {
  const frame = [...document.querySelectorAll('iframe')].find(f => f.clientWidth > innerWidth / 2);
  let inside = null;
  try { inside = frame && frame.contentDocument; } catch {}
  if (!inside) return { pressed: false, names: [] };
  const read = inside.getElementById('roles');
  if (read) read.click();
  const name = b => (b.getAttribute('aria-label') || b.textContent).replace(/\\s+/g, ' ').trim();
  const buttons = [...inside.querySelectorAll('button')].filter(b => b !== read);
  const names = buttons.map(name), found = wanted && buttons.find(b => new RegExp(wanted, 'i').test(name(b)));
  if (found) found.click();
  return { pressed: !!found, names };
})(%s)"""

_REASONS = [
    ("NO_GRAPHICS", re.compile(r"graphics chip|graphics acceleration|cannot draw|WebGPU", re.I)),
    ("NOT_SIGNED_IN", re.compile(r"as a guest|log in, or open|automated tool", re.I)),
    ("NO_GAME", re.compile(r"no game here", re.I)),
]

# The names of the game's buttons, as they were on 23 December 2026.
ATLAS, ORBIT, FLOOR = r"^\W*atlas\b", r"^\W*constellation\b", r"^\W*floor\b"
NEXT_ROOM, TO_CLUB, FROM_CLUB = r"^next:", r"fly to club", r"fly back"
DISTRICTS = ["all", "hub", "builders", "skynet", "media", "film", "music", "records", "study", "games", "food", "travel", "sport", "tech", "trade"]


class GameError(RuntimeError):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def login_link(token: str, opener=urllib.request.urlopen) -> str:
    """A one-use address that signs Chrome in and lands in Lattice. Never print it."""
    request = urllib.request.Request(
        f"{ORIGIN}/api/agent/v1/login-link", data=json.dumps({"next": WORLD}).encode(), method="POST",
        headers={"content-type": "application/json", "authorization": f"Bearer {token}", "user-agent": "spawn-lattice-stream"},
    )
    try:
        with opener(request, timeout=20) as response:
            url = json.loads(response.read(65536)).get("url")
    except urllib.error.HTTPError as error:
        raise GameError("TOKEN_REFUSED" if error.code in (401, 403) else "LOGIN_LINK_FAILED") from None
    except (OSError, ValueError, AttributeError):
        raise GameError("LOGIN_LINK_FAILED") from None
    if not is_spawn(url):
        raise GameError("LOGIN_LINK_FAILED")
    return url


def is_spawn(url) -> bool:
    parts = urlsplit(url) if isinstance(url, str) else None
    return bool(parts) and (parts.scheme, parts.netloc) in (("https", "www.spawn.co"), ("https", "spawn.co"))


def route():
    """Where to go next, for ever: a district from outside, three rooms from inside, and the club every fourth round."""
    for turn in itertools.count():
        yield "orbit", DISTRICTS[turn % len(DISTRICTS)]
        for _ in range(3):
            yield "room", None
        if turn % 4 == 0:
            yield "club", None


class Lattice:
    def __init__(self, chrome, link, arrived=lambda _place: None, load_seconds: float = LOAD_SECONDS, pace: float = 1.0):
        """`await link()` answers a login address. arrived(place) is told each new stop. `pace` shortens the waits in tests."""
        self.chrome, self.link, self.arrived, self.load_seconds, self.pace = chrome, link, arrived, load_seconds, pace
        self.signed_in = False
        self.stops, self.tour, self.moved, self.missed = route(), None, 0.0, 0

    async def show(self) -> None:
        """Opens Lattice and starts the tour once the game is up. Raises GameError with the reason if it is not."""
        await self.close()
        try:
            await self._show()
        except GameError as error:
            if error.code != "NOT_SIGNED_IN":
                raise
            self.signed_in = False
            await self._show()
        self.moved, self.missed = time.monotonic(), 0
        self.tour = asyncio.create_task(self._tour())

    async def close(self) -> None:
        """Ends the tour."""
        if self.tour:
            self.tour.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self.tour
            self.tour = None

    async def _show(self) -> None:
        await self.chrome.open(ORIGIN + WORLD if self.signed_in else await self.link())
        self.signed_in = True
        steady = 0
        for _ in range(int(self.load_seconds)):
            await asyncio.sleep(1)
            page = await self._page()
            # A help box can flash up while the page starts, so a refusal counts only once it stays.
            steady = steady + 1 if page["refused"] or page["game"] else 0
            if steady >= 5:
                break
        else:
            raise GameError("NOT_LOADED")
        if page["refused"]:
            raise GameError(page["refused"])
        for second in range(START_SECONDS):
            names = (await self._buttons())["names"]
            if any(re.search(ATLAS, name, re.I) for name in names):
                return
            # A new player gets a welcome card, which hides the game's own buttons and lets no other key through.
            if names and second % 4 == 3:
                await self._key("Escape")
            await asyncio.sleep(1)
        raise GameError("NO_BUTTONS")

    async def _page(self) -> dict:
        page = await self.chrome.run(self.chrome.game, _READ)
        return {"game": page["game"], "refused": next((code for code, words in _REASONS if words.search(page["says"])), None)}

    async def look(self) -> dict:
        page = await self._page()
        if page["game"] and not page["refused"] and self.tour and (self.tour.done() or time.monotonic() - self.moved > STUCK_SECONDS):
            page["refused"] = "TOUR_STUCK"
        return page

    # ---- the tour

    async def _buttons(self, wanted: str | None = None) -> dict:
        return await self.chrome.run(self.chrome.game, _BUTTONS % json.dumps(wanted))

    async def _press(self, wanted: str, seconds: float = 6) -> bool:
        """Presses a button of the game, waiting for it to appear."""
        for _ in range(max(1, int(seconds * self.pace * 2))):
            if (await self._buttons(wanted))["pressed"]:
                return True
            await asyncio.sleep(0.5)
        return False

    async def _there(self, wanted: str, seconds: float) -> bool:
        for _ in range(max(1, int(seconds * self.pace * 2))):
            if any(re.search(wanted, name, re.I) for name in (await self._buttons())["names"]):
                return True
            await asyncio.sleep(0.5)
        return False

    async def _key(self, key: str, seconds: float = 0) -> None:
        await self.chrome.run(self.chrome.game, _FOCUS)
        await self.chrome.press(key, seconds * self.pace)

    async def _wait(self, seconds: float) -> None:
        await asyncio.sleep(seconds * self.pace)

    async def _tour(self) -> None:
        for kind, name in self.stops:
            arrived = await {"orbit": self._orbit, "room": self._room, "club": self._club}[kind](name)
            if arrived:
                self.moved, self.missed = time.monotonic(), 0
            else:
                self.missed += 1
                await self._floor()
                if self.missed >= 4:
                    raise GameError("TOUR_STUCK")

    async def _floor(self) -> None:
        """Back to standing in a room, from wherever a stop went wrong."""
        for wanted in (FLOOR, FROM_CLUB):
            if (await self._buttons(wanted))["pressed"]:
                await self._wait(6)
        if not await self._there(ATLAS, 2):
            await self._key("Escape")
            await self._wait(2)

    async def _orbit(self, district: str) -> bool:
        if not await self._press(ORBIT):
            return False
        await self._wait(3)
        found = await self._press(rf"^\W*{district}\b", 3)
        self.arrived(f"orbit {district}")
        await self._wait(18 if found else 10)
        return await self._press(FLOOR)

    async def _room(self, _name) -> bool:
        if not await self._press(ATLAS):
            return False
        await self._wait(1)
        names = (await self._buttons())["names"]
        room = next((name for name in names if re.search(NEXT_ROOM, name, re.I)), "")
        if not await self._press(NEXT_ROOM):
            return False
        await self._wait(7)
        self.arrived("room " + re.sub(r"^next:\s*|\W+$", "", room, flags=re.I))
        # A slow look around: a little to one side, all the way to the other, and back.
        for key, seconds, rest in (("ArrowLeft", 1.5, 7), ("ArrowRight", 3, 8), ("ArrowLeft", 1.5, 6)):
            await self._key(key, seconds)
            await self._wait(rest)
        return True

    async def _club(self, _name) -> bool:
        """Flies to SUB 09, walks in and dances by the DJ. An account the door does not know yet is simply not let in."""
        await self._press(ATLAS)
        await self._wait(1)
        if not await self._press(TO_CLUB, 2):
            self.arrived("the club was closed to us")
            await self._floor()
            return True  # the tour goes on without it
        if not await self._there(FROM_CLUB, 20):
            return False
        self.arrived("club door")
        await self._wait(8)
        for seconds in (9, 9, 5):  # down the bridge, through the door, up to the decks
            await self._key("w", seconds)
            await self._wait(1)
        if await self._there(r"^x dance", 4):
            self.arrived("club floor")
            await self._key("s", 4)
            await self._key("ArrowRight", 1.5)
            await self._press(r"^x dance", 2)
            await self._wait(28)
            await self._key("ArrowLeft", 2.5)
            await self._wait(20)
        left = await self._press(FROM_CLUB)
        await self._wait(8)
        return left

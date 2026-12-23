"""Getting into Lattice the way spawn.co asks scripted browsers to, and showing visitors around in it.

spawn.co turns away a browser that a script drives unless it is signed in: "POST /api/agent/v1/login-link"
with an agent account's token answers a link that signs one browser in once. The relay asks for the link and the
rented machine opens it, and Spawn asks "is this you" when those two are on different networks. See spawn.co/llms-full.txt.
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

from spawn_lattice_stream.policy import CLUB_SHARE

ORIGIN = "https://www.spawn.co"
WORLD = "/@backroom/lattice"
LOAD_SECONDS = 240  # a browser that had never seen Lattice took up to a minute on a Mac. A rented machine always is one
START_SECONDS = 40
# The page is this much wider than the picture on each side. Spawn's own buttons on the right, and most of the game's on
# the left, fall outside. Nothing on the page is changed.
SIDE = 96
STUCK_SECONDS = 150  # the longest that one stop may take

# Read from the page around the game. Spawn's own cards over the game are closed the way a visitor closes them.
# `cover` is Spawn's loading screen: an element named spawn-curtain that fades and is then taken away once the world shows.
# `shown` is the mark that Spawn's documents promise for some games. Lattice did not have it on 23 December 2026.
_READ = """(() => {
  const frame = [...document.querySelectorAll('iframe')].find(f => f.clientWidth > innerWidth / 2);
  const box = document.querySelector('[role=alertdialog],[role=dialog]'), curtain = document.querySelector('spawn-curtain');
  const says = ((box && box.innerText) || (frame ? '' : document.body && document.body.innerText) || '').slice(0, 600);
  const all = [];
  (function read(node) {
    if (!node) return;
    all.push(...(node.innerText === undefined ? [...node.children].map(one => one.innerText || '') : [node.innerText]));  // never what a script holds
    for (const one of node.querySelectorAll('*')) {
      if (one.shadowRoot) read(one.shadowRoot);
      if (one.tagName === 'IFRAME') { try { read(one.contentDocument && one.contentDocument.documentElement); } catch {} }
    }
  })(document.documentElement);
  if (frame) {
    const name = b => (b.getAttribute('aria-label') || b.textContent).trim();
    for (const wanted of [/^not now$/i, /^(close|dismiss)$/i]) {
      const button = [...document.querySelectorAll('button')].find(b => wanted.test(name(b)) && b.getClientRects().length);
      if (button) { button.click(); break; }
    }
  }
  return {
    game: !!frame, says, all: all.join('\\n').slice(0, 20000), cover: !!curtain && Number(getComputedStyle(curtain).opacity) > 0.02,
    shown: document.documentElement.classList.contains('spawn-world-shown'), path: location.pathname,
  };
})()"""
# Spawn's "is this you" page. The streamer asked for this link itself, for its own account, so it says yes.
_CONFIRM = """(() => {
  const name = b => (b.getAttribute('aria-label') || b.value || b.textContent || '').replace(/\\s+/g, ' ').trim();
  const all = [...document.querySelectorAll('button, input[type=submit], a[role=button]')].filter(b => b.getClientRects().length && !b.disabled);
  const no = /cancel|not me|not now|don.t|^no\\b|^(go )?back\\b|guest|stay|keep|report|help/i;
  const yes = all.filter(b => !no.test(name(b))), found = yes.find(b => /sign in|log in|continue|confirm|yes|open/i.test(name(b))) || (yes.length === 1 ? yes[0] : null);
  if (found) found.click();
  return { pressed: found ? name(found).slice(0, 60) : null, names: all.map(b => name(b).slice(0, 40)) };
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
# Spawn can also say this on a card that is not a dialog, with the game's frame behind it. A picture of that card once passed for the game.
_CARDS = [
    ("NOT_SIGNED_IN", re.compile(r"can.t visit [^.]{0,60}as a guest|opened by an automated tool", re.I)),
    ("RELOAD_CARD", re.compile(r"this game needs a reload", re.I)),
]
LINK_PAGE = "/api/agent/v1/login-link"

# The names of the game's buttons, as they were on 23 December 2026.
ATLAS, FLOOR = r"^\W*atlas\b", r"^\W*floor\b"
NEXT_ROOM, TO_CLUB, FROM_CLUB = r"^next:", r"fly to club", r"fly back"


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
        code = {401: "TOKEN_REFUSED", 403: "TOKEN_REFUSED", 429: "LOGIN_LINK_LIMIT"}.get(error.code, "LOGIN_LINK_FAILED")
        raise GameError(code) from None
    except (OSError, ValueError, AttributeError):
        raise GameError("LOGIN_LINK_FAILED") from None
    if not is_spawn(url):
        raise GameError("LOGIN_LINK_FAILED")
    return url


def is_spawn(url) -> bool:
    parts = urlsplit(url) if isinstance(url, str) else None
    return bool(parts) and (parts.scheme, parts.netloc) in (("https", "www.spawn.co"), ("https", "spawn.co"))


def route():
    """Where to go next, for ever: from room to room, and to the club after every fourth. The first visit comes sooner."""
    for turn in itertools.count():
        for _ in range(4 if turn else 2):
            yield "room"
        yield "club"


class Lattice:
    def __init__(self, chrome, link, arrived=lambda _place: None, load_seconds: float = LOAD_SECONDS, pace: float = 1.0, signed=lambda _cookies: None,
                 club_share: float = CLUB_SHARE):
        """`await link(fresh)` answers {"url": a login address} or {"cookies": a sign-in made earlier}. With fresh, only the first.
        arrived(place) is told each new stop. signed(cookies) is told a sign-in that worked, so that the next machine can use it.
        `pace` shortens the waits in tests."""
        self.chrome, self.link, self.arrived, self.load_seconds, self.pace, self.signed = chrome, link, arrived, load_seconds, pace, signed
        self.signed_in = False
        self.stops, self.tour, self.moved, self.missed = route(), None, 0.0, 0
        self.club_share, self.left_club = club_share, 0.0

    async def show(self) -> None:
        """Opens Lattice and starts the tour once the world shows. Raises GameError with the reason if it does not."""
        await self.close()
        try:
            await self._show(False)
        except GameError as error:
            if error.code != "NOT_SIGNED_IN":
                raise
            self.signed_in = False
            await self._show(True)
        self.moved, self.missed = time.monotonic(), 0
        self.left_club = self.moved
        self.tour = asyncio.create_task(self._tour())

    async def close(self) -> None:
        """Ends the tour."""
        if self.tour:
            self.tour.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self.tour
            self.tour = None

    async def _enter(self, fresh: bool) -> None:
        if not self.signed_in:
            way_in = await self.link(fresh)
            if "url" in way_in:
                await self.chrome.open(way_in["url"])
                return
            await self.chrome.take_cookies(way_in["cookies"])
        await self.chrome.open(ORIGIN + WORLD)

    async def _show(self, fresh: bool) -> None:
        await self._enter(fresh)
        refusals, shown, covered, asked, page = 0, 0, False, 0, {}
        for _ in range(int(self.load_seconds * 2)):
            await asyncio.sleep(0.5)
            page = await self._page()
            if page["path"].startswith(LINK_PAGE):
                # The page can still be starting, so it gets more than one chance. The names are kept for the report.
                asked += 1
                if asked % 6 == 2:
                    answer = await self.chrome.run(self.chrome.game, _CONFIRM, gesture=True)
                    print(f"Spawn asked before signing in. Pressed: {answer['pressed']}. Buttons: {answer['names']}", flush=True)
                if asked > 40:
                    raise GameError("SIGN_IN_PAGE")
                continue
            # A help box can flash up while the page starts, so a refusal counts only once it stays.
            refusals = refusals + 1 if page["refused"] else 0
            if refusals >= 10:
                raise GameError(page["refused"])
            # The world shows once Spawn's own cover has been there and is gone.
            covered = covered or page["cover"]
            shown = shown + 1 if page["game"] and not page["cover"] and (covered or page["shown"]) and not page["refused"] else 0
            if shown >= 4:
                break
        else:
            raise GameError("STILL_LOADING" if page.get("cover") else "NO_COVER_SEEN" if page.get("game") else "NOT_LOADED")
        self.signed_in = True
        self.signed(await self.chrome.cookies(ORIGIN))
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
        refused = next((code for code, words in _CARDS if words.search(page["all"])), None) or next(
            (code for code, words in _REASONS if words.search(page["says"])), None)
        return {**{name: page[name] for name in ("game", "cover", "shown", "path")}, "refused": refused}

    async def look(self) -> dict:
        page = await self._page()
        if page["game"] and not page["refused"] and self.tour and (self.tour.done() or time.monotonic() - self.moved > STUCK_SECONDS):
            page["refused"] = "TOUR_STUCK"
        if page["cover"]:
            page["refused"] = page["refused"] or "STILL_LOADING"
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
        for stop in self.stops:
            if stop == "club" and not self.club_share:
                continue
            arrived = await {"room": self._room, "club": self._club}[stop]()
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

    async def _room(self) -> bool:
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

    async def _club(self) -> bool:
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
            await self._party()
        left = await self._press(FROM_CLUB)
        await self._wait(8)
        self.left_club = time.monotonic()
        return left

    async def _party(self) -> None:
        """Dances and looks around until the club has had its share of the time since the last visit."""
        elsewhere = time.monotonic() - self.left_club
        until = time.monotonic() + max(60 * self.pace, elsewhere * self.club_share / (1 - self.club_share))
        # Each round ends facing the way it began.
        for key, seconds in itertools.cycle((("ArrowRight", 1.5), ("ArrowLeft", 3), ("ArrowRight", 1.5))):
            await self._press(r"^x dance", 2)
            await self._wait(14)
            self.moved = time.monotonic()  # a long stay is not a tour that got stuck
            if self.moved >= until:
                return
            await self._key(key, seconds)
            await self._wait(6)

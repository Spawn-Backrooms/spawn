"""Keeps one stream on air until its time is up: opens the game, sends it, and repairs what breaks."""

from __future__ import annotations

import asyncio
import contextlib
import time
from collections import deque

from spawn_lattice_stream.chrome import Chrome, ChromeError
from spawn_lattice_stream.encoder import Encoder
from spawn_lattice_stream.game import GameError
from spawn_lattice_stream.picture import Judge

# A private in-between copy, so it can be far richer than what goes out.
RECORDING_BITRATE = 20_000_000
# Money stops being spent on a stream nobody can see.
GIVE_UP_GAME_SECONDS = 600
GIVE_UP_SEND_SECONDS = 180
TROUBLE_SECONDS = 20
# How long the picture may take to look like the game once the page says that the world shows.
VERIFY_SECONDS = 45
# Nothing can fix these by trying again on this machine.
FINAL = {"TOKEN_REFUSED", "NO_GRAPHICS", "NOT_SIGNED_IN", "LOGIN_LINK_LIMIT", "SIGN_IN_PAGE", "NO_GAME"}
# These may be the way Chrome draws. Another way is tried before this one gets a second chance.
DRAWING = {"STILL_LOADING", "NO_COVER_SEEN", "BLANK_PICTURE", "EMPTY_PICTURE", "STILL_PICTURE"}


class Watch:
    """The last seconds of a scene, one tiny grey picture each."""

    def __init__(self, seconds: int):
        self.seconds, self.looks = seconds, deque(maxlen=seconds)

    def add(self, look: bytes) -> str | None:
        """BLACK or FROZEN once every picture kept is the same."""
        self.looks.append(look)
        if not self.full:
            return None
        first = self.looks[0]
        if any(max(abs(a - b) for a, b in zip(first, one, strict=True)) > 2 for one in self.looks):
            return None  # dark is fine while it moves
        return "BLACK" if sum(first) / len(first) < 4 else "FROZEN"

    @property
    def full(self) -> bool:
        return len(self.looks) == self.seconds


class Broadcast:
    def __init__(
        self, *, open_chrome, open_game, target: str, size: tuple[int, int, int], fps: int, seconds_left, beat, stopped=lambda: False, encoder=Encoder,
        give_up_game: float = GIVE_UP_GAME_SECONDS, give_up_send: float = GIVE_UP_SEND_SECONDS,
        trouble_seconds: int = TROUBLE_SECONDS, side: int = 0, seen=lambda _look: None, verify_seconds: int = VERIFY_SECONDS, sure_seconds: int = 10,
        enough: float | None = None, verified=None,
    ):
        """seconds_left() counts down to the deadline. beat(word) and stopped() are asked about every 10 seconds.
        seen(look) gets one tiny grey picture of the stream a second. `await verified(chrome, problem)` is told about the first
        picture: problem is None once it really is the game. After `enough` seconds on air the work is done."""
        self.open_chrome, self.open_game, self.target = open_chrome, open_game, target
        self.size, self.fps, self.seen = size, fps, seen
        self.seconds_left, self.beat, self.stopped, self.new_encoder = seconds_left, beat, stopped, encoder
        self.give_up_game, self.give_up_send = give_up_game, give_up_send
        self.trouble_seconds, self.side, self.verify_seconds, self.sure_seconds = trouble_seconds, side, verify_seconds, sure_seconds
        self.enough, self.verified, self.on_air_since = enough, verified, None
        self.encoder: Encoder | None = None
        self.counts = {"game_reloads": 0, "reconnects": 0, "chrome_restarts": 0}
        self.last_problem: str | None = None
        self.good_game = time.monotonic()  # when viewers last had a moving picture of the game
        self.unsent_since: float | None = None
        self._last_beat, self._state_said, self._told_to_stop = 0.0, "", False

    async def run(self) -> str:
        """Returns why it ended."""
        while True:
            try:
                async with self.open_chrome() as chrome:
                    game = self.open_game(chrome)
                    try:
                        return await self._on_air(chrome, game)
                    finally:
                        await game.close()
            except ChromeError as error:
                self._problem("CHROME_ENDED", str(error))
                self.counts["chrome_restarts"] += 1
                if self.verified and self.counts["chrome_restarts"] == 2:
                    return "CHROME_ENDED"  # it never got as far as the game in this way of drawing
            finally:
                await self._stop_encoder()
            self._report("repairing")
            if (end := self._over()) is not None:
                return end
            await asyncio.sleep(3)

    def _over(self) -> str | None:
        if self._told_to_stop:
            return "STOPPED"
        if self.seconds_left() <= 0:
            return "TIME_UP"
        if self.enough is not None and self.on_air_since is not None and time.monotonic() - self.on_air_since > self.enough:
            return "ENOUGH"
        if time.monotonic() - self.good_game > self.give_up_game:
            return "GAME_UNAVAILABLE"
        if self.unsent_since is not None and time.monotonic() - self.unsent_since > self.give_up_send:
            return "SEND_FAILED"
        return None

    async def _on_air(self, chrome: Chrome, game) -> str:
        retry_send = 1.0
        next_send = 0.0
        next_look = 0.0
        # Nothing is sent until the picture is the game, so viewers never see it sign in or load.
        if (end := await self._show(chrome, game)) is not None:
            return end
        watch = Watch(self.trouble_seconds)
        while True:
            await asyncio.sleep(1)
            now = time.monotonic()
            if (end := self._over()) is not None:
                return end
            if not chrome.alive:
                raise ChromeError("Chrome is gone")

            if self.encoder and self.encoder.sending:
                self.unsent_since, retry_send = None, 1.0
                self.on_air_since = self.on_air_since or now
            elif self.unsent_since is None:
                self.unsent_since = now
            if self.encoder and (why := self.encoder.broken):
                self._problem("SEND_BROKE", why)
                self.counts["reconnects"] += 1
                await self._stop_encoder()
                next_send, retry_send = now + retry_send, min(retry_send * 2, 20)
            if self.encoder is None and now >= next_send:
                await self._start_encoder(chrome)

            look = await chrome.look()
            self.seen(look)
            problem = watch.add(look)
            if problem is None and now >= next_look:
                next_look = now + 5
                page = await game.look()
                problem = page["refused"] or (None if page["game"] else "NO_GAME")
            # A fresh page counts as good only after a full look at it, or a black game could reload forever.
            if problem is None and self.encoder and self.encoder.sending and watch.full:
                self.good_game = now
            if problem:
                self._problem(problem)
                self.counts["game_reloads"] += 1
                # The relay shows its card and earlier moments meanwhile, never the game loading.
                await self._stop_encoder()
                self.unsent_since, next_send = None, 0.0
                if (end := await self._show(chrome, game)) is not None:
                    return end
                watch = Watch(self.trouble_seconds)
            self._report("live" if self.encoder and self.encoder.sending else "connecting")

    async def _show(self, chrome: Chrome, game) -> str | None:
        """Opens the game and waits until the recording really shows it, trying again until it does. Returns an end reason, or None."""
        wait = 2.0
        while True:
            self._report("opening the game")
            began, problem = time.monotonic(), None
            try:
                await game.show()
                self._report("looking at the picture")
                problem = await self._verify(chrome)
            except GameError as error:
                problem = error.code
            if self.verified and (problem is None or problem in FINAL | DRAWING):
                await self.verified(chrome, problem)
            if problem is None:
                self.verified = None  # once is enough. After that this way of drawing has proved itself
                return None
            self._problem(problem)
            # A machine that has shown the game waits out a short outage at Spawn. A new one would only meet the same.
            if (problem in FINAL and (self.on_air_since is None or problem in ("TOKEN_REFUSED", "NO_GRAPHICS"))) or (self.verified and problem in DRAWING):
                return problem
            if (end := self._over()) is not None:
                return end
            await asyncio.sleep(max(0.0, wait - (time.monotonic() - began)))
            wait = min(wait * 2, 60)

    async def _verify(self, chrome: Chrome) -> str | None:
        """What is wrong with the picture, or None once it is detailed and moves."""
        judge = Judge(self.sure_seconds)
        for _ in range(self.verify_seconds):
            await asyncio.sleep(1)
            look = await chrome.look()
            self.seen(look)
            if judge.add(look):
                return None
        return judge.why

    async def _start_encoder(self, chrome: Chrome) -> None:
        width, height, kbps = self.size
        media = await chrome.record(RECORDING_BITRATE)
        self.encoder = self.new_encoder(self.target, width, height, self.fps, kbps, self.side)
        await self.encoder.start(media)

    async def _stop_encoder(self) -> None:
        encoder, self.encoder = self.encoder, None
        if encoder:
            with contextlib.suppress(Exception):
                await encoder.stop()

    def _problem(self, code: str, detail: str = "") -> None:
        self.last_problem = code
        print(f"{code} {detail}".strip()[:500], flush=True)

    def _report(self, state: str) -> None:
        if state == self._state_said and time.monotonic() - self._last_beat < 10:
            return
        self._last_beat, self._state_said = time.monotonic(), state
        self._told_to_stop = self.stopped()
        self.beat({
            "state": state, "last_problem": self.last_problem, **self.counts,
        })

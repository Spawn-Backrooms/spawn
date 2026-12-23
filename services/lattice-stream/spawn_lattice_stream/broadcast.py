"""Keeps one stream on air until its time is up: opens the game, sends it, and repairs what breaks."""

from __future__ import annotations

import asyncio
import contextlib
import time
from collections import deque

from spawn_lattice_stream.chrome import Chrome, ChromeError
from spawn_lattice_stream.encoder import Encoder
from spawn_lattice_stream.game import GameError

# A private in-between copy, so it can be far richer than what goes out.
RECORDING_BITRATE = 20_000_000
# Money stops being spent on a stream nobody can see.
GIVE_UP_GAME_SECONDS = 600
GIVE_UP_CLOUDFLARE_SECONDS = 180
TROUBLE_SECONDS = 20
# Nothing can fix these by trying again.
FINAL = {"TOKEN_REFUSED", "NO_GRAPHICS"}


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
        self, *, open_chrome, open_game, target: str, size: tuple[int, int, int], fps: int, scenes: list[str],
        scene_seconds: int, seconds_left, beat, stopped=lambda: False, encoder=Encoder,
        give_up_game: float = GIVE_UP_GAME_SECONDS, give_up_cloudflare: float = GIVE_UP_CLOUDFLARE_SECONDS,
        trouble_seconds: int = TROUBLE_SECONDS, side: int = 0,
    ):
        """seconds_left() counts down to the deadline. beat(word) and stopped() are asked about every 10 seconds."""
        self.open_chrome, self.open_game, self.target = open_chrome, open_game, target
        self.size, self.fps, self.scenes, self.scene_seconds = size, fps, scenes, scene_seconds
        self.seconds_left, self.beat, self.stopped, self.new_encoder = seconds_left, beat, stopped, encoder
        self.give_up_game, self.give_up_cloudflare = give_up_game, give_up_cloudflare
        self.trouble_seconds, self.side = trouble_seconds, side
        self.encoder: Encoder | None = None
        self.turn = 0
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
                    return await self._on_air(chrome, self.open_game(chrome))
            except ChromeError as error:
                self._problem("CHROME_ENDED", str(error))
                self.counts["chrome_restarts"] += 1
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
        if time.monotonic() - self.good_game > self.give_up_game:
            return "GAME_UNAVAILABLE"
        if self.unsent_since is not None and time.monotonic() - self.unsent_since > self.give_up_cloudflare:
            return "CLOUDFLARE_REFUSED"
        return None

    async def _on_air(self, chrome: Chrome, game) -> str:
        retry_send = 1.0
        next_send = 0.0
        next_look = 0.0
        # Nothing is sent until the game is up, so viewers never see it sign in.
        if (end := await self._show(chrome, game)) is not None:
            return end
        shown, watch = time.monotonic(), Watch(self.trouble_seconds)
        while True:
            await asyncio.sleep(1)
            now = time.monotonic()
            if (end := self._over()) is not None:
                return end
            if not chrome.alive:
                raise ChromeError("Chrome is gone")

            if self.encoder and self.encoder.sending:
                self.unsent_since, retry_send = None, 1.0
            elif self.unsent_since is None:
                self.unsent_since = now
            if self.encoder and (why := self.encoder.broken):
                self._problem("SEND_BROKE", why)
                self.counts["reconnects"] += 1
                await self._stop_encoder()
                next_send, retry_send = now + retry_send, min(retry_send * 2, 20)
            if self.encoder is None and now >= next_send:
                await self._start_encoder(chrome)

            problem = watch.add(await chrome.look())
            if problem is None and now >= next_look:
                next_look = now + 5
                page = await game.look()
                problem = page["refused"] or (None if page["game"] else "NO_GAME")
            # A fresh page counts as good only after a full look at it, or a black game could reload forever.
            if problem is None and self.encoder and self.encoder.sending and watch.full:
                self.good_game = now
            move = len(self.scenes) > 1 and now - shown > self.scene_seconds
            if problem or move:
                if problem:
                    self._problem(problem)
                    self.counts["game_reloads"] += 1
                else:
                    self.turn += 1
                if (end := await self._show(chrome, game)) is not None:
                    return end
                shown, watch = time.monotonic(), Watch(self.trouble_seconds)
            self._report("live" if self.encoder and self.encoder.sending else "connecting")

    async def _show(self, chrome: Chrome, game) -> str | None:
        """Opens the current scene, trying again until it works. Returns an end reason, or None once it is up."""
        wait = 2.0
        while True:
            self._report("opening the game")
            began = time.monotonic()
            try:
                await game.show(self.scenes[self.turn % len(self.scenes)])
            except GameError as error:
                self._problem(error.code)
                if error.code in FINAL:
                    return error.code
            else:
                return None
            if (end := self._over()) is not None:
                return end
            self.turn += 1  # with more than one scene, a broken room does not hold up the rest
            await asyncio.sleep(max(0.0, wait - (time.monotonic() - began)))
            wait = min(wait * 2, 60)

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
            "state": state, "scene": self.scenes[self.turn % len(self.scenes)],
            "last_problem": self.last_problem, **self.counts,
        })

"""Keeps the broadcast going from a steady computer while rented machines come and go.

The machine that films sends its picture here. The relay passes it on to X without encoding it again. While no
picture comes, it shows a card and then moments from earlier in the same stream, so X never sees a gap and never
ends the broadcast. X's stream keys stay here.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import re
import subprocess
import tempfile
import time
from collections import deque
from http import HTTPStatus
from pathlib import Path

from websockets import ConnectionClosed
from websockets.asyncio.server import serve

from spawn_lattice_stream.encoder import KEYFRAME_SECONDS, shape
from spawn_lattice_stream.game import GameError
from spawn_lattice_stream.policy import FPS, SIZE
from spawn_lattice_stream.splice import Cutter, Joiner, Piece, tables
from spawn_lattice_stream.streams import mark

PORT = 8000
# A piece lasts 3 seconds. This is how long none may come before something else is shown.
GAP_SECONDS = 5
LOOK_SECONDS = 5
CARD_SECONDS = 9
CARD = ["The camera is on its way", "Earlier moments from this stream may show until then"]
FONT = "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"
MOMENT_PIECES = 6
MOMENTS = 120
SAME_PLACE = 4  # how many moments of one place are kept
# Spawn stops answering when it is asked for too many login links. One sign-in is meant to serve every machine.
LINKS, LINKS_SECONDS = 3, 1800
FILE = re.compile(r"[a-z0-9-]{1,40}\.(jpg|txt)")


def card_command(target: str) -> list[str]:
    width, height, kbps = SIZE
    words = ",".join(
        f"drawtext=fontfile={FONT}:text='{line}':fontcolor={color}:fontsize={size}:x=(w-tw)/2:y=h/2{at:+d}"
        for line, color, size, at in ((CARD[0], "0xe8f1ee", 64, -60), (CARD[1], "0x8fb3a7", 34, 40)))
    return [
        "ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"gradients=s={width}x{height}:r={FPS}:c0=0x05070a:c1=0x10352b:speed=0.02",
        "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", str(CARD_SECONDS + KEYFRAME_SECONDS), "-vf", words, *shape(FPS, kbps), target,
    ]


def make_card() -> tuple[bytes, list[Piece]]:
    """The card as pieces, and the tables that everything on air shares. It is made here, with the encoder's own settings."""
    with tempfile.TemporaryDirectory() as folder:
        out = Path(folder, "card.ts")
        subprocess.run(card_command(str(out)), check=True, timeout=600)
        data = out.read_bytes()
    pieces = Cutter().push(data)
    return tables(data), pieces[:CARD_SECONDS // KEYFRAME_SECONDS]


class Output:
    """One FFmpeg that copies the stream to one address, and is started again when it ends."""

    def __init__(self, address: str):
        self.address, self.queue, self.up_since, self.why = address, asyncio.Queue(maxsize=8), None, ""
        self.task = asyncio.create_task(self._run())

    def put(self, data: bytes) -> None:
        if self.queue.full():
            with contextlib.suppress(asyncio.QueueEmpty):
                self.queue.get_nowait()
        self.queue.put_nowait(data)

    @property
    def state(self) -> str:
        return "sending" if self.up_since and time.monotonic() - self.up_since > 8 else "connecting"

    async def _run(self) -> None:
        wait = 1
        while True:
            began = time.monotonic()
            await self._once()
            self.up_since = None
            wait = 1 if time.monotonic() - began > 60 else min(wait * 2, 15)
            await asyncio.sleep(wait)

    async def _once(self) -> None:
        pipe = asyncio.subprocess.PIPE
        process = await asyncio.create_subprocess_exec(
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-nostats", "-f", "mpegts", "-i", "pipe:0", "-map", "0:v:0", "-map", "0:a:0",
            "-c", "copy", "-f", "flv", "-flvflags", "no_duration_filesize", self.address, stdin=pipe, stdout=asyncio.subprocess.DEVNULL, stderr=pipe)
        ended = asyncio.create_task(process.stderr.read())
        try:
            while not ended.done():
                getting = asyncio.create_task(self.queue.get())
                await asyncio.wait({getting, ended}, return_when=asyncio.FIRST_COMPLETED)
                if not getting.done():
                    getting.cancel()
                    break
                process.stdin.write(getting.result())
                await asyncio.wait_for(process.stdin.drain(), 20)
                self.up_since = self.up_since or time.monotonic()
        except (TimeoutError, ConnectionError):
            pass
        finally:
            with contextlib.suppress(Exception):
                process.stdin.close()
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(process.wait(), 3)
            if process.returncode is None:
                process.kill()
                await process.wait()
        # FFmpeg names its output in errors, and that name holds the stream key.
        self.why = re.sub(r"rtmps?://\S+", "<address>", (await ended).decode(errors="replace").replace(self.address, "<address>")).strip()[-300:]
        if self.why:
            print(f"the output ended: {self.why}", flush=True)

    async def close(self) -> None:
        self.task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await self.task


class Moments:
    """Keeps the liveliest seconds of each stop, as clips to use later and to show while a machine is replaced."""

    def __init__(self, folder: Path, kept=lambda: None):
        self.folder, self.kept = folder, kept
        self.place, self.pieces, self.motion = "", deque(maxlen=60), deque(maxlen=60)
        self.now, self.recent = 0.0, deque(maxlen=5)
        folder.mkdir(parents=True, exist_ok=True)

    def moved(self, value: float) -> None:
        self.now += value

    def add(self, piece: Piece) -> None:
        self.pieces.append(piece)
        self.motion.append(self.now)
        self.now = 0.0

    def arrive(self, place: str) -> tuple[str, float, list[Piece]] | None:
        """Starts a new stop. Answers the best of the last one, if it lasted long enough."""
        best, pieces, motion = None, list(self.pieces), list(self.motion)
        if self.place and len(pieces) >= MOMENT_PIECES + 1:
            # The first piece still shows the way there.
            scores = [sum(motion[at:at + MOMENT_PIECES]) for at in range(1, len(pieces) - MOMENT_PIECES + 1)]
            at = scores.index(max(scores)) + 1
            best = (self.place, max(scores), pieces[at:at + MOMENT_PIECES])
            self.recent.append(best[2])
        self.place = place
        self.pieces.clear()
        self.motion.clear()
        return best

    def save(self, found: tuple[str, float, list[Piece]], head: bytes) -> str | None:
        """Writes one clip, unless enough livelier ones are kept. The names sort by how lively they are."""
        place, score, pieces = found
        slug = re.sub(r"[^a-z0-9]+", "-", place.lower()).strip("-")[:40]
        clips = sorted(self.folder.glob("*.mp4"))
        same = [clip for clip in clips if clip.stem[6:].startswith(f"{slug}-2")]
        name = f"{min(99999, round(score * 10)):05d}-{slug}-{time.strftime('%Y%m%d-%H%M%S', time.gmtime())}.mp4"
        crowd = same if len(same) >= SAME_PLACE else clips if len(clips) >= MOMENTS else []
        if crowd and name < crowd[0].name:
            return None
        joiner = Joiner(head, FPS)
        data = b"".join(joiner.join(piece) for piece in pieces)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "mpegts", "-i", "pipe:0", "-c", "copy", "-movflags", "+faststart", str(self.folder / name)],
                       input=data, check=True, timeout=60)
        if crowd:
            crowd[0].unlink(missing_ok=True)
        self.kept()
        return name


class Relay:
    def __init__(self, *, streams, stream_id: str, addresses: list[str], login, folder: Path, director=None, directs=lambda: True,
                 until: float, kept=lambda: None, clock=time.time, card=make_card):
        """login() answers a one-use Spawn link. `until` is when this part of the stream ends."""
        self.streams, self.stream_id, self.addresses, self.login = streams, stream_id, addresses, login
        self.director, self.directs, self.until, self.clock, self.card = director, directs, until, clock, card
        self.moments = Moments(folder, kept)
        self.live: deque[Piece] = deque()
        self.live_at: float | None = None
        self.machine: dict = {}
        self.source = 0
        self.fill: deque[Piece] = deque()
        self.filling = False
        self.gaps = 0
        self.cookies: list[dict] | None = None  # the sign-in that works now. It is only ever in this memory
        self.links: deque[float] = deque(maxlen=LINKS)

    # ---- the machine's side

    def _allowed(self, connection, request):
        key = (request.headers.get("Authorization") or "").removeprefix("Bearer ")
        now = self.streams.rented(self.stream_id)["now"]
        if not key or not now or now["key"] != mark(key):
            return connection.respond(HTTPStatus.UNAUTHORIZED, "")
        return None

    async def _receive(self, socket) -> None:
        self.source += 1
        mine, cutter = self.source, Cutter()
        with contextlib.suppress(ConnectionClosed, ValueError):
            async for message in socket:
                if mine != self.source:
                    return  # a newer connection has taken over
                if isinstance(message, bytes):
                    for piece in cutter.push(message):
                        self.moments.add(piece)
                        self.live.append(piece)
                    continue
                word = json.loads(message)
                if "login" in word:
                    await socket.send(json.dumps({"login": word["login"], **await self._login(word.get("fresh") is True)}))
                    continue
                if isinstance(word.get("signed"), list):
                    self.cookies = word["signed"]
                    continue
                if "file" in word:
                    await asyncio.to_thread(self._file, word)
                    continue
                await self._word(word)

    def _file(self, word: dict) -> None:
        """A picture or a report that explains a machine. It comes from a stranger's computer, so it is only stored and shown."""
        name, data = str(word["file"]), str(word.get("data", ""))
        if not FILE.fullmatch(name) or len(data) > 400_000:
            return
        folder = self.moments.folder / "checks"
        folder.mkdir(exist_ok=True)
        with contextlib.suppress(ValueError, OSError):
            (folder / f"{self.stream_id[-6:]}-{name}").write_bytes(base64.b64decode(data, validate=True))
            self.moments.kept()

    async def _login(self, fresh: bool = False) -> dict:
        if self.cookies and not fresh:
            return {"cookies": self.cookies}
        self.cookies, now = None, self.clock()
        if len(self.links) == LINKS and now - self.links[0] < LINKS_SECONDS:
            return {"error": "LOGIN_LINK_LIMIT"}
        self.links.append(now)
        try:
            return {"url": await asyncio.to_thread(self.login)}
        except GameError as error:
            return {"error": error.code}

    async def _word(self, word: dict) -> None:
        if word.get("alive"):  # it says nothing about the picture
            if self.director:
                self.director.hear({"alive": True})
            return
        self.machine.update({name: word[name] for name in ("state", "place", "card", "tried", "way", "been", "last_problem", "failed") if name in word})
        if isinstance(word.get("motion"), (int, float)):
            self.moments.moved(float(word["motion"]))
        if isinstance(word.get("place"), str):
            print(f"now at: {word['place'][:60]}", flush=True)
            if found := self.moments.arrive(word["place"][:60]):
                self._saving = asyncio.create_task(asyncio.to_thread(self._save, found))
        if self.director:
            self.director.hear({**word, "state": self.machine.get("state")})

    def _save(self, found) -> None:
        try:
            self.moments.save(found, self.head)
        except (OSError, subprocess.SubprocessError) as error:
            print(f"keeping a moment failed: {type(error).__name__}", flush=True)

    # ---- on air

    def _filler(self) -> Piece:
        if not self.fill:
            self.fill.extend(self.cards)
            for clip in list(self.moments.recent)[::-1]:
                self.fill.extend(clip)
        return self.fill.popleft()

    async def run(self) -> str:
        """Returns why this part ended."""
        self.head, self.cards = await asyncio.to_thread(self.card)
        joiner, outputs = Joiner(self.head, FPS), []
        async with contextlib.AsyncExitStack() as stack:
            def go_on_air() -> None:
                for address in self.addresses:
                    outputs.append(Output(address))
                    stack.push_async_callback(outputs[-1].close)

            # Nothing goes out before the first real picture of the game. A relay that is started again, or that follows
            # another, goes on at once, with the card if it has to.
            if self.streams.aired(self.stream_id):
                go_on_air()
            looking = asyncio.create_task(self._look(outputs))
            stack.callback(looking.cancel)
            began = time.monotonic()
            while not looking.done():
                await asyncio.sleep(0.1)
                now = time.monotonic()
                piece = None
                if self.live:
                    while len(self.live) > 5:
                        self.live.popleft()
                    piece, self.live_at, self.filling = self.live.popleft(), now, False
                    if self.addresses and not outputs:
                        self.streams.air(self.stream_id)
                        go_on_air()
                elif (self.live_at is None or now - self.live_at > GAP_SECONDS) and joiner.seconds < now - began + 1:
                    if not self.filling:
                        self.filling, self.gaps = True, self.gaps + (self.live_at is not None)
                        self.fill.clear()
                    piece = self._filler()
                if piece:
                    data = joiner.join(piece)
                    for output in outputs:
                        output.put(data)
            # The last stop has no next one that would save it. In a check that is the club.
            if found := self.moments.arrive(""):
                await asyncio.to_thread(self._save, found)
            return looking.result()

    async def _look(self, outputs: list[Output]) -> str:
        while True:
            why = None
            if self.streams.ended(self.stream_id):
                why = "STOPPED"
            if self.director and self.directs():
                why = await asyncio.to_thread(self.director.look) or why
                if why:
                    self.streams.end(self.stream_id, why)
            if why or self.clock() >= self.until:
                return why or "PART_OVER"
            view = self.director.view() if self.director else {}
            if not view.get("machine"):
                self.machine = {}
            self.streams.beat(self.stream_id, {
                "state": "live" if not self.filling and self.live_at else "getting a camera ready" if self.live_at is None else "changing cameras",
                "outputs": [output.state for output in outputs] or ["waiting for a real picture"] * len(self.addresses), "gaps": self.gaps, "film": self.machine, **view,
            })
            await asyncio.sleep(LOOK_SECONDS)

    def listen(self, host: str = "0.0.0.0", port: int = PORT):
        return serve(self._receive, host, port, process_request=self._allowed, max_size=1 << 20, ping_timeout=20)

"""The relay with real FFmpeg: pieces from different senders, a lost machine, a lost output. Nothing leaves the computer."""

import asyncio
import base64
import functools
import json
import shutil
import socket
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

import websockets

from spawn_lattice_stream import relay as relaying
from spawn_lattice_stream.encoder import shape
from spawn_lattice_stream.game import GameError
from spawn_lattice_stream.policy import FPS, SIZE
from spawn_lattice_stream.relay import Moments, Output, Relay
from spawn_lattice_stream.splice import PACKET, Cutter, Joiner, tables
from spawn_lattice_stream.streams import Streams, mark
from tests.helpers import Store

FFMPEG = shutil.which("ffmpeg")


@functools.cache
def made(tone: int, seconds: int, late: int = 0) -> bytes:
    """Video as a machine would send it. `late` starts its clock somewhere else."""
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"testsrc2=s={SIZE[0]}x{SIZE[1]}:r={FPS}", "-f", "lavfi", "-i", f"sine=f={tone}:r=48000",
         "-t", str(seconds), "-output_ts_offset", str(late), *shape(FPS, SIZE[2]), "pipe:1"], stdout=subprocess.PIPE, check=True).stdout


@functools.cache
def card():
    return relaying.make_card()


def times(path, kind):
    said = subprocess.run(["ffprobe", "-v", "error", "-select_streams", kind, "-show_entries", "packet=dts_time", "-of", "csv=p=0", str(path)], capture_output=True, text=True).stdout
    return [float(line.strip(",")) for line in said.split()]


def errors(path):
    return subprocess.run(["ffmpeg", "-v", "warning", "-i", str(path), "-f", "null", "-"], capture_output=True, text=True).stderr


@unittest.skipUnless(FFMPEG, "needs FFmpeg")
class Splicing(unittest.TestCase):
    def test_pieces_of_every_sender_make_one_steady_stream(self):
        head, cards = card()
        one, two = Cutter().push(made(440, 13, 5000)), Cutter().push(made(880, 10, 93_000))  # the second clock wraps on the way
        self.assertEqual(tables(made(440, 13, 5000)), head)
        joiner = Joiner(head, FPS)
        pieces = cards + one[1:4] + cards[:1] + two + cards + one[:2]
        with tempfile.TemporaryDirectory() as folder:
            source, out = Path(folder, "all.ts"), Path(folder, "all.flv")
            source.write_bytes(b"".join(joiner.join(piece) for piece in pieces))
            said = subprocess.run(["ffmpeg", "-v", "warning", "-i", str(source), "-c", "copy", str(out)], capture_output=True, text=True).stderr
            self.assertEqual((said, errors(out)), ("", ""))
            self.assertEqual(joiner.seconds, len(pieces) * 3)
            for kind in "va":
                at = times(out, kind)
                steps = [b - a for a, b in zip(at, at[1:])]
                self.assertGreater(min(steps), 0, kind)
                self.assertLess(max(steps), 0.05, kind)
            self.assertEqual(len(times(out, "v")), len(pieces) * 90)

    def test_bytes_may_come_in_any_portions(self):
        data = made(440, 13, 5000)
        whole, cutter, found = Cutter().push(data), Cutter(), []
        for at in range(0, len(data), 1000):
            found += cutter.push(data[at:at + 1000])
        self.assertEqual([piece.bytes() for piece in found], [piece.bytes() for piece in whole])
        self.assertEqual([piece.frames for piece in whole], [90] * 4)
        with self.assertRaises(ValueError):
            Cutter().push(b"x" * PACKET)


@unittest.skipUnless(FFMPEG, "needs FFmpeg")
class OnAir(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        with socket.socket() as free:
            free.bind(("127.0.0.1", 0))
            self.target = f"rtmp://127.0.0.1:{free.getsockname()[1]}/live/verysecretkey"
        self.streams = Streams(Store())
        self.id = self.streams.accept({"hours": 1, "send": True})
        self.streams.remember(self.id, {"now": {"id": 1, "key": mark("k1")}, "bad": [], "failed": 0})

    def receiver(self, name):
        process = subprocess.Popen(["ffmpeg", "-loglevel", "quiet", "-y", "-listen", "1", "-i", self.target, "-c", "copy", str(self.folder / name)], stdin=subprocess.DEVNULL)
        self.addCleanup(process.wait)
        self.addCleanup(process.kill)
        return process

    def relay(self, seconds, **more):
        return Relay(streams=self.streams, stream_id=self.id, addresses=[self.target], login=lambda: "https://www.spawn.co/in/once", folder=self.folder / "moments",
                     until=time.time() + seconds, card=card, **more)

    async def film(self, port, tone, seconds, key="k1", words=()):
        """A machine: sends its video at the speed it plays."""
        data = made(tone, seconds)
        async with websockets.connect(f"ws://127.0.0.1:{port}", additional_headers={"Authorization": f"Bearer {key}"}) as line:
            for word in words:
                await line.send(json.dumps(word))
            began, size = time.monotonic(), PACKET * 350
            for at in range(0, len(data), size):
                await asyncio.sleep(max(0, began + at / len(data) * seconds - time.monotonic()))
                await line.send(data[at:at + size])

    def test_nothing_goes_out_before_the_first_real_picture(self):
        job = self.relay(9)

        async def go():
            async with job.listen("127.0.0.1", 0) as server:
                running = asyncio.create_task(job.run())
                await asyncio.sleep(3)
                self.assertEqual(self.streams.view(self.id)["on_air"]["outputs"], ["waiting for a real picture"])
                self.assertFalse(self.streams.aired(self.id))
                await self.film(server.sockets[0].getsockname()[1], 440, 4)
                self.assertTrue(self.streams.aired(self.id))
                await running
        card(), made(440, 4)
        asyncio.run(go())

    def test_one_sign_in_serves_every_machine(self):
        asked = []
        job = self.relay(9)
        job.login = lambda: asked.append(1) or "https://www.spawn.co/in/once"

        async def go():
            first = await job._login()
            job.cookies = [{"name": "session", "value": "v"}]  # as the machine hands it back
            again = await job._login()
            return first, again, [await job._login(True) for _ in range(4)]
        first, again, fresh = asyncio.run(go())
        self.assertEqual((first, again), ({"url": "https://www.spawn.co/in/once"}, {"cookies": [{"name": "session", "value": "v"}]}))
        self.assertEqual((fresh[1], fresh[-1], len(asked)), ({"url": "https://www.spawn.co/in/once"}, {"error": "LOGIN_LINK_LIMIT"}, 3))
        self.assertNotIn("value", json.dumps(dict(self.streams.store)), "a sign-in is never stored")

    def test_a_machine_can_leave_pictures_and_reports_and_nothing_else(self):
        job, data = self.relay(9), base64.b64encode(b"x").decode()
        for name in ("m1-lattice-screen.jpg", "m2-report.txt", "../a.jpg", "a.html", "a.mp4", "A.jpg"):
            job._file({"file": name, "data": data})
        job._file({"file": "big.jpg", "data": "A" * 400_004})
        kept = sorted(path.name[7:] for path in (self.folder / "moments" / "checks").iterdir())
        self.assertEqual(kept, ["m1-lattice-screen.jpg", "m2-report.txt"])

    def test_viewers_never_see_a_gap_when_a_machine_dies(self):
        card(), made(440, 13), made(880, 13)
        receiver, job = self.receiver("out.flv"), self.relay(48)

        async def go():
            async with job.listen("127.0.0.1", 0) as server:
                port = server.sockets[0].getsockname()[1]
                running = asyncio.create_task(job.run())
                await asyncio.sleep(4)
                await self.film(port, 440, 13, words=[{"state": "live", "place": "room A", "motion": 1}])  # then it is gone
                await asyncio.sleep(12)
                self.assertEqual(self.streams.view(self.id)["on_air"]["state"], "changing cameras")
                await self.film(port, 880, 13)
                self.assertEqual(self.streams.view(self.id)["on_air"]["state"], "live")
                return await running
        self.assertEqual(asyncio.run(go()), "PART_OVER")
        receiver.wait(10)
        out = self.folder / "out.flv"
        self.assertEqual(errors(out), "")
        for kind in "va":
            at = times(out, kind)
            self.assertLess(max(b - a for a, b in zip(at, at[1:])), 0.05)
            self.assertGreater(at[-1], 40)

    def test_an_output_that_drops_comes_back_and_never_shows_its_key(self):
        first = self.receiver("first.flv")

        async def go():
            joiner, output = Joiner(card()[0], FPS), Output(self.target)
            for turn in range(9):
                if turn == 4:
                    first.kill()
                    first.wait()
                    self.second = self.receiver("second.flv")
                output.put(joiner.join(card()[1][turn % 3]))
                await asyncio.sleep(1)
            why = output.why
            await output.close()
            return why
        self.assertNotIn("verysecretkey", asyncio.run(go()))
        self.second.wait(10)
        self.assertGreater(len(times(self.folder / "second.flv", "v")), 80)

    def test_only_the_machine_in_use_gets_in_and_gets_a_login_link(self):
        links = iter(["https://www.spawn.co/in/once", GameError("TOKEN_REFUSED")])

        def login():
            link = next(links)
            if isinstance(link, Exception):
                raise link
            return link
        job = self.relay(5)
        job.login = login

        async def go():
            async with job.listen("127.0.0.1", 0) as server:
                address = f"ws://127.0.0.1:{server.sockets[0].getsockname()[1]}"
                for headers in ({}, {"Authorization": "Bearer other"}):
                    with self.assertRaises(websockets.InvalidStatus):
                        await websockets.connect(address, additional_headers=headers)
                async with websockets.connect(address, additional_headers={"Authorization": "Bearer k1"}) as line:
                    said = []
                    for number in (1, 2):
                        await line.send(json.dumps({"login": number}))
                        said.append(json.loads(await line.recv()))
                    return said
        self.assertEqual(asyncio.run(go()), [{"login": 1, "url": "https://www.spawn.co/in/once"}, {"login": 2, "error": "TOKEN_REFUSED"}])

    def test_the_liveliest_seconds_of_each_stop_are_kept(self):
        head = card()[0]
        pieces = Cutter().push(made(440, 31))
        moments = Moments(self.folder / "moments")
        moments.arrive("club floor")
        for n, piece in enumerate(pieces):
            moments.moved(50 if n in (3, 4, 5) else 1)
            moments.add(piece)
        place, score, best = moments.arrive("room B")
        self.assertEqual((place, len(best), score), ("club floor", 6, 153))
        self.assertIsNone(moments.arrive("room C"), "too short a stop")
        names = [moments.save((place, score + n, best), head) for n in (0, 1, 2, 3)]
        self.assertIsNone(moments.save((place, 1, best), head), "four livelier ones are kept")
        self.assertTrue(moments.save((place, 900, best), head).startswith("09000-club-floor-"))
        left = sorted(path.name for path in (self.folder / "moments").iterdir())
        self.assertEqual((len(left), names[0] in left), (4, False))
        self.assertEqual(len(times(self.folder / "moments" / left[0], "v")), 540)


if __name__ == "__main__":
    unittest.main()

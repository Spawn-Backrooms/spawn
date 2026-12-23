"""The real Chrome and FFmpeg against a stand-in game and a local receiver. Nothing leaves the computer.

    SPAWN_LATTICE_STREAM_TEST_CHROME=/path/to/chrome python -m unittest tests.test_live
"""

import asyncio
import functools
import http.server
import json
import os
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import unittest
from pathlib import Path

from spawn_lattice_stream.broadcast import Broadcast
from spawn_lattice_stream.chrome import Chrome
from spawn_lattice_stream.game import CONSTELLATION, RAIL, Lattice
from tests.helpers import SECRET, service, wait_for

CHROME = os.environ.get("SPAWN_LATTICE_STREAM_TEST_CHROME", "")
HERE = Path(__file__).parent
SIZE = (1280, 720, 4000)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def serve(test, handler):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    test.addCleanup(server.shutdown)
    return f"http://127.0.0.1:{server.server_port}"


def probe(path, *args):
    done = subprocess.run(["ffprobe", "-v", "quiet", *args, "-of", "json", str(path)], capture_output=True, text=True, check=True)
    return json.loads(done.stdout)


@unittest.skipUnless(CHROME and shutil.which("ffmpeg"), "needs Chrome and FFmpeg")
class Live(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.site = serve(self, functools.partial(Quiet, directory=str(HERE)))
        with socket.socket() as free:
            free.bind(("127.0.0.1", 0))
            self.target = f"rtmp://127.0.0.1:{free.getsockname()[1]}/live/testkey"

    def receiver(self, name):
        process = subprocess.Popen(
            ["ffmpeg", "-loglevel", "quiet", "-y", "-listen", "1", "-i", self.target, "-c", "copy", str(self.folder / name)],
            stdin=subprocess.DEVNULL,
        )
        self.addCleanup(process.wait)
        self.addCleanup(process.kill)
        return process

    def stream(self, seconds, pages, during=None, side=0):
        site = self.site

        class Game:
            shown = 0

            def __init__(self, chrome):
                self.chrome = chrome

            async def show(self, _scene):
                await self.chrome.open(f"{site}/lattice_stand_in.html?{pages[min(Game.shown, len(pages) - 1)]}")
                Game.shown += 1
                await asyncio.sleep(1)

            async def look(self):
                return {"game": True, "refused": None}

        began, self.beats = time.monotonic(), []
        job = Broadcast(
            open_chrome=lambda: Chrome(CHROME, "software", *SIZE[:2], 30, side), open_game=Game, target=self.target, size=SIZE, fps=30,
            scenes=["constellation"], scene_seconds=300, seconds_left=lambda: seconds - (time.monotonic() - began),
            beat=self.beats.append, trouble_seconds=6, side=side,
        )

        async def go():
            side = asyncio.create_task(during()) if during else None
            end = await job.run()
            if side:
                await side
            return end
        return asyncio.run(go()), job.counts

    def test_picture_sound_and_a_lost_connection(self):
        first = self.receiver("first.flv")

        async def cut():
            await asyncio.sleep(13)
            first.kill()
            first.wait()
            await asyncio.sleep(1)
            self.second = self.receiver("second.flv")

        end, counts = self.stream(32, [""], cut)
        self.assertEqual((end, counts["game_reloads"], counts["chrome_restarts"]), ("TIME_UP", 0, 0))
        self.assertGreaterEqual(counts["reconnects"], 1)
        self.assertTrue(wait_for(lambda: self.second.poll() is not None), "FFmpeg said goodbye")
        path = self.folder / "second.flv"
        video, audio = sorted(probe(path, "-show_streams")["streams"], key=lambda s: s["codec_type"], reverse=True)
        self.assertEqual((video["codec_name"], video["width"], video["height"], video["r_frame_rate"]), ("h264", 1280, 720, "30/1"))
        self.assertEqual((audio["codec_name"], audio["channels"]), ("aac", 2))
        packets = probe(path, "-select_streams", "v", "-show_entries", "packet=pts_time,flags")["packets"]
        keys = [float(packet["pts_time"]) for packet in packets if "K" in packet["flags"]]
        self.assertGreater(len(keys), 2)
        for a, b in zip(keys, keys[1:]):
            self.assertAlmostEqual(b - a, 3.0, delta=0.05)
        said = subprocess.run(["ffmpeg", "-i", str(path), "-vn", "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
        self.assertGreater(float(said.split("mean_volume: ")[1].split(" dB")[0]), -30, "the page's own sound is in the stream")

    def test_a_frozen_then_a_black_game_is_reloaded(self):
        self.receiver("out.flv")
        end, counts = self.stream(28, ["frozen&rail", "black&frozen&rail", "rail"], side=RAIL)
        self.assertEqual((end, counts), ("TIME_UP", {"game_reloads": 2, "reconnects": 0, "chrome_restarts": 0}))
        self.assertEqual(self.beats[-1]["state"], "live")
        path = self.folder / "out.flv"
        self.assertTrue(wait_for(lambda: probe(path, "-show_streams").get("streams")))
        video = next(s for s in probe(path, "-show_streams")["streams"] if s["codec_type"] == "video")
        self.assertEqual((video["width"], video["height"]), SIZE[:2])
        edge = subprocess.run(["ffmpeg", "-v", "quiet", "-sseof", "-3", "-i", str(path), "-frames:v", "1", "-vf", "crop=8:720:1272:0,scale=1:1,format=gray",
                               "-f", "rawvideo", "-"], capture_output=True).stdout
        self.assertEqual(len(edge), 1)
        self.assertLess(edge[0], 200, "Spawn's rail is outside the picture")

    def test_the_welcome_card_is_closed_and_all_rooms_shown(self):
        inside = "document.querySelector('iframe').contentWindow"

        async def go():
            async with Chrome(CHROME, "software", 1280, 720, 30) as chrome:
                game = Lattice(chrome, "sak_x", lambda _token, _scene: f"{self.site}/lattice_page_stand_in.html")
                await game.show(CONSTELLATION)
                self.assertEqual(await chrome.run(chrome.game, f"{inside}.eval('place')"), "all")
                self.assertEqual(await game.look(), {"game": True, "refused": None})
                await chrome.run(chrome.game, f"{inside}.eval('go(\\'floor\\')')")
                self.assertEqual([(await game.look())["refused"] for _ in range(3)], [None, None, "VIEW_LOST"])
        asyncio.run(go())

    def test_stream_mode_is_used_when_the_game_has_it(self):
        inside = "document.querySelector('iframe').contentWindow"

        async def go():
            async with Chrome(CHROME, "software", 1280, 720, 30, RAIL) as chrome:
                game = Lattice(chrome, "sak_x", lambda _token, _scene: f"{self.site}/lattice_page_stand_in.html?stream")
                await game.show(CONSTELLATION)
                self.assertEqual(await chrome.run(chrome.game, f"{inside}.eval('place')"), "stream")
                self.assertEqual([(await game.look())["refused"] for _ in range(4)], [None] * 4)
                await chrome.run(chrome.game, f"{inside}.eval('go(\\'one\\')')")
                self.assertEqual([(await game.look())["refused"] for _ in range(3)], [None, None, "VIEW_LOST"])
        asyncio.run(go())

    def test_chrome_explains_its_graphics(self):
        async def go():
            async with Chrome(CHROME, "software", 1280, 720, 30, log=True) as chrome:
                return await chrome.graphics()
        said = asyncio.run(go())
        self.assertIn("Graphics Feature Status", said)
        self.assertIn("SwiftShader", said)

    def test_the_phone_page_starts_and_stops(self):
        api, calls = service(time.time)
        page = Path(HERE.parent, "spawn_lattice_stream", "remote.html").read_bytes()

        class Control(Quiet):
            def do_GET(self):
                if self.path == "/":
                    return self.answer(200, page, "text/html")
                return self.pass_on()

            def do_POST(self):
                self.pass_on()

            def pass_on(self):
                body = self.rfile.read(int(self.headers.get("content-length") or 0))
                headers = {key.lower(): value for key, value in self.headers.items()}
                code, content = api.handle(self.command, self.path, headers, body)
                self.answer(code, json.dumps(content).encode(), "application/json")

            def answer(self, code, body, kind):
                self.send_response(code)
                self.send_header("content-type", kind)
                self.send_header("content-length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        site, shots = serve(self, Control), os.environ.get("SPAWN_LATTICE_STREAM_TEST_SHOTS")

        async def go():
            async with Chrome(CHROME, "software", 390, 780, 30) as chrome:
                async def until(script):
                    for _ in range(100):
                        if await chrome.run(chrome.game, script):
                            return
                        await asyncio.sleep(0.1)
                    self.fail(f"never true: {script}")

                async def unlock(secret):
                    await until("!!document.getElementById('unlock') && !unlock.hidden")
                    await chrome.run(chrome.game, f"document.getElementById('secret').value = {json.dumps(secret)}; unlock.requestSubmit()")

                async def shot(name):
                    if shots:
                        Path(shots, name).write_bytes(await chrome.picture())
                await chrome.open(site + "/")
                await unlock("wrong" * 10)
                await unlock(SECRET)
                await until("now.textContent === 'Off' && !start.disabled")
                await shot("off.png")
                await chrome.run(chrome.game, "start.click()")
                await until("now.textContent === 'Starting' && start.hidden && !stop.hidden")
                api.streams.beat(calls["spawned"][0][0], {"state": "live"})
                await chrome.open(site + "/")
                await until("now.textContent === 'Live'")
                await shot("live.png")
                await chrome.run(chrome.game, "document.getElementById('stop').click()")
                await until("now.textContent === 'Off' && more.textContent.startsWith('You stopped it.')")
        asyncio.run(go())
        self.assertEqual(([round(s) for _, s in calls["spawned"]], calls["stopped"]), ([7200], ["fc-1"]))


if __name__ == "__main__":
    unittest.main()

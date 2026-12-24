"""The real Chrome and FFmpeg against a stand-in game, a pretend Vast.ai and a local receiver. Nothing leaves the computer.

    SPAWN_LATTICE_STREAM_TEST_CHROME=/path/to/chrome python -m unittest tests.test_live
"""

import asyncio
import contextlib
import functools
import http.server
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from spawn_lattice_stream import graphics
from spawn_lattice_stream.broadcast import Broadcast
from spawn_lattice_stream.chrome import Chrome
from spawn_lattice_stream.director import Director
from spawn_lattice_stream.game import SIDE, Lattice
from spawn_lattice_stream.machine import Line
from spawn_lattice_stream.machine import run as film
from spawn_lattice_stream.relay import Relay
from tests.helpers import REAL_DRIVER, SECRET, FakeVast, ask, broken_driver, service, wait_for

PACKAGE = Path(__file__).parents[1] / "spawn_lattice_stream"
CHROME = os.environ.get("SPAWN_LATTICE_STREAM_TEST_CHROME", "")
HERE = Path(__file__).parent
SIZE = (1280, 720, 3000)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


class Spawn(Quiet):
    """The stand-in for spawn.co: the world's page, the page that asks before it signs in, and the pieces of the game."""

    def do_GET(self):
        path = self.path.split("?")[0]
        if path.startswith("/api/agent/v1/login-link/open"):
            return self.page(b"""<title>Sign in</title><p>Sign this browser in as @@lattice_cam?</p><button onclick="location = 'about:blank'">Not me</button>
                <button onclick="document.cookie = 'who=cam; path=/'; location = '/@backroom/lattice?signin&gpu&' + location.search.slice(1)">Yes, sign in</button>""")
        if path == "/@backroom/lattice":
            return self.page((HERE / "lattice_page_stand_in.html").read_bytes())
        if path == "/testcard.html":
            return self.page((PACKAGE / "testcard.html").read_bytes())
        return super().do_GET()

    def page(self, body):
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def serve(test, handler):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    test.addCleanup(server.server_close)
    test.addCleanup(server.shutdown)
    return f"http://127.0.0.1:{server.server_port}"


def probe(path, *args):
    done = subprocess.run(["ffprobe", "-v", "quiet", *args, "-of", "json", str(path)], capture_output=True, text=True, check=True)
    return json.loads(done.stdout)


def control(api):
    """The control service over HTTP, as Modal serves it."""
    page = Path(HERE.parent, "spawn_lattice_stream", "remote.html").read_bytes()

    class Control(Quiet):
        def do_GET(self):
            return self.answer(200, page, "text/html") if self.path == "/" else self.pass_on()

        def do_POST(self):
            self.pass_on()

        def pass_on(self):
            body = self.rfile.read(int(self.headers.get("content-length") or 0))
            code, content = api.handle(self.command, self.path, {key.lower(): value for key, value in self.headers.items()}, body)
            raw = isinstance(content, bytes)
            self.answer(code, content if raw else json.dumps(content).encode(), "application/octet-stream" if raw else "application/json")

        def answer(self, code, body, kind):
            self.send_response(code)
            self.send_header("content-type", kind)
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
    return Control


@unittest.skipUnless(CHROME and shutil.which("ffmpeg"), "needs Chrome and FFmpeg")
class Live(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.site = serve(self, functools.partial(Spawn, directory=str(HERE)))
        with socket.socket() as free:
            free.bind(("127.0.0.1", 0))
            self.port = free.getsockname()[1]

    def receiver(self, name, address):
        process = subprocess.Popen(["ffmpeg", "-loglevel", "quiet", "-y", *address, "-c", "copy", str(self.folder / name)], stdin=subprocess.DEVNULL)
        self.addCleanup(process.wait)
        self.addCleanup(process.kill)
        return process

    def machine_receiver(self, name):
        return self.receiver(name, ["-i", f"tcp://127.0.0.1:{self.port}?listen"])

    def patient_receiver(self, name):
        """Takes one connection after another, as the machine's own receiver does. A reload of the game starts a new one."""
        listening = socket.create_server(("127.0.0.1", self.port))
        self.addCleanup(listening.close)

        def take():
            with contextlib.suppress(OSError), open(self.folder / name, "wb") as out:
                while True:
                    line, _ = listening.accept()
                    while data := line.recv(65536):
                        out.write(data)
                        out.flush()
        threading.Thread(target=take, daemon=True).start()

    def stream(self, seconds, pages, during=None, side=0):
        site = self.site

        class Game:
            shown = 0

            def __init__(self, chrome):
                self.chrome = chrome

            async def show(self):
                await self.chrome.open(f"{site}/lattice_stand_in.html?{pages[min(Game.shown, len(pages) - 1)]}")
                Game.shown += 1
                await asyncio.sleep(1)

            async def look(self):
                return {"game": True, "refused": None}

            async def close(self):
                pass

        began, self.beats = time.monotonic(), []
        job = Broadcast(
            open_chrome=lambda: Chrome(CHROME, "software", *SIZE[:2], 30, side), open_game=Game, target=f"tcp://127.0.0.1:{self.port}", size=SIZE, fps=30,
            seconds_left=lambda: seconds - (time.monotonic() - began), beat=self.beats.append, trouble_seconds=6, side=side, sure_seconds=4,
        )

        async def go():
            other = asyncio.create_task(during()) if during else None
            end = await job.run()
            if other:
                await other
            return end
        return asyncio.run(go()), job.counts

    def test_picture_sound_and_a_lost_connection(self):
        first = self.machine_receiver("first.ts")

        async def cut():
            await asyncio.sleep(20)
            first.kill()
            first.wait()
            self.second = self.machine_receiver("second.ts")

        end, counts = self.stream(40, [""], cut)
        self.assertEqual((end, counts["game_reloads"], counts["chrome_restarts"]), ("TIME_UP", 0, 0))
        self.assertGreaterEqual(counts["reconnects"], 1)
        self.assertTrue(wait_for(lambda: self.second.poll() is not None), "FFmpeg finished")
        path = self.folder / "second.ts"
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
        self.patient_receiver("out.ts")
        end, counts = self.stream(48, ["frozen&later=9&rail", "black&frozen&later=9&rail", "rail"], side=SIDE)
        self.assertEqual((end, counts), ("TIME_UP", {"game_reloads": 2, "reconnects": 0, "chrome_restarts": 0}))
        self.assertEqual(self.beats[-1]["state"], "live")
        path = self.folder / "out.ts"
        self.assertTrue(wait_for(lambda: probe(path, "-show_streams").get("streams")))
        edge = subprocess.run(["ffmpeg", "-v", "quiet", "-sseof", "-3", "-i", str(path), "-frames:v", "1", "-vf", "crop=8:720:1272:0,scale=1:1,format=gray",
                               "-f", "rawvideo", "-"], capture_output=True).stdout
        self.assertEqual(len(edge), 1)
        self.assertLess(edge[0], 200, "Spawn's rail is outside the picture")

    def tour(self, query, seconds, pace=0.1):
        """The real tour in the stand-in game. Answers where it went, by its own account and by the game's."""
        places = []

        async def link(_fresh):
            return {"url": f"{self.site}/lattice_page_stand_in.html?{query}"}

        async def go():
            async with Chrome(CHROME, "software", 1280, 720, 30) as chrome:
                game = Lattice(chrome, link, places.append, pace=pace)
                await game.show()
                await asyncio.sleep(seconds)
                look = await game.look()
                been = await chrome.run(chrome.game, "document.querySelector('iframe').contentWindow.been")
                shut = await chrome.run(chrome.game, "window.shut === true")
                await game.close()
                return look, been, shut
        return places, *asyncio.run(go())

    def test_the_tour_goes_through_rooms_and_dances_in_the_club(self):
        places, look, been, shut = self.tour("", 45)
        self.assertEqual((look["game"], look["refused"]), (True, None))
        self.assertTrue(shut, "Spawn's own card over the game was closed")
        self.assertEqual(places[:5], ["room INDEX-09", "room CLIPS-00", "club door", "club floor", "room GRAIN-02"])
        self.assertEqual([stop for stop in been if stop in ("dance", "bridge", "club")][:3], ["bridge", "club", "dance"])

    def test_a_shut_club_does_not_stop_the_tour(self):
        places, look, been, _ = self.tour("nopass", 35)
        self.assertEqual(look["refused"], None)
        self.assertNotIn("bridge", been)
        self.assertIn("the club was closed to us", places)
        self.assertEqual(places[3:5], ["room GRAIN-02", "room INDEX-09"], "it goes on to the next rooms")

    def test_a_whole_stream_from_hire_to_x_with_a_machine_that_dies(self):
        """Control page, director, two machines one after the other, the relay and X, all real but the renting and the game."""
        receiver = self.receiver("x.flv", ["-listen", "1", "-i", f"rtmp://127.0.0.1:{self.port}/x/key"])
        vast, site = FakeVast(), self.site
        api, _ = service(time.time)
        stream_id = ask(api, "POST", "/v1/start", {"hours": 1, "send": True})[1]["stream_id"]
        hub, streams = serve(self, control(api)), api.streams
        places, links = [], []

        def login():
            links.append(1)
            return f"{site}/lattice_page_stand_in.html?signed"

        class Game(Lattice):
            def __init__(self, chrome, link, arrived, **more):
                super().__init__(chrome, link, lambda place: (places.append(place), arrived(place)), pace=0.25, **more)

        async def machine(env):
            async with Line(env["SPAWN_LATTICE_HUB"], env["SPAWN_LATTICE_KEY"]) as line:
                return await film(line, CHROME, float(env["SPAWN_LATTICE_UNTIL"]), ["software-screen"], Game, card={"chip": re.compile("")})

        async def go():
            relay = Relay(streams=streams, stream_id=stream_id, addresses=[f"rtmp://127.0.0.1:{self.port}/x/key"], login=login,
                          folder=self.folder / "moments", director=Director(streams, stream_id, vast, 9.5, "start", hub), until=time.time() + 600)
            async with relay.listen("127.0.0.1", 0) as server:
                streams.open_feed(stream_id, 0, f"ws://127.0.0.1:{server.sockets[0].getsockname()[1]}")
                running, states = asyncio.create_task(relay.run()), []

                async def until(count, state, seconds):
                    for _ in range(seconds * 2):
                        await asyncio.sleep(0.5)
                        view = streams.view(stream_id)["on_air"] or {}
                        states.append(view.get("state"))
                        if len(vast.rents) >= count and view.get("state") == state:
                            return
                    self.fail(f"never {state}: {view}")
                for _ in range(100):
                    await asyncio.sleep(0.1)
                    if vast.rents:
                        break
                first = asyncio.create_task(machine(vast.rents[0]["env"]))
                await until(1, "live", 60)
                await asyncio.sleep(30)
                first.cancel()  # the host pulls the plug
                await until(1, "changing cameras", 20)
                for _ in range(120):
                    await asyncio.sleep(0.5)
                    if len(vast.rents) == 2:
                        break
                second = asyncio.create_task(machine(vast.rents[1]["env"]))
                await until(2, "live", 60)
                await asyncio.sleep(8)
                ask(api, "POST", "/v1/stop", {})
                return await asyncio.wait_for(running, 30), await asyncio.wait_for(second, 40)
        with mock.patch("spawn_lattice_stream.relay.MOMENT_PIECES", 1):  # this tour is too fast for a clip's usual 18 seconds
            with mock.patch("spawn_lattice_stream.game.ORIGIN", site), mock.patch("spawn_lattice_stream.machine.is_spawn", lambda _url: True), \
                    mock.patch("spawn_lattice_stream.machine.SIZE", SIZE), mock.patch("spawn_lattice_stream.relay.SIZE", SIZE):
                self.assertEqual(asyncio.run(go()), ("TIME_UP", "STOPPED"))
        self.assertEqual((streams.view(stream_id)["reason"], vast.alive), ("STOPPED", {}))
        self.assertEqual(len(links), 1, "the second machine used the first one's sign-in")
        receiver.wait(10)
        packets = probe(self.folder / "x.flv", "-select_streams", "v", "-show_entries", "packet=dts_time")["packets"]
        at = [float(packet["dts_time"]) for packet in packets]
        self.assertLess(max(b - a for a, b in zip(at, at[1:])), 0.05, "X never saw a gap")
        self.assertGreater(at[-1], 80)
        self.assertGreater(len(list((self.folder / "moments").glob("*.mp4"))), 0)
        self.assertIn("room INDEX-09", places)
        if keep := os.environ.get("SPAWN_LATTICE_STREAM_TEST_SHOTS"):
            shutil.copytree(self.folder, keep, dirs_exist_ok=True)

    def test_a_private_check_that_shows_the_game_passes(self):
        """One machine that tries two ways to draw. Spawn asks before it signs in, the game draws with WebGPU, and only one way shows it."""
        self.check("", "CHECK_PASSED")

    def test_a_private_check_that_stays_on_the_loading_screen_fails(self):
        self.check("stuck", "STILL_LOADING")

    @unittest.skipUnless(REAL_DRIVER and shutil.which("gcc") and shutil.which("eu-stack"), "needs a compiler and Mesa's Vulkan driver")
    def test_a_private_check_survives_a_driver_that_hangs(self):
        """What ended the check of 23 December 2026. The first way hangs for longer than a silent machine is kept, and the next one still films."""
        with broken_driver("vkCreateDevice", who="disable-gpu-sandbox"), mock.patch("spawn_lattice_stream.director.SILENT_SECONDS", 15):
            graphics.ready()
            self.check("", "CHECK_PASSED", "screen")
        words = next(self.folder.glob("*/checks/*-m1-report.txt")).read_text()
        for sign in ("no answer in 30 s at begin()", "nvidia_driver_goes_wrong", 'software-screen: {"chip": "google swiftshader', '"lattice": "SHOWN"', "== End ("):
            self.assertIn(sign, words)

    def check(self, query, verdict, first="software-no-screen"):
        vast, links = FakeVast(), []
        api, _ = service(time.time, checked=False)
        stream_id = ask(api, "POST", "/v1/start", {})[1]["stream_id"]
        hub, streams, folder = serve(self, control(api)), api.streams, self.folder / (query or "passes")

        def login():
            links.append(1)
            return f"{self.site}/api/agent/v1/login-link/open?{query}"

        async def go():
            relay = Relay(streams=streams, stream_id=stream_id, addresses=[], login=login, folder=folder, director=Director(streams, stream_id, vast, 9.5, "start", hub),
                          until=time.time() + 300)
            async with relay.listen("127.0.0.1", 0) as server:
                streams.open_feed(stream_id, 0, f"ws://127.0.0.1:{server.sockets[0].getsockname()[1]}")
                running = asyncio.create_task(relay.run())
                while not vast.rents:
                    await asyncio.sleep(0.1)
                env = vast.rents[0]["env"]
                async with Line(env["SPAWN_LATTICE_HUB"], env["SPAWN_LATTICE_KEY"]) as line:
                    reason = await film(line, CHROME, float(env["SPAWN_LATTICE_UNTIL"]), [first, "software-screen"],
                                        functools.partial(Lattice, pace=0.25, load_seconds=12), film_seconds=16, card={"chip": re.compile("swiftshader")})
                    line.report.add("End", reason)
                    line.say({"state": "done"} if reason == "ENOUGH" else {"state": "failed", "failed": reason})
                    await asyncio.wait_for(running, 30)
        with mock.patch("spawn_lattice_stream.game.ORIGIN", self.site), mock.patch("spawn_lattice_stream.machine.is_spawn", lambda _url: True), \
                mock.patch("spawn_lattice_stream.machine.SIZE", SIZE), mock.patch("spawn_lattice_stream.game.is_spawn", lambda _url: True), \
                mock.patch("spawn_lattice_stream.relay.MOMENT_PIECES", 1):
            asyncio.run(go())
        self.assertEqual((streams.view(stream_id)["reason"], vast.alive, len(vast.rents), len(links)), (verdict, {}, 1, 1))
        if not query:
            self.assertTrue(list(folder.glob("*-club-*.mp4")), "the last stop is kept too")
        kept = {path.name[7:] for path in (folder / "checks").iterdir()}
        self.assertLessEqual({f"m1-trouble-{first}.txt" if first == "screen" else f"m1-card-{first}.jpg", "m1-card-software-screen.jpg", "m1-card-software-screen.txt",
                              "m1-lattice-software-screen.jpg", "m1-report.txt"}, kept)
        self.assertEqual("m1-lattice-software-screen.txt" in kept, bool(query), "a failure comes with Chrome's own report")
        self.assertEqual((streams.check() or {}).get("way"), None if query else "software-screen")
        if keep := os.environ.get("SPAWN_LATTICE_STREAM_TEST_SHOTS"):
            shutil.copytree(folder / "checks", Path(keep, verdict), dirs_exist_ok=True)

    def test_the_phone_page_starts_and_stops(self):
        kept = ["00120-club-floor-20261223-120000.mp4"]
        api, calls = service(time.time, x_keys=1, moments=lambda: kept, read=lambda name: b"what machine 1 said" if name.endswith("txt") else b"clip")
        site, shots = serve(self, control(api)), os.environ.get("SPAWN_LATTICE_STREAM_TEST_SHOTS")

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
                await until("now.textContent === 'Off' && !live.disabled && hours.options[4].disabled && !hours.options[3].disabled")
                await shot("off.png")
                await chrome.run(chrome.game, "check.click()")
                await until("now.textContent === 'Starting' && check.hidden && live.hidden && !document.getElementById('stop').hidden")
                api.streams.beat(calls["spawned"][0], {"state": "live", "outputs": [], "film": {"place": "club floor"},
                                 "machine": {"card": "RTX 3060", "place": "Quebec, CA", "usd_per_hour": 0.058}, "note": ""})
                await chrome.open(site + "/")
                await until("now.textContent === 'Filming' && more.textContent.includes('Now at: club floor. RTX 3060 in Quebec, CA')")
                await until("document.querySelector('#clips button').textContent === '\u25b6 club floor'")
                await shot("live.png")
                await chrome.run(chrome.game, "document.querySelector('#clips button').click()")
                await until("!!document.querySelector('#clips video')")
                await until("copy.hidden || document.getElementById('copy').hidden")
                kept.append(f"checks/{calls['spawned'][0][-6:]}-m1-report.txt")
                await chrome.run(chrome.game, "navigator.clipboard.write = async ([item]) => { window.pasted = await (await item.getType('text/plain')).text(); }; refresh()")
                await until("!document.getElementById('copy').hidden")
                await chrome.run(chrome.game, "document.getElementById('copy').click()", gesture=True)
                await until("(window.pasted || '').includes('######## m1 ########\\nwhat machine 1 said') && pasted.startsWith('LATTICE CHECK stream_')")
                await until("document.getElementById('copy').textContent.startsWith('Copied')")
                await shot("report.png")
                await chrome.run(chrome.game, "document.getElementById('stop').click()")
                await until("now.textContent === 'Off' && more.textContent.startsWith('You stopped it.')")
        asyncio.run(go())
        self.assertEqual((len(calls["spawned"]), calls["swept"], api.streams.get(calls["spawned"][0])["send"]), (1, 1, False))


if __name__ == "__main__":
    unittest.main()

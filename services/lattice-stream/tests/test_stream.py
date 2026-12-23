import asyncio
import io
import json
import unittest
import urllib.error

from spawn_lattice_stream.broadcast import Broadcast, Watch
from spawn_lattice_stream.chrome import ChromeError
from spawn_lattice_stream.encoder import Encoder, command, destination
from spawn_lattice_stream.game import GameError, Lattice, login_link, path_for, side_for

LOUD = bytes(range(100, 164)) * 36


class Destination(unittest.TestCase):
    def test_only_cloudflare(self):
        key = "a" * 40
        self.assertEqual(destination("rtmps://live.cloudflare.com:443/live/", key), f"rtmps://live.cloudflare.com:443/live/{key}")
        for url in ("rtmp://live.cloudflare.com:443/live/", "rtmps://live.cloudflare.com.evil.test:443/live/", "rtmps://va.pscp.tv:443/x", ""):
            with self.subTest(url=url), self.assertRaises(ValueError):
                destination(url, key)
        for bad in ("", "short", "a" * 40 + " -f null", "a" * 20 + "/../x"):
            with self.subTest(key=bad), self.assertRaises(ValueError) as caught:
                destination("rtmps://live.cloudflare.com:443/live/", bad)
            self.assertNotIn(bad or "never", str(caught.exception))

    def test_the_shape_cloudflare_and_x_ask_for(self):
        args = command("rtmps://x", 1920, 1080, 30, 6000)
        for name, value in [("-g", "90"), ("-bf", "0"), ("-b:v", "6000k"), ("-c:v", "libx264"), ("-c:a", "aac"), ("-b:a", "128k")]:
            self.assertEqual(args[args.index(name) + 1], value)
        self.assertEqual(args[-1], "rtmps://x", "one output, last, so a lost connection ends FFmpeg")
        self.assertIn("fps=30,scale=1920:1080,format=yuv420p", args)

    def test_spawns_rail_is_cut_off_only_where_nothing_else_is_lost(self):
        self.assertEqual((side_for(["constellation"]), side_for(["constellation", "004"])), (64, 0))
        self.assertIn("fps=30,scale=2048:1080,crop=1920:1080,format=yuv420p", command("rtmps://x", 1920, 1080, 30, 6000, 64))


class Links(unittest.TestCase):
    def answer(self, content):
        seen = []

        def opener(request, timeout):
            seen.append(request)
            if isinstance(content, Exception):
                raise content
            return io.BytesIO(json.dumps(content).encode())
        return opener, seen

    def test_asks_spawn_for_a_link_into_the_scene(self):
        opener, seen = self.answer({"url": "https://www.spawn.co/in/once"})
        self.assertEqual(login_link("sak_x", "004", opener), "https://www.spawn.co/in/once")
        self.assertEqual(seen[0].full_url, "https://www.spawn.co/api/agent/v1/login-link")
        self.assertEqual(json.loads(seen[0].data), {"next": "/@backroom/lattice?linkQuery=room%3D004"})
        self.assertEqual(path_for("constellation"), "/@backroom/lattice")

    def test_refuses_a_link_that_leaves_spawn(self):
        for content in ({"url": "https://evil.test/"}, {"url": "http://www.spawn.co/"}, {"url": "https://www.spawn.co@evil.test/"}, {}, [], {"url": 3}):
            with self.subTest(content=content), self.assertRaises(GameError):
                login_link("sak_x", "004", self.answer(content)[0])

    def test_a_refused_token_is_final_and_never_shown(self):
        opener, _ = self.answer(urllib.error.HTTPError("https://www.spawn.co", 401, "no", {}, None))
        with self.assertRaises(GameError) as caught:
            login_link("sak_x", "004", opener)
        self.assertEqual(caught.exception.code, "TOKEN_REFUSED")
        self.assertNotIn("sak_x", str(caught.exception))


class Looks(unittest.TestCase):
    def test_black_frozen_and_live(self):
        def last(looks):
            watch = Watch(5)
            return [watch.add(look) for look in looks][-1]
        self.assertEqual(last([bytes(2304)] * 5), "BLACK")
        self.assertEqual(last([LOUD] * 5), "FROZEN")
        self.assertIsNone(last([LOUD] * 4), "too soon to say")
        self.assertIsNone(last([LOUD] * 4 + [LOUD[1:] + LOUD[:1]]))
        dark = bytes(2300) + bytes([200] * 4)
        self.assertIsNone(last([dark, bytes(2304)] * 3), "a dark but moving scene is fine")


class FakeEncoder:
    made: list = []
    works = True

    def __init__(self, target, *_shape):
        FakeEncoder.made.append(self)
        self.sending = FakeEncoder.works
        self.broken = None if FakeEncoder.works else "refused"

    async def start(self, _media):
        pass

    async def stop(self):
        self.sending = False


class FakeChrome:
    def __init__(self, look):
        self.next_look, self.alive, self.n = look, True, 0

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_exc):
        pass

    async def record(self, _bitrate):
        return asyncio.Queue()

    async def look(self):
        self.n += 1
        return self.next_look(self.n)


class FakeGame:
    def __init__(self, fails=None):
        self.fails, self.shown = fails, []

    async def show(self, scene):
        self.shown.append(scene)
        if self.fails:
            raise GameError(self.fails)

    async def look(self):
        return {"game": True, "refused": None}


class Loop(unittest.TestCase):
    """The repair rules, with time running 50 times faster."""

    def setUp(self):
        FakeEncoder.made, FakeEncoder.works = [], True

    def run_it(self, *, look=lambda n: LOUD if n % 2 else LOUD[::-1], game=None, chrome=None, scenes=("constellation",), **more):
        real = asyncio.sleep
        clock = [1000.0]

        async def fast(seconds):
            clock[0] += seconds
            await real(0)
        from unittest import mock
        self.game, beats = game or FakeGame(), []
        options = {"seconds_left": lambda: 1000 + 1200 - clock[0], "stopped": lambda: False, "scene_seconds": 300, **more}
        with mock.patch("spawn_lattice_stream.broadcast.asyncio.sleep", fast), \
                mock.patch("spawn_lattice_stream.broadcast.time.monotonic", lambda: clock[0]):
            job = Broadcast(
                open_chrome=chrome or (lambda: FakeChrome(look)), open_game=lambda _c: self.game, target="t", size=(1920, 1080, 6000),
                fps=30, scenes=list(scenes), beat=beats.append, encoder=FakeEncoder, **options,
            )
            with self.assertNoLogs():
                end = asyncio.run(job.run())
        self.took, self.job, self.beats = clock[0] - 1000, job, beats
        return end

    def test_runs_to_its_deadline_and_reports(self):
        self.assertEqual(self.run_it(), "TIME_UP")
        self.assertEqual((len(FakeEncoder.made), self.game.shown), (1, ["constellation"]))
        self.assertGreater(len(self.beats), 100)
        self.assertEqual(self.beats[-1]["state"], "live")

    def test_a_game_that_reloads_into_black_forever_stops_costing_money(self):
        self.assertEqual(self.run_it(look=lambda _n: bytes(2304)), "GAME_UNAVAILABLE")
        self.assertLess(self.took, 700)
        self.assertGreater(self.job.counts["game_reloads"], 5)

    def test_cloudflare_refusing_stops_costing_money(self):
        FakeEncoder.works = False
        self.assertEqual(self.run_it(), "CLOUDFLARE_REFUSED")
        self.assertLess(self.took, 200)
        self.assertLess(len(FakeEncoder.made), 20, "it backs off")

    def test_what_waiting_cannot_fix_ends_at_once(self):
        for code in ("TOKEN_REFUSED", "NO_GRAPHICS"):
            self.assertEqual(self.run_it(game=FakeGame(code)), code)
            self.assertLess(self.took, 5)
            self.assertEqual(FakeEncoder.made, [], "nothing was sent")

    def test_an_unreachable_game_is_tried_for_ten_minutes(self):
        self.assertEqual(self.run_it(game=FakeGame("NO_GAME")), "GAME_UNAVAILABLE")
        self.assertTrue(600 < self.took < 700, self.took)

    def test_chrome_is_replaced(self):
        starts = []

        def chrome():
            starts.append(1)
            made = FakeChrome(lambda n: LOUD if n % 2 else LOUD[::-1])
            if len(starts) == 1:
                async def gone():
                    raise ChromeError("gone")
                made.look = gone
            return made
        self.assertEqual(self.run_it(chrome=chrome), "TIME_UP")
        self.assertEqual((len(starts), self.job.counts["chrome_restarts"]), (2, 1))

    def test_a_tour_moves_on(self):
        self.assertEqual(self.run_it(scenes=("constellation", "004", "027")), "TIME_UP")
        self.assertEqual(self.game.shown[:4], ["constellation", "004", "027", "constellation"])

    def test_a_stop_modal_missed_is_found(self):
        self.assertEqual(self.run_it(stopped=lambda: True), "STOPPED")
        self.assertLess(self.took, 15)


class SignIn(unittest.TestCase):
    def test_signs_in_again_when_the_session_is_lost(self):
        class Page:
            game = "session"
            says = ["ok"] * 8 + ["log in, or open the link in a browser you use yourself"] * 5 + ["ok"] * 8

            def __init__(self):
                self.opened, self.pressed = [], []

            async def open(self, url):
                self.opened.append(url)

            async def press(self, key):
                self.pressed.append(key)

            async def run(self, _session, script):
                if "wanted" in script:
                    return {"all": True, "every": True, "map": False, "any": True, "stream": False, "clear": False}
                said = self.says.pop(0)
                return {"game": said == "ok", "host": "www.spawn.co", "says": "" if said == "ok" else said}
        from unittest import mock
        page, links = Page(), []

        def link(_token, scene):
            links.append(scene)
            return "https://www.spawn.co/in/once"

        async def go():
            game = Lattice(page, "sak_x", link)
            for _ in range(2):
                page.says = page.says[3:] if len(page.opened) else page.says
                await game.show("constellation")
        real = asyncio.sleep
        with mock.patch("spawn_lattice_stream.game.asyncio.sleep", lambda _s: real(0)):
            asyncio.run(go())
        self.assertEqual(links, ["constellation", "constellation"])
        self.assertEqual(page.opened[1], "https://www.spawn.co/@backroom/lattice")
        self.assertEqual(page.pressed, [])


class Secrets(unittest.TestCase):
    def test_the_stream_key_never_reaches_the_log(self):
        async def go():
            encoder = Encoder("rtmp://127.0.0.1:9/live/verysecretkey", 320, 180, 30, 500)
            await encoder.start(asyncio.Queue())
            for _ in range(100):
                if not encoder.running:
                    break
                await asyncio.sleep(0.05)
                encoder._process.stdin.close()
            await encoder.stop()
            return " ".join(encoder.log) + str(encoder.broken)
        self.assertNotIn("verysecretkey", asyncio.run(go()))


if __name__ == "__main__":
    unittest.main()

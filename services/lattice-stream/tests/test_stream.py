import asyncio
import io
import itertools
import json
import unittest
import urllib.error
from unittest import mock

from spawn_lattice_stream.broadcast import Broadcast, Watch
from spawn_lattice_stream.chrome import ChromeError
from spawn_lattice_stream.encoder import command
from spawn_lattice_stream.game import DISTRICTS, GameError, Lattice, login_link, route

LOUD = bytes(range(100, 164)) * 36


class Shape(unittest.TestCase):
    def test_what_x_asks_for(self):
        args = command("tcp://x", 1920, 1080, 30, 4500, 96)
        for name, value in [("-g", "90"), ("-bf", "0"), ("-b:v", "4500k"), ("-c:v", "libx264"), ("-c:a", "aac"), ("-b:a", "128k"), ("-f", "webm")]:
            self.assertEqual(args[args.index(name) + 1], value)
        self.assertEqual(args[-1], "tcp://x", "one output, last, so a lost connection ends FFmpeg")
        self.assertIn("fps=30,scale=2112:1080,crop=1920:1080", args, "the edges with Spawn's and the game's buttons are cut off")


class Links(unittest.TestCase):
    def answer(self, content):
        seen = []

        def opener(request, timeout):
            seen.append(request)
            if isinstance(content, Exception):
                raise content
            return io.BytesIO(json.dumps(content).encode())
        return opener, seen

    def test_asks_spawn_for_a_link_into_lattice(self):
        opener, seen = self.answer({"url": "https://www.spawn.co/in/once"})
        self.assertEqual(login_link("sak_x", opener), "https://www.spawn.co/in/once")
        self.assertEqual(seen[0].full_url, "https://www.spawn.co/api/agent/v1/login-link")
        self.assertEqual(json.loads(seen[0].data), {"next": "/@backroom/lattice"})

    def test_refuses_a_link_that_leaves_spawn(self):
        for content in ({"url": "https://evil.test/"}, {"url": "http://www.spawn.co/"}, {"url": "https://www.spawn.co@evil.test/"}, {}, [], {"url": 3}):
            with self.subTest(content=content), self.assertRaises(GameError):
                login_link("sak_x", self.answer(content)[0])

    def test_a_refused_token_is_final_and_never_shown(self):
        opener, _ = self.answer(urllib.error.HTTPError("https://www.spawn.co", 401, "no", {}, None))
        with self.assertRaises(GameError) as caught:
            login_link("sak_x", opener)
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
        self.fails, self.shown = fails, 0

    async def show(self):
        self.shown += 1
        if self.fails:
            raise GameError(self.fails)

    async def look(self):
        return {"game": True, "refused": None}

    async def close(self):
        pass


class Loop(unittest.TestCase):
    """The repair rules, with time running 50 times faster."""

    def setUp(self):
        FakeEncoder.made, FakeEncoder.works = [], True

    def run_it(self, *, look=lambda n: LOUD if n % 2 else LOUD[::-1], game=None, chrome=None, **more):
        real = asyncio.sleep
        clock = [1000.0]

        async def fast(seconds):
            clock[0] += seconds
            await real(0)
        self.game, beats = game or FakeGame(), []
        options = {"seconds_left": lambda: 1000 + 1200 - clock[0], "stopped": lambda: False, **more}
        with mock.patch("spawn_lattice_stream.broadcast.asyncio.sleep", fast), \
                mock.patch("spawn_lattice_stream.broadcast.time.monotonic", lambda: clock[0]):
            job = Broadcast(
                open_chrome=chrome or (lambda: FakeChrome(look)), open_game=lambda _c: self.game, target="t", size=(1920, 1080, 6000),
                fps=30, beat=beats.append, encoder=FakeEncoder, **options,
            )
            with self.assertNoLogs():
                end = asyncio.run(job.run())
        self.took, self.job, self.beats = clock[0] - 1000, job, beats
        return end

    def test_runs_to_its_deadline_and_reports(self):
        self.assertEqual(self.run_it(), "TIME_UP")
        self.assertEqual((len(FakeEncoder.made), self.game.shown), (1, 1))
        self.assertGreater(len(self.beats), 100)
        self.assertEqual(self.beats[-1]["state"], "live")

    def test_a_game_that_reloads_into_black_forever_stops_costing_money(self):
        self.assertEqual(self.run_it(look=lambda _n: bytes(2304)), "GAME_UNAVAILABLE")
        self.assertLess(self.took, 700)
        self.assertGreater(self.job.counts["game_reloads"], 5)

    def test_a_picture_that_cannot_leave_stops_costing_money(self):
        FakeEncoder.works = False
        self.assertEqual(self.run_it(), "SEND_FAILED")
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

    def test_a_stop_is_found(self):
        self.assertEqual(self.run_it(stopped=lambda: True), "STOPPED")
        self.assertLess(self.took, 15)


class Page:
    """Answers the two scripts that `game` runs in the page."""
    game = "session"

    def __init__(self, says):
        self.says, self.opened, self.keys = says, [], []

    async def open(self, url):
        self.opened.append(url)

    async def press(self, key, seconds=0):
        self.keys.append(key)

    async def run(self, _session, script):
        if "'roles'" in script:
            return {"pressed": False, "names": ["\u25ce Atlas M"]}
        said = self.says.pop(0) if self.says else "ok"
        return {"game": said == "ok", "says": "" if said == "ok" else said}


class SignIn(unittest.TestCase):
    def test_signs_in_again_when_the_session_is_lost(self):
        page, links = Page(["ok"] * 5 + ["log in, or open the link in a browser you use yourself"] * 5), []

        async def link():
            links.append(1)
            return "https://www.spawn.co/in/once"

        async def go():
            game = Lattice(page, link)
            await game.show()
            await game.close()
            await game.show()
            await game.close()
        real = asyncio.sleep
        with mock.patch("spawn_lattice_stream.game.asyncio.sleep", lambda _s: real(0)):
            asyncio.run(go())
        self.assertEqual(len(links), 2)
        self.assertEqual(page.opened[1], "https://www.spawn.co/@backroom/lattice")

    def test_a_tour_that_gets_nowhere_asks_for_a_reload(self):
        async def go():
            game = Lattice(Page([]), None, pace=0.001)
            game.tour = asyncio.create_task(game._tour())
            await asyncio.wait({game.tour}, timeout=20)
            return await game.look()
        real = asyncio.sleep
        with mock.patch("spawn_lattice_stream.game.asyncio.sleep", lambda _s: real(0)):
            self.assertEqual(asyncio.run(go())["refused"], "TOUR_STUCK")


class Route(unittest.TestCase):
    def test_every_district_many_rooms_and_the_club_early_and_often(self):
        stops = list(itertools.islice(route(), 200))
        self.assertEqual({name for kind, name in stops if kind == "orbit"}, set(DISTRICTS))
        clubs = [at for at, (kind, _) in enumerate(stops) if kind == "club"]
        self.assertEqual(clubs[0], 4)
        self.assertLess(max(b - a for a, b in zip(clubs, clubs[1:])), 20)
        self.assertGreater(sum(kind == "room" for kind, _ in stops), 130)


if __name__ == "__main__":
    unittest.main()

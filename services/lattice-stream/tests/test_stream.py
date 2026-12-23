import asyncio
import contextlib
import io
import itertools
import json
import re
import unittest
import urllib.error
from unittest import mock

from spawn_lattice_stream.broadcast import Broadcast, Watch
from spawn_lattice_stream.chrome import ChromeError
from spawn_lattice_stream.encoder import command
from spawn_lattice_stream.game import STUCK_SECONDS, GameError, Lattice, login_link, route

LOUD = bytes((at * 37 + at * at) % 200 for at in range(2304))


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

    def test_too_many_links_have_their_own_name(self):
        with self.assertRaises(GameError) as caught:
            login_link("sak_x", self.answer(urllib.error.HTTPError("https://www.spawn.co", 429, "no", {}, None))[0])
        self.assertEqual(caught.exception.code, "LOGIN_LINK_LIMIT")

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
        self.assertGreater(self.game.shown, 5)
        self.assertEqual(FakeEncoder.made, [], "none of it was sent")

    def test_a_picture_that_cannot_leave_stops_costing_money(self):
        FakeEncoder.works = False
        self.assertEqual(self.run_it(), "SEND_FAILED")
        self.assertLess(self.took, 200)
        self.assertLess(len(FakeEncoder.made), 20, "it backs off")

    def test_what_waiting_cannot_fix_ends_at_once(self):
        for code in ("TOKEN_REFUSED", "NO_GRAPHICS", "NOT_SIGNED_IN", "LOGIN_LINK_LIMIT", "NO_GAME"):
            self.assertEqual(self.run_it(game=FakeGame(code)), code)
            self.assertLess(self.took, 5)
            self.assertEqual(FakeEncoder.made, [], "nothing was sent")

    def test_an_unreachable_game_is_tried_for_ten_minutes(self):
        self.assertEqual(self.run_it(game=FakeGame("NOT_LOADED")), "GAME_UNAVAILABLE")
        self.assertTrue(600 < self.took < 700, self.took)

    def test_nothing_is_sent_before_the_picture_is_the_game(self):
        for look, code in ((lambda _n: bytes(2304), "BLANK_PICTURE"), (lambda _n: LOUD, "STILL_PICTURE")):
            told = []

            async def verified(_chrome, problem, told=told):
                told.append(problem)
            self.assertEqual(self.run_it(look=look, verified=verified), code)
            self.assertEqual((told, FakeEncoder.made), ([code], []), "another way of drawing gets its turn")

    def test_a_check_ends_after_enough_of_the_real_picture(self):
        told = []

        async def verified(_chrome, problem):
            told.append(problem)
        self.assertEqual(self.run_it(verified=verified, enough=150), "ENOUGH")
        self.assertEqual(told, [None])
        self.assertTrue(150 < self.took < 200, self.took)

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
    """Answers the scripts that `game` runs in the page. Each word is what the page is for half a second."""
    game = "session"

    def __init__(self, words):
        self.words, self.opened, self.keys, self.pressed, self.took = words, [], [], [], None

    async def open(self, url):
        self.opened.append(url)

    async def press(self, key, seconds=0):
        self.keys.append(key)

    async def cookies(self, _origin):
        return [{"name": "session", "value": "v"}]

    async def take_cookies(self, cookies):
        self.took = cookies

    async def run(self, _session, script, gesture=False):
        if "'roles'" in script:
            return {"pressed": False, "names": ["\u25ce Atlas M"]}
        if "pressed: found" in script:
            self.pressed.append(1)
            return {"pressed": "Sign in", "names": ["Cancel", "Sign in"]}
        word = self.words.pop(0) if self.words else "world"
        return {"game": word in ("world", "cover", "guest"), "cover": word == "cover", "shown": False, "says": "",
                "all": "This game needs a reload. It can\u2019t visit a creator\u2019s world as a guest." if word == "guest" else "Lattice",
                "path": "/api/agent/v1/login-link/open" if word == "asks" else "/@backroom/lattice"}


class SignIn(unittest.TestCase):
    def show(self, words, answers=None, times=1):
        self.page, self.fresh, self.shared = Page(words), [], []
        answers = answers or [{"url": "https://www.spawn.co/in/once"}] * 9

        async def link(fresh):
            self.fresh.append(fresh)
            return answers.pop(0)

        async def go():
            game = Lattice(self.page, link, signed=self.shared.append)
            for _ in range(times):
                await game.show()
                await game.close()
        real = asyncio.sleep
        with mock.patch("spawn_lattice_stream.game.asyncio.sleep", lambda _s: real(0)), contextlib.redirect_stdout(io.StringIO()):
            asyncio.run(go())

    def test_says_yes_when_spawn_asks_before_it_signs_in(self):
        self.show(["asks"] * 4 + ["cover"] * 3)
        self.assertEqual((len(self.page.pressed), self.fresh), (1, [False]))
        self.assertEqual(self.shared, [[{"name": "session", "value": "v"}]], "the next machine can use this sign-in")

    def test_an_earlier_sign_in_needs_no_link(self):
        self.show(["cover"], [{"cookies": [{"name": "session", "value": "old"}]}])
        self.assertEqual(self.page.took, [{"name": "session", "value": "old"}])
        self.assertEqual(self.page.opened, ["https://www.spawn.co/@backroom/lattice"])

    def test_one_new_link_when_the_sign_in_no_longer_works(self):
        self.show(["guest"] * 10 + ["cover"], [{"cookies": [{"name": "session", "value": "old"}]}, {"url": "https://www.spawn.co/in/once"}])
        self.assertEqual(self.fresh, [False, True])

    def test_a_guest_card_is_never_taken_for_the_game(self):
        with self.assertRaises(GameError) as caught:
            self.show(["guest"] * 40)
        self.assertEqual((caught.exception.code, self.shared), ("NOT_SIGNED_IN", []))

    def test_the_loading_screen_is_never_taken_for_the_game(self):
        for words, code in ((["cover"] * 999, "STILL_LOADING"), (["world"] * 999, "NO_COVER_SEEN"), (["nothing"] * 999, "NOT_LOADED")):
            with self.assertRaises(GameError) as caught:
                self.show(words)
            self.assertEqual(caught.exception.code, code)

    def test_a_reload_needs_no_new_sign_in(self):
        self.show(["cover"] + ["world"] * 4 + ["cover"], times=2)
        self.assertEqual(len(self.fresh), 1)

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
    def test_from_room_to_room_with_the_club_soon_and_often(self):
        self.assertEqual("".join(stop[0] for stop in itertools.islice(route(), 18)), "rrc" + "rrrrc" * 3)

    def club_time(self, share):
        """The share of two hours spent in the club, with a door that lets the streamer in and clock time that costs nothing."""
        clock, inside, real = [0.0], [0.0], asyncio.sleep

        async def sleep(seconds):
            clock[0] += seconds
            inside[0] += seconds * (page.place == "club")
            await real(0)

        class Door(Page):
            place = "floor"

            async def press(self, key, seconds=0):
                await sleep(seconds)
                self.place = "club" if self.place == "bridge" and key == "w" else self.place

            async def run(self, _session, script, gesture=False):
                if "'roles'" not in script:
                    return True
                names = {"floor": ["Atlas M"], "atlas": ["Fly to club", "Next: INDEX-09"], "bridge": ["Fly back"], "club": ["X Dance", "Fly back"]}[self.place]
                wanted = json.loads(script.rsplit("})(", 1)[1][:-1])
                hit = next((name for name in names if wanted and re.search(wanted, name, re.I)), None)
                self.place = {"Atlas M": "atlas", "Fly to club": "bridge", "Next: INDEX-09": "floor", "Fly back": "floor"}.get(hit, self.place)
                return {"pressed": bool(hit), "names": names}
        page = Door([])

        async def go():
            game = Lattice(page, None, club_share=share)
            game.tour = asyncio.create_task(game._tour())
            stuck = 0.0
            while clock[0] < 7200 and not game.tour.done():
                await real(0)
                stuck = max(stuck, clock[0] - game.moved)
            self.assertFalse(game.tour.done())
            await game.close()
            return stuck
        with mock.patch("spawn_lattice_stream.game.asyncio.sleep", sleep), mock.patch("spawn_lattice_stream.game.time.monotonic", lambda: clock[0]):
            self.assertLess(asyncio.run(go()), STUCK_SECONDS, "a long stay is not taken for a tour that got stuck")
        return inside[0] / clock[0]

    def test_the_club_gets_its_share_of_the_time(self):
        for share in (0.3, 0.5, 0.7):
            self.assertAlmostEqual(self.club_time(share), share, delta=0.08)
        self.assertEqual(self.club_time(0), 0)


if __name__ == "__main__":
    unittest.main()

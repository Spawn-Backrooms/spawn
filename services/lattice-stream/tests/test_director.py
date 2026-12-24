import json
import unittest
from unittest import mock

from spawn_lattice_stream import director as directing
from spawn_lattice_stream import vast as market
from spawn_lattice_stream.director import Director
from spawn_lattice_stream.streams import Streams, mark
from spawn_lattice_stream.vast import Vast, VastError, cost, pick
from tests.helpers import Clock, FakeVast, Store


class Hiring(unittest.TestCase):
    def setUp(self):
        self.clock, self.vast = Clock(), FakeVast()
        self.streams = Streams(Store(), self.clock)
        self.id = self.streams.accept({"hours": 47.5, "send": True})
        self.director = self.direct()
        patch = mock.patch.object(directing.time, "sleep", lambda _s: None)
        patch.start()
        self.addCleanup(patch.stop)

    def direct(self, budget=9.5):
        return Director(self.streams, self.id, self.vast, budget, "start", "https://hub", self.clock)

    def go(self, seconds, word=None, step=5):
        """Time passes with the machine saying the same thing, until something ends the stream."""
        for _ in range(int(seconds / step)):
            self.clock.at += step
            if word:
                self.director.hear(word)
            if why := self.director.look():
                return why
        return None

    def test_two_days_on_one_machine_cost_what_was_planned(self):
        planned = cost(self.vast.market[0], 47.5 * 3600, 4900)
        self.assertEqual(self.go(48 * 3600, {"state": "live"}, 30), "TIME_UP")
        self.assertEqual((len(self.vast.rents), self.vast.alive), (1, {}))
        self.assertAlmostEqual(self.streams.spent(), planned, delta=0.05)
        self.assertLess(planned, 5)

    def test_the_machine_gets_one_key_of_its_own_and_no_other_secret(self):
        self.director.look()
        env = self.vast.rents[0]["env"]
        self.assertEqual(set(env), {"SPAWN_LATTICE_HUB", "SPAWN_LATTICE_KEY", "SPAWN_LATTICE_UNTIL"})
        self.assertEqual(self.streams.rented(self.id)["now"]["key"], mark(env["SPAWN_LATTICE_KEY"]))
        self.assertNotIn(env["SPAWN_LATTICE_KEY"], json.dumps(dict(self.streams.store)))

    def test_a_machine_without_a_driver_is_replaced_within_seconds(self):
        self.director.look()
        self.go(10, {"state": "checking the driver"})
        self.go(5, {"state": "failed", "failed": "NO_DRIVER"})
        self.go(5)
        self.assertEqual([one["offer"] for one in self.vast.rents], [100, 101])
        self.assertEqual(list(self.vast.alive), [1001])

    def test_a_machine_can_say_so_before_it_has_anything_installed(self):
        self.director.look()
        self.streams.fail("NO_DRIVER")
        self.streams.fail("<script>")
        self.go(10)
        self.assertEqual((len(self.vast.rents), self.streams.rented(self.id)["bad"]), (2, [200]))
        self.go(60)
        self.assertEqual(len(self.vast.rents), 2, "the word was about the first machine only")

    def test_a_machine_that_dies_on_air_is_replaced_within_a_minute(self):
        self.director.look()
        self.go(600, {"state": "live"})
        died = self.clock()
        while len(self.vast.rents) == 1:
            self.go(5)
        self.assertLess(self.clock() - died, 60)
        self.assertEqual(self.streams.rented(self.id)["failed"], 0)

    def test_slow_starts_and_lost_pictures_are_given_up_on(self):
        self.director.look()
        self.go(545)
        self.assertEqual(self.streams.rented(self.id)["bad"], [200], "never answered")
        self.go(1150, {"state": "opening the game"})
        self.assertEqual(self.streams.rented(self.id)["bad"], [200, 201], "no picture")
        self.go(60, {"state": "live"})
        self.go(250, {"state": "opening the game"})
        self.assertEqual(self.streams.rented(self.id)["bad"], [200, 201, 202], "lost its picture")

    def test_when_no_machine_works_it_stops_and_has_cost_cents(self):
        end = None
        while not end:
            end = self.go(5, {"state": "failed", "failed": "NO_GRAPHICS"})
        self.assertEqual((end, len(self.vast.rents), self.vast.alive), ("NO_MACHINE_WORKED", 6, {}))
        self.assertLess(self.streams.spent(), 0.5)

    def test_a_refused_account_ends_it_at_once(self):
        self.director.look()
        self.assertEqual(self.go(5, {"failed": "TOKEN_REFUSED"}), "TOKEN_REFUSED")
        self.assertEqual(self.vast.alive, {})

    def test_the_money_is_the_last_word(self):
        self.streams.spend(9.0)
        self.assertIsNone(self.director.look(), "nothing fits two days, so nothing is hired")
        self.assertEqual(self.vast.rents, [])
        self.assertEqual(self.go(1300), "NO_MACHINE_FITS")
        self.streams = Streams(Store(), self.clock)
        self.id = self.streams.accept({"hours": 5, "send": True})
        self.director = self.direct(budget=1.0)
        self.director.look()
        self.streams.spend(0.5)  # as if an earlier machine had been dear
        self.assertEqual(self.go(5 * 3600, {"state": "live"}, 30), "BUDGET_USED")
        self.assertEqual(self.vast.alive, {})
        self.assertLess(self.streams.spent(), 1.0)

    def test_a_hire_whose_answer_is_lost_is_found_and_deleted(self):
        self.vast.lose_answer = True
        self.director.look()
        self.go(70)
        self.assertEqual(len(self.vast.rents), 2)
        self.assertEqual(list(self.vast.alive), [1001])

    def test_a_relay_started_again_keeps_the_machine(self):
        self.director.look()
        self.go(300, {"state": "live"})
        self.director = self.direct()
        self.go(120, {"state": "live"})
        self.assertEqual(len(self.vast.rents), 1)

    def test_vast_being_down_for_a_while_loses_nothing(self):
        self.director.look()
        self.go(100, {"state": "live"})
        self.vast.down = True
        self.assertIsNone(self.go(300, {"state": "live"}))
        self.go(60)
        self.vast.down = False
        self.go(120)
        self.assertEqual(len(self.vast.alive), 1)

    def test_a_stop_and_the_sweep_leave_other_machines_alone(self):
        self.vast.alive[5] = "my own training"
        self.director.look()
        self.streams.end(self.id, "STOPPED")
        self.director.look()
        self.assertEqual(self.vast.alive, {5: "my own training"})


class Market(unittest.TestCase):
    def test_the_cheapest_over_the_whole_time_wins(self):
        def offer(number, usd, up, reliability=0.999):
            return {"id": number, "machine_id": number, "dph_total": usd, "inet_up_cost": up, "reliability": reliability}
        dear_line, fair, shaky, best = offer(1, 0.05, 0.08), offer(2, 0.08, 0.005), offer(3, 0.079, 0.005, 0.99), offer(4, 0.075, 0.005)
        self.assertEqual(pick([dear_line, fair, shaky], 48 * 3600, 4900, 9, set())["id"], 2)
        self.assertEqual(pick([dear_line, fair, best], 48 * 3600, 4900, 9, set())["id"], 4)
        self.assertEqual(pick([dear_line, fair, best], 48 * 3600, 4900, 9, {4})["id"], 2)
        self.assertIsNone(pick([dear_line, fair, best], 48 * 3600, 4900, 3, set()))

    def test_a_driver_that_draws_comes_before_a_lower_price(self):
        def offer(number, driver, usd):
            return {"id": number, "machine_id": number, "dph_total": usd, "driver_version": driver, "reliability": 0.999}
        old, some, good, dear, unnamed = offer(1, "555.58.02", 0.04), offer(2, "570.133.07", 0.05), offer(3, "580.173.02", 0.08), offer(4, "595.99.02", 0.09), offer(5, None, 0.03)
        everything = [old, some, good, dear, unnamed]
        self.assertEqual(pick(everything, 3600, 4900, 9, set())["id"], 3)
        self.assertEqual(pick(everything, 3600, 4900, 9, set(), {"580.173.02"})["id"], 4)
        self.assertEqual(pick([old, some, unnamed], 3600, 4900, 9, set())["id"], 2)
        self.assertEqual(pick([old, unnamed], 3600, 4900, 9, set())["id"], 5)
        self.assertIsNone(pick([old], 3600, 4900, 9, set()), "555 is what never answered")

    def test_what_is_sent_to_vast(self):
        sent = []

        class Answer:
            def __init__(self, body):
                self.body = body

            def __enter__(self):
                return self

            def __exit__(self, *_exc):
                return None

            def read(self):
                return json.dumps(self.body).encode()

        answers = iter([{"offers": [{"id": 7}]}, {"success": True, "new_contract": 42}, {"instances": [{"id": 1, "label": "spawn-lattice-x"}], "next_token": "t"},
                        {"instances": [{"id": 2, "label": None}], "next_token": None}, {"success": False}])

        def opener(request, timeout):
            sent.append((request.get_method(), request.full_url, json.loads(request.data) if request.data else None))
            self.assertNotIn("the-key", request.full_url)
            return Answer(next(answers))
        client = Vast("the-key", opener)
        self.assertEqual(client.offers(3600), [{"id": 7}])
        self.assertEqual(client.rent(7, "spawn-lattice-x", {"A": "b"}, "go"), 42)
        self.assertEqual(client.machines(), [{"id": 1, "label": "spawn-lattice-x"}])
        with self.assertRaises(VastError):
            client.rent(7, "spawn-lattice-x", {}, "go")
        self.assertEqual([one[:2] for one in sent[:4]], [
            ("POST", f"{market.API}/v0/bundles/"), ("PUT", f"{market.API}/v0/asks/7/"), ("GET", f"{market.API}/v1/instances/"),
            ("GET", f"{market.API}/v1/instances/?after_token=t")])
        self.assertEqual(sent[1][2]["env"], {"NVIDIA_DRIVER_CAPABILITIES": "all", "A": "b"})
        self.assertEqual(sent[0][2]["geolocation"], {"notin": ["CN", "RU", "IR"]})


class Check(unittest.TestCase):
    """A private check: one machine that tells all it can, and its own small limit."""

    direct, go = Hiring.direct, Hiring.go

    def setUp(self):
        Hiring.setUp(self)
        self.streams.spend(2.0)
        self.id = self.streams.accept({"hours": 0.75, "send": False})
        self.director = self.direct()

    def test_a_check_that_shows_the_game_is_remembered_and_deletes_its_machine(self):
        self.go(5, {"state": "live", "way": "screen", "card": "RTX 3060, 595.99.02"})
        self.assertEqual(self.go(5, {"state": "done"}), "CHECK_PASSED")
        self.assertEqual((self.vast.alive, self.streams.check()["way"]), ({}, "screen"))

    def test_what_is_wrong_with_the_picture_ends_it_after_one_machine(self):
        for code in ("BLANK_PICTURE", "STILL_LOADING", "NOT_SIGNED_IN", "SETUP_BROKEN"):
            self.id = self.streams.accept({"hours": 0.75, "send": False})
            self.director, hired = self.direct(), len(self.vast.rents)
            self.go(5, {"state": "opening the game"})
            self.assertEqual(self.go(5, {"state": "failed", "failed": code}), code)
            self.assertEqual((self.vast.alive, len(self.vast.rents) - hired, self.streams.check()), ({}, 1, None))

    def test_a_bad_host_does_not_end_it(self):
        self.go(5)
        self.go(5, {"state": "failed", "failed": "NO_DRIVER"})
        self.go(5)
        self.assertEqual(len(self.vast.rents), 2)

    def test_a_long_silent_step_is_no_reason_to_drop_a_machine_that_says_it_is_alive(self):
        """The check of 23 December 2026 lost machines this way, in the middle of its own test."""
        self.director.look()
        self.go(5, {"state": "trying ways to draw"})
        self.assertIsNone(self.go(400, {"alive": True}, 10))
        self.assertEqual((len(self.vast.rents), self.director.heard["state"]), (1, "trying ways to draw"))
        self.go(60)
        self.assertEqual(self.streams.rented(self.id)["history"][0]["end"], "WENT_SILENT", "real silence still counts")

    def test_being_alive_does_not_pass_for_a_picture(self):
        self.go(60, {"state": "live"})
        self.go(260, {"alive": True}, 10)
        self.assertEqual(self.streams.rented(self.id)["history"][0]["end"], "LOST_PICTURE")

    def test_a_driver_that_cannot_draw_is_followed_by_another_version_and_then_it_ends(self):
        for machine, version in zip(self.vast.market, ("555.58.02", "580.95.05", "580.95.05", "570.1", "595.99.02", "595.99.02", "610.1", None)):
            machine["driver_version"] = version
        end = None
        for _ in range(200):
            if end := self.go(5, {"state": "failed", "failed": "NO_WAY_TO_DRAW"}):
                break
        self.assertEqual((end, self.vast.alive), ("NO_MACHINE_WORKED", {}))
        machines = self.streams.view(self.id)["machines"]
        self.assertEqual([one["driver"] for one in machines], ["580.95.05", "595.99.02", "610.1"])
        self.assertEqual({one["end"] for one in machines}, {"NO_WAY_TO_DRAW"})
        self.assertLess(self.streams.spent() - 2.0, 0.31)

    def test_it_never_costs_more_than_its_own_limit(self):
        for machine in self.vast.market:
            machine["dph_total"], machine["inet_up_cost"] = 0.15, 0.10
        end = None
        for _ in range(2000):
            if end := self.go(5, {"state": "opening the game"}):
                break
        self.assertIn(end, ("CHECK_MONEY_USED", "NO_PICTURE", "TIME_UP"))
        self.assertLess(self.streams.spent() - 2.0, 0.31)
        self.assertEqual(self.vast.alive, {})


if __name__ == "__main__":
    unittest.main()

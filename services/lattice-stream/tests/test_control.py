import contextlib
import io
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from spawn_lattice_stream import call
from spawn_lattice_stream.policy import MAX_HOURS, OVERLAP_SECONDS, PART_SECONDS, PARTS, PolicyError, longest, parse_start, part_times, settings
from spawn_lattice_stream.streams import mark
from tests.helpers import Clock, ask, service


class Options(unittest.TestCase):
    def test_a_start_that_says_nothing_is_a_private_check(self):
        self.assertEqual(parse_start(b""), {"hours": 1.0, "send": False})

    def test_refused(self):
        for given, code in [
            ({"hours": 48}, "HOURS_REFUSED"), ({"hours": True}, "HOURS_REFUSED"), ({"hours": float("nan")}, "HOURS_REFUSED"),
            ({"send": "yes"}, "SEND_REFUSED"), ({"hour": 1}, "FIELD_UNKNOWN"), ([], "BODY_REFUSED"),
        ]:
            with self.subTest(given=given), self.assertRaises(PolicyError) as caught:
                parse_start(json.dumps(given).encode())
            self.assertEqual(caught.exception.code, code)

    def test_the_switch_is_off_unless_it_says_true(self):
        for value in (None, "", "True", "1", "yes", "false"):
            self.assertFalse(settings({} if value is None else {"SPAWN_LATTICE_STREAM_ENABLED": value})["enabled"])
        self.assertTrue(settings({"SPAWN_LATTICE_STREAM_ENABLED": "true"})["enabled"])

    def test_two_parts_cover_the_longest_stream_and_neither_passes_a_day(self):
        stream = {"accepted_at": 0, "deadline": MAX_HOURS * 3600}
        first, second = part_times(stream, 0), part_times(stream, 1)
        self.assertEqual(first[1] - second[0], OVERLAP_SECONDS)
        self.assertEqual(second[1], stream["deadline"])
        self.assertTrue(all(end - start < 24 * 3600 for start, end in (first, second)))
        self.assertEqual((longest(0), longest(1), longest(PARTS)), (0, PART_SECONDS, MAX_HOURS * 3600))


class Control(unittest.TestCase):
    def setUp(self):
        self.clock = Clock()

    def test_only_a_fresh_correct_signature_gets_in(self):
        api, calls = service(self.clock)
        self.assertEqual(ask(api, "POST", "/v1/start", {}, secret="x" * 64)[0], 401)
        self.assertEqual(ask(api, "POST", "/v1/start", {}, at=self.clock() - 301)[0], 401)
        self.assertEqual(api.handle("GET", "/v1/status", {}, b"")[0], 401)
        api.config["secret"] = ""
        self.assertEqual(ask(api, "GET", "/v1/status", secret="")[0], 401)
        self.assertEqual(calls["spawned"], [])

    def test_off_or_out_of_money_starts_nothing(self):
        api, calls = service(self.clock, enabled=False)
        self.assertEqual(ask(api, "POST", "/v1/start", {}), (403, {"error": "SERVICE_OFF"}))
        api, calls = service(self.clock)
        api.streams.spend(9.3)
        self.assertEqual(ask(api, "POST", "/v1/start", {}), (409, {"error": "BUDGET_USED"}))
        self.assertEqual(calls["spawned"], [])

    def test_x_needs_a_key_for_each_broadcast(self):
        for keys, hours, code in [(0, 1, 409), (1, 23.5, 202), (1, 30, 409), (2, 47.5, 202)]:
            api, _ = service(self.clock, x_keys=keys)
            self.assertEqual(ask(api, "POST", "/v1/start", {"hours": hours, "send": True})[0], code, (keys, hours))
        self.assertEqual(ask(service(self.clock, x_keys=0)[0], "POST", "/v1/start", {})[0], 202, "a check needs none")

    def test_nothing_goes_to_x_without_a_fresh_check(self):
        api, calls = service(self.clock, checked=False)
        live = ("POST", "/v1/start", {"hours": 1, "send": True})
        self.assertEqual(ask(api, *live), (409, {"error": "CHECK_FIRST"}))
        api.streams.passed({"way": "screen"})
        self.clock.at += 24 * 3600 + 1
        self.assertEqual((ask(api, *live)[1], calls["spawned"]), ({"error": "CHECK_FIRST"}, []), "an old one no longer counts")
        api.streams.passed({"way": "card"})
        self.assertEqual(ask(api, *live)[0], 202)
        api.streams.remember(calls["spawned"][0], {"now": {"id": 1, "key": mark("k1")}, "bad": [], "failed": 0})
        told = api.streams.for_machine("k1")
        self.assertEqual((told["check"], told["way"]), (False, "card"), "the machine starts with the way that worked")

    def test_a_second_start_never_adds_a_machine(self):
        api, calls = service(self.clock)
        code, first = ask(api, "POST", "/v1/start", {"hours": 1})
        self.assertEqual((code, first["state"]), (202, "starting"))
        code, second = ask(api, "POST", "/v1/start", {"hours": 1})
        self.assertEqual((code, second["already"], second["stream_id"]), (200, True, first["stream_id"]))
        self.assertEqual(len(calls["spawned"]), 1)

    def test_stop_deletes_the_machine_and_a_late_relay_cannot_undo_it(self):
        api, calls = service(self.clock)
        stream_id = ask(api, "POST", "/v1/start", {})[1]["stream_id"]
        code, answer = ask(api, "POST", "/v1/stop", {})
        self.assertEqual((code, answer["machine_told"], answer["stream"]["reason"], calls["swept"]), (200, True, "STOPPED", 1))
        self.assertFalse(api.streams.end(stream_id, "TIME_UP"))
        api.streams.beat(stream_id, {"state": "live"})
        self.assertEqual(api.streams.view(stream_id)["state"], "ended")
        ask(api, "POST", "/v1/stop", {})
        self.assertEqual(calls["swept"], 2, "a repeated stop tries again")

    def test_a_silent_relay_does_not_block_the_next_start(self):
        api, _ = service(self.clock)
        stream_id = ask(api, "POST", "/v1/start", {"hours": 5})[1]["stream_id"]
        self.clock.at += 910
        self.assertEqual(ask(api, "POST", "/v1/start", {})[0], 202)
        self.assertEqual(api.streams.view(stream_id)["reason"], "RELAY_LOST")

    def test_a_start_modal_refuses_costs_nothing(self):
        def refuse(_stream):
            raise RuntimeError
        api, _ = service(self.clock, spawn=refuse)
        self.assertEqual(ask(api, "POST", "/v1/start", {})[1]["reason"], "NOT_STARTED")
        self.assertIsNone(api.streams.current())

    def test_only_the_machine_in_use_is_told_anything(self):
        api, _ = service(self.clock, code=lambda: b"code")
        stream_id = ask(api, "POST", "/v1/start", {})[1]["stream_id"]

        def get(key, path="/v1/machine"):
            return api.handle("GET", path, {"authorization": f"Bearer {key}"}, b"")
        self.assertEqual((get("k1")[0], get("")[0]), (401, 401))
        api.streams.remember(stream_id, {"now": {"id": 1, "key": mark("k1")}, "bad": [], "failed": 0})
        api.streams.open_feed(stream_id, 0, "wss://one")
        api.streams.open_feed(stream_id, 1, "wss://two")
        self.assertEqual(get("k1")[1]["feeds"], ["wss://one", "wss://two"])
        api.streams.close_feed(stream_id, 0, "wss://one")
        api.streams.close_feed(stream_id, 1, "wss://older")
        self.assertEqual((get("k1")[1]["feeds"], get("k1")[1]["stop"]), (["wss://two"], False))
        self.assertEqual((get("k1", "/v1/code"), get("k2", "/v1/code")[0]), ((200, b"code"), 401))
        self.assertEqual(get("k1", "/v1/status")[0], 401)
        api.streams.end(stream_id, "STOPPED")
        self.assertTrue(get("k1")[1]["stop"])

    def test_clips_are_read_by_their_own_names_only(self):
        api, _ = service(self.clock, moments=lambda: ["00012-club-floor.mp4"], read=lambda name: b"clip" if name == "00012-club-floor.mp4" else None)
        self.assertEqual(ask(api, "GET", "/v1/moments/00012-club-floor.mp4"), (200, b"clip"))
        for path in ("/v1/moments/checks/../a.jpg", "/v1/moments/checks/a.html", "/v1/moments/checks/a.jpg/b.jpg"):
            self.assertEqual(ask(api, "GET", path)[0], 404)
        for path in ("/v1/moments/x.mp4", "/v1/moments/../secret.mp4", "/v1/moments/a.ts"):
            self.assertEqual(ask(api, "GET", path)[0], 404)


class Terminal(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name, "secret.json")
        patch = mock.patch.dict(os.environ, {"SPAWN_LATTICE_STREAM_FILE": str(self.path)})
        patch.start()
        self.addCleanup(patch.stop)
        self.ran = []

    def main(self, *argv, answers=(), opener=None, fail=None):
        said, left = io.StringIO(), iter(answers)

        def run(args, **options):
            self.ran.append([Path(args[0]).name, *args[1:]])
            if fail and fail in args:
                raise subprocess.CalledProcessError(1, args)
            return subprocess.CompletedProcess(args, 0, "deployed => https://me--spawn-lattice-stream-control.modal.run")
        with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
            code = call.main(list(argv), opener=opener, run=run, ask=lambda _q: next(left))
        self.said = said.getvalue()
        for secret in ("vastkey" * 4, "xkey-one-1", "xkey-two-2", "sak_secret"):
            self.assertNotIn(secret, self.said)
        return code

    def account(self):
        class Answer(io.BytesIO):
            pass
        return self.main("account", "lattice_cam", opener=lambda *_a, **_k: Answer(b'{"account": {"token": "sak_secret"}}'))

    def test_setup_asks_once_keeps_everything_private_and_deploys(self):
        self.assertEqual(self.main("setup"), 1, "no account yet")
        self.assertEqual(self.account(), 0)
        self.assertEqual(self.main("setup", answers=["short", "vastkey" * 4, "rtmps://or.pscp.tv:443/x", "xkey-one-1", "xkey-two-2"]), 0)
        keys, control = json.loads(self.path.with_name("secret-keys.json").read_text()), json.loads(self.path.read_text())
        self.assertEqual({path.stat().st_mode & 0o777 for path in self.path.parent.iterdir()}, {0o600})
        self.assertEqual((keys["SPAWN_LATTICE_STREAM_X_KEY_2"], keys["SPAWN_LATTICE_STREAM_BUDGET_USD"]), ("xkey-two-2", "9.5"))
        self.assertEqual(settings(control), {"secret": control["SPAWN_LATTICE_STREAM_CONTROL_SECRET"], "enabled": True, "budget_usd": 9.5, "x_keys": 2, "club_share": 0.5})
        self.assertNotIn("vastkey" * 4, self.path.read_text(), "the control page never gets the keys")
        self.assertEqual([step[:4] for step in self.ran if step[0] == "modal"], [
            ["modal", "secret", "create", "spawn-lattice-stream"], ["modal", "secret", "create", "spawn-lattice-stream-control"],
            ["modal", "deploy", "-m", "spawn_lattice_stream.service"]])
        self.main("budget", "7")
        self.main("club", "60")
        self.assertEqual(self.main("setup", answers=[""] * 4), 0, "Enter keeps what is there")
        again = json.loads(self.path.read_text())
        self.assertEqual((again["SPAWN_LATTICE_STREAM_CONTROL_SECRET"], settings(again)["budget_usd"], settings(again)["club_share"]),
                         (control["SPAWN_LATTICE_STREAM_CONTROL_SECRET"], 7, 0.6))

    def test_x_can_wait(self):
        self.account()
        self.assertEqual(self.main("setup", answers=["vastkey" * 4, "", "", ""]), 0)
        self.assertEqual(settings(json.loads(self.path.read_text()))["x_keys"], 0)
        self.assertEqual(self.main("setup", answers=[""] * 4, fail="deploy"), 1)
        self.assertIn("your keys are saved", self.said)

    def test_update_asks_nothing(self):
        self.assertEqual(self.main("update"), 1, "nothing is saved yet")
        self.account()
        self.main("setup", answers=["vastkey" * 4, "", "", ""])
        self.ran.clear()
        self.assertEqual(self.main("update"), 0)
        self.assertEqual([step[1] for step in self.ran if step[0] == "modal"], ["secret", "secret", "deploy"])

    def test_one_command_runs_a_check_follows_it_and_prints_everything(self):
        self.account()
        self.main("setup", answers=["vastkey" * 4, "", "", ""])
        stream = {"stream_id": "stream_00000000abc123", "state": "running", "reason": None, "machines": [],
                  "on_air": {"machine": {"card": "RTX 3060", "place": "Quebec, CA"}, "film": {"state": "trying ways to draw", "tried": {"screen": {"problem": "DID_NOT_RUN: x"}}}}}
        over = {**stream, "state": "ended", "reason": "NO_MACHINE_WORKED", "machines": [
            {"card": "RTX 3060", "driver": "580.95.05", "place": "Quebec, CA", "usd_per_hour": 0.058, "minutes": 9.5, "last_state": "failed", "end": "NO_WAY_TO_DRAW"}]}
        status = {"vast_usd_spent": 0.5, "vast_usd_budget": 9.5, "moments": ["checks/abc123-m1-report.txt", "checks/abc123-m1-card-screen.jpg", "checks/ffffff-m1-report.txt"]}
        answers, asked = iter([stream, stream, OSError(), over, over]), []

        def opener(request, timeout):
            asked.append((request.get_method(), request.full_url.split(".run")[1]))
            if asked[-1][0] == "POST":
                return io.BytesIO(json.dumps(stream).encode())
            if asked[-1][1].startswith("/v1/moments/"):
                return io.BytesIO(b"== Machine and driver ==\n580.95.05")
            answer = next(answers)
            if isinstance(answer, OSError):
                raise answer
            return io.BytesIO(json.dumps({**status, "stream": answer}).encode())
        with mock.patch.object(call.follow, "__defaults__", (lambda _s: None,)):
            self.assertEqual(self.main("check", opener=opener), 0)
        self.assertEqual(self.said.count("trying ways to draw on RTX 3060 in Quebec, CA"), 1, "only changes are printed")
        for words in ("$0.30 at most", "ended, NO_MACHINE_WORKED", "machine 1: RTX 3060, driver 580.95.05, Quebec, CA, $0.058 an hour, 9.5 minutes", "######## m1 ########", "== Machine and driver =="):
            self.assertIn(words, self.said)
        self.assertEqual([one for one in asked if "moments" in one[1]], [("GET", "/v1/moments/checks/abc123-m1-report.txt")])
        self.assertIn("######## m1", self.path.with_name("spawn-lattice-report.txt").read_text())

    def test_a_request_goes_only_to_modal(self):
        self.assertEqual(self.main("status"), 1)
        with self.assertRaises(ValueError):
            call.signed("https://example.com", "GET", "/v1/status", "s" * 64)


if __name__ == "__main__":
    unittest.main()

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from spawn_lattice_stream import call
from spawn_lattice_stream.policy import MAX_HOURS, PolicyError, modal_usd, parse_start, settings
from tests.helpers import SECRET, Clock, ask, service


class Options(unittest.TestCase):
    def test_defaults(self):
        self.assertEqual(parse_start(b""), {"hours": 2.0, "size": "1080p", "scenes": ["constellation"], "scene_seconds": 300})

    def test_refused(self):
        for given, code in [
            ({"hours": 24}, "HOURS_REFUSED"), ({"hours": True}, "HOURS_REFUSED"), ({"hours": float("nan")}, "HOURS_REFUSED"),
            ({"size": "4k"}, "SIZE_REFUSED"), ({"size": []}, "SIZE_REFUSED"),
            ({"scenes": []}, "SCENES_REFUSED"), ({"scenes": ["a&b=c"]}, "SCENES_REFUSED"), ({"scenes": ["https://x"]}, "SCENES_REFUSED"),
            ({"scene_seconds": 5}, "SCENE_SECONDS_REFUSED"), ({"hour": 1}, "FIELD_UNKNOWN"), ([], "BODY_REFUSED"),
        ]:
            with self.subTest(given=given), self.assertRaises(PolicyError) as caught:
                parse_start(json.dumps(given).encode())
            self.assertEqual(caught.exception.code, code)

    def test_the_switch_is_off_unless_it_says_true(self):
        for value in (None, "", "True", "1", "yes", "false"):
            env = {} if value is None else {"SPAWN_LATTICE_STREAM_ENABLED": value}
            self.assertFalse(settings(env)["enabled"])
        self.assertTrue(settings({"SPAWN_LATTICE_STREAM_ENABLED": "true"})["enabled"])

    def test_the_daily_limit_stays_within_a_day(self):
        for value, hours in [("", 4), ("nonsense", 4), ("nan", 0), ("-3", 0), ("99", 24), ("12", 12)]:
            self.assertEqual(settings({"SPAWN_LATTICE_STREAM_HOURS_PER_DAY": value})["hours_per_day"], hours, value)

    def test_the_price_is_the_list_price(self):
        self.assertEqual(modal_usd(3600), 0.79)
        self.assertLess(MAX_HOURS, 24)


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

    def test_off_starts_nothing(self):
        api, calls = service(self.clock, enabled=False)
        self.assertEqual(ask(api, "POST", "/v1/start", {}), (403, {"error": "SERVICE_OFF"}))
        self.assertEqual(calls["spawned"], [])
        self.assertEqual(ask(api, "GET", "/v1/status")[1]["stream"], None)

    def test_a_second_start_never_adds_a_machine(self):
        api, calls = service(self.clock)
        code, first = ask(api, "POST", "/v1/start", {"hours": 1})
        self.assertEqual((code, first["state"], first["modal_usd_at_most"]), (202, "starting", 0.79))
        code, second = ask(api, "POST", "/v1/start", {"hours": 1})
        self.assertEqual((code, second["already"], second["stream_id"]), (200, True, first["stream_id"]))
        self.assertEqual(len(calls["spawned"]), 1)

    def test_stop_ends_the_machine_and_a_late_machine_cannot_undo_it(self):
        api, calls = service(self.clock)
        stream_id = ask(api, "POST", "/v1/start", {})[1]["stream_id"]
        api.streams.beat(stream_id, {"state": "live"})
        code, answer = ask(api, "POST", "/v1/stop", {})
        self.assertEqual((code, answer["machine_told"], answer["stream"]["reason"]), (200, True, "STOPPED"))
        self.assertEqual(calls["stopped"], ["fc-1"])
        self.assertFalse(api.streams.end(stream_id, "TIME_UP"))
        api.streams.beat(stream_id, {"state": "live"})
        self.assertEqual(api.streams.view(stream_id)["state"], "ended")
        ask(api, "POST", "/v1/stop", {})
        self.assertEqual(calls["stopped"], ["fc-1", "fc-1"], "a repeated stop tells Modal again")

    def test_a_stop_that_modal_misses_says_so(self):
        def lost(_call):
            raise OSError
        api, _ = service(self.clock, stop=lost)
        stream_id = ask(api, "POST", "/v1/start", {})[1]["stream_id"]
        self.assertFalse(ask(api, "POST", "/v1/stop", {})[1]["machine_told"])
        self.assertTrue(api.streams.ended(stream_id), "the machine still finds the end by itself")

    def test_the_day_has_a_limit_across_streams(self):
        api, calls = service(self.clock, hours_per_day=2)
        ask(api, "POST", "/v1/start", {"hours": 1.5})
        self.clock.at += 1.5 * 3600
        ask(api, "POST", "/v1/stop", {})
        self.assertEqual(ask(api, "POST", "/v1/start", {"hours": 5})[0], 202)
        self.assertEqual(round(calls["spawned"][1][1]), 1800, "cut to what is left today")
        self.clock.at += 1800
        ask(api, "POST", "/v1/stop", {})
        self.assertEqual(ask(api, "POST", "/v1/start", {}), (409, {"error": "DAILY_LIMIT"}))
        self.assertEqual(ask(api, "GET", "/v1/status")[1]["hours_today"], 2.0)
        self.clock.at += 24 * 3600
        self.assertEqual(ask(api, "POST", "/v1/start", {})[0], 202)

    def test_a_silent_machine_does_not_block_the_next_start(self):
        api, calls = service(self.clock)
        stream_id = ask(api, "POST", "/v1/start", {})[1]["stream_id"]
        self.clock.at += 600
        api.streams.beat(stream_id, {"state": "live"})
        self.clock.at += 890
        self.assertTrue(ask(api, "POST", "/v1/start", {})[1].get("already"))
        self.clock.at += 20
        self.assertEqual(ask(api, "POST", "/v1/start", {})[0], 202)
        self.assertEqual(api.streams.view(stream_id)["reason"], "MACHINE_LOST")

    def test_a_start_modal_refuses_costs_nothing(self):
        def refuse(_stream, _seconds):
            raise RuntimeError
        api, _ = service(self.clock, spawn=refuse)
        self.assertEqual(ask(api, "POST", "/v1/start", {})[1]["reason"], "NOT_STARTED")
        self.assertIsNone(api.streams.current())


class Terminal(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name, "secret.json")
        patch = mock.patch.dict(os.environ, {"SPAWN_LATTICE_STREAM_FILE": str(self.path)})
        patch.start()
        self.addCleanup(patch.stop)

    def test_the_file_starts_off_private_and_is_never_replaced(self):
        self.assertEqual(call.main(["new-secret"]), 0)
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        first = json.loads(self.path.read_text())
        self.assertFalse(settings(first)["enabled"])
        self.assertEqual(call.main(["new-secret"]), 1)
        self.assertEqual(json.loads(self.path.read_text()), first)
        call.main(["switch", "on"])
        call.main(["hours", "12"])
        self.assertEqual((settings(json.loads(self.path.read_text()))["enabled"], settings(json.loads(self.path.read_text()))["hours_per_day"]), (True, 12))

    def test_keys_are_kept_privately_and_never_printed(self):
        import contextlib
        import io
        said = io.StringIO()

        def opener(request, timeout):
            self.assertEqual(request.full_url, "https://www.spawn.co/api/agent/v1/signup")
            return io.BytesIO(json.dumps({"account": {"token": "sak_hidden"}}).encode())
        with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
            self.assertEqual(call.main(["account", "lattice-cam"], lambda *_a, **_k: self.fail("Spawn was asked")), 1)
            self.assertEqual(call.main(["account", "lattice_cam"], opener), 0)
            self.assertEqual(call.main(["account", "lattice_cam"], opener), 1, "a second account is refused")
            self.assertEqual(call.main(["keys"], ask=lambda _p: "k" * 40), 0)
            self.assertEqual(call.main(["keys"], ask=lambda _p: "bad key"), 1)
            self.assertEqual(call.main(["graphics", "webgl"]), 0)
        path = self.path.with_name("secret-keys.json")
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(json.loads(path.read_text()), {
            "SPAWN_LATTICE_STREAM_INGEST_URL": "rtmps://live.cloudflare.com:443/live/", "SPAWN_LATTICE_STREAM_SPAWN_TOKEN": "sak_hidden",
            "SPAWN_LATTICE_STREAM_INGEST_KEY": "k" * 40, "SPAWN_LATTICE_STREAM_GRAPHICS": "webgl"})
        for secret in ("sak_hidden", "k" * 40, "bad key"):
            self.assertNotIn(secret, said.getvalue())

    def test_a_signed_start_is_accepted_and_goes_only_to_modal(self):
        self.path.write_text(json.dumps({"SPAWN_LATTICE_STREAM_CONTROL_SECRET": SECRET}))
        sent = []

        def opener(request, timeout):
            sent.append(request)
            raise OSError("no network in tests")
        self.assertEqual(call.main(["start", "https://a--b.modal.run", "3", "720p", "constellation", "004"], opener), 1)
        request = sent[0]
        import time
        api, calls = service(time.time)
        headers = {key.lower(): value for key, value in request.header_items()}
        code, view = api.handle("POST", "/v1/start", headers, request.data)
        self.assertEqual((code, view["options"]["scenes"], view["options"]["size"]), (202, ["constellation", "004"], "720p"))
        for url in ("http://a.modal.run", "https://evil.test", "https://a.modal.run@evil.test", "https://a.modal.run/x"):
            self.assertEqual(call.main(["status", url], opener), 1)
        self.assertEqual(len(sent), 1)


if __name__ == "__main__":
    unittest.main()

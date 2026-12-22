import json
import time
import unittest

from fastapi.testclient import TestClient

from spawn_lattice_stream import service as hosted
from spawn_lattice_stream.policy import sign_request
from tests.helpers import SECRET, service


class Web(unittest.TestCase):
    def setUp(self):
        self.api, self.calls = service(time.time)
        self.web = TestClient(hosted.build_web(self.api))

    def send(self, method, path, body=b""):
        stamp = str(int(time.time()))
        return self.web.request(method, path, content=body, headers={
            "x-spawn-timestamp": stamp, "x-spawn-signature": sign_request(SECRET, stamp, method, path, body)})

    def test_the_page_is_open_and_the_controls_are_not(self):
        page = self.web.get("/")
        self.assertEqual(page.status_code, 200)
        self.assertIn("frame-ancestors 'none'", page.headers["content-security-policy"])
        self.assertEqual(self.web.get("/v1/status").status_code, 401)
        self.assertEqual(self.web.post("/v1/start", json={}).status_code, 401)
        self.assertEqual(self.calls["spawned"], [])

    def test_a_signed_start_and_stop(self):
        started = self.send("POST", "/v1/start", json.dumps({"hours": 1}).encode())
        self.assertEqual((started.status_code, started.headers["cache-control"]), (202, "no-store"))
        self.assertEqual(self.send("POST", "/v1/stop", b"{}").json()["stream"]["reason"], "STOPPED")

    def test_a_long_body_is_refused(self):
        self.assertEqual(self.send("POST", "/v1/start", b"x" * 5000).status_code, 413)


class Machine(unittest.TestCase):
    def test_nothing_runs_by_itself_or_twice(self):
        self.assertEqual((hosted.machine["retries"], hosted.machine["gpu"]), (0, "T4"))
        self.assertEqual(sorted(hosted.app.registered_functions), ["broadcast", "control", "look"])


if __name__ == "__main__":
    unittest.main()

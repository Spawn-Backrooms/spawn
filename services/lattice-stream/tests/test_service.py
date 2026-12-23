import contextlib
import io
import json
import os
import re
import shlex
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from spawn_lattice_stream import call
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

    def check(self, *results):
        kept, answers = [], iter(results)
        with (tempfile.TemporaryDirectory() as out, contextlib.redirect_stdout(io.StringIO()),
              mock.patch.object(hosted.look, "remote", lambda _sign_in: next(answers)),
              mock.patch.object(call, "keep_key", lambda *pair: kept.append(pair))):
            hosted.probe.info.raw_f(True, out)
            files = sorted(path.name for path in Path(out).iterdir())
        return kept, files, len(list(answers))

    def test_a_check_moves_on_from_a_host_without_a_driver_and_keeps_the_best_setting(self):
        bare = {"driver": {"vulkan": None, "egl": None}, "tries": {}}
        good = {"driver": {"vulkan": "/x.json", "egl": None}, "tries": {
            "webgl": {"lattice": "NO_GRAPHICS", "files": {"gpu.txt": b"why"}},
            "webgpu": {"lattice": "UP", "frames_a_second": 29.5, "files": {"clip.mp4": b"x"}}}}
        self.assertEqual(self.check(bare, good), ([("SPAWN_LATTICE_STREAM_GRAPHICS", "webgpu")], ["probe.json", "webgl-gpu.txt", "webgpu-clip.mp4"], 0))
        self.assertEqual(self.check(bare, bare, bare, good), ([], ["probe.json"], 1))


class Guide(unittest.TestCase):
    def test_every_step_of_run_md_finds_what_it_needs(self):
        """Follows RUN.md line by line against a pretend Modal, which looks for every secret before it runs anything."""
        text = Path(hosted.__file__).parents[1].joinpath("RUN.md").read_text("utf-8").split("## Remove it")[0]
        blocks = re.findall(r"```bash\n(.*?)```", text, re.S)
        lines = [line.strip() for block in blocks for line in re.split(r"&&|\n", block) if line.strip()]
        needed, made, ran, said = {hosted.SECRET_NAME, hosted.CONTROL_SECRET_NAME}, {}, [], io.StringIO()

        def spawn(_request, timeout):
            return io.BytesIO(b'{"token": "sak_x"}')
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {"HOME": home}), contextlib.redirect_stdout(said):
            os.environ.pop("SPAWN_LATTICE_STREAM_FILE", None)
            for line in lines:
                with self.subTest(line=line):
                    match shlex.split(line):
                        case [".venv/bin/python", "-m", "spawn_lattice_stream.call", *args]:
                            self.assertEqual(call.main(args, spawn, run=lambda *_a, **_k: None, ask=lambda _p: "k" * 40), 0)
                        case [".venv/bin/modal", "secret", "create", name, "--from-json", path, *force]:
                            self.assertEqual(name in made, force == ["--force"])
                            made[name] = json.loads(Path(path).expanduser().read_text())
                        case [".venv/bin/modal", ("run" | "deploy") as verb, *_flags, "-m", _target]:
                            self.assertLessEqual(needed, set(made))
                            ran.append((verb, made[hosted.CONTROL_SECRET_NAME]["SPAWN_LATTICE_STREAM_ENABLED"],
                                        "SPAWN_LATTICE_STREAM_INGEST_KEY" in made[hosted.SECRET_NAME]))
        self.assertEqual(ran, [("run", "false", False), ("deploy", "false", True), ("deploy", "true", True)])


if __name__ == "__main__":
    unittest.main()

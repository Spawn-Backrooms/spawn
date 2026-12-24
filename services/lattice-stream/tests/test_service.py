import contextlib
import io
import json
import os
import re
import shlex
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from spawn_lattice_stream import call
from spawn_lattice_stream import service as hosted
from spawn_lattice_stream.policy import sign_request
from tests.helpers import SECRET, service, wait_for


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
        started = self.send("POST", "/v1/start", json.dumps({"hours": 1, "send": True}).encode())
        self.assertEqual((started.status_code, started.headers["cache-control"]), (202, "no-store"))
        self.assertEqual(self.send("POST", "/v1/stop", b"{}").json()["stream"]["reason"], "STOPPED")

    def test_a_long_body_is_refused(self):
        self.assertEqual(self.send("POST", "/v1/start", b"x" * 5000).status_code, 413)


class Hosted(unittest.TestCase):
    def test_what_is_deployed(self):
        self.assertEqual(sorted(hosted.app.registered_functions), ["control", "relay", "sweep"])

    def test_each_part_goes_to_its_own_source_and_a_check_goes_nowhere(self):
        env = {"SPAWN_LATTICE_STREAM_X_URL": "rtmps://x.example:443/x/", "SPAWN_LATTICE_STREAM_X_KEY_1": "one", "SPAWN_LATTICE_STREAM_X_KEY_2": "two"}
        self.assertEqual([hosted.addresses(env, {"send": True}, part) for part in (0, 1)], [["rtmps://x.example:443/x/one"], ["rtmps://x.example:443/x/two"]])
        self.assertEqual(hosted.addresses({}, {"send": False}, 0), [])

    def run_start(self, folder, driver):
        """The first script of a machine, with pretend tools around it. Answers what it asked the control page."""
        tools = Path(folder, "bin")
        tools.mkdir()
        (tools / "find").write_text(f"#!/bin/bash\n{'echo /usr/lib/libGLX_nvidia.so.0' if driver else 'true'}\n")
        (tools / "curl").write_text(f"#!/bin/bash\necho \"$@\" >> {folder}/asked\n[[ \"$*\" == */v1/code ]] && cat {folder}/code.tgz\nexit 0\n")
        (tools / "nohup").write_text(f"#!/bin/bash\necho \"$@\" > {folder}/started\n")
        for tool in tools.iterdir():
            tool.chmod(0o755)
        Path(folder, "code.tgz").write_bytes(hosted.package())
        script = hosted.START.replace("/srv/code", f"{folder}/code").replace("/var/log", folder)
        subprocess.run(["bash", "-c", script], check=True, timeout=30, stdout=subprocess.DEVNULL, env={
            "PATH": f"{tools}:{os.environ['PATH']}", "SPAWN_LATTICE_KEY": "k1", "SPAWN_LATTICE_HUB": "https://hub", "SPAWN_LATTICE_UNTIL": "0"})
        return Path(folder, "asked").read_text().splitlines()

    def test_a_new_machine_fetches_this_package_and_starts(self):
        with tempfile.TemporaryDirectory() as folder:
            asked = self.run_start(folder, True)
            self.assertEqual(asked, ["-fsSL -m 60 -H Authorization: Bearer k1 https://hub/v1/code"])
            here = {path.name for path in Path(hosted.__file__).parent.glob("*.*")}
            self.assertEqual({path.name for path in Path(folder, "code", "spawn_lattice_stream").iterdir()}, here)
            self.assertTrue(wait_for(Path(folder, "started").exists))
            self.assertEqual(Path(folder, "started").read_text(), "bash spawn_lattice_stream/machine.sh\n")
        self.assertLess(len(hosted.START), 4048, "Vast.ai takes no longer script")

    def test_a_machine_without_the_graphics_driver_says_so_and_fetches_nothing(self):
        with tempfile.TemporaryDirectory() as folder:
            asked = self.run_start(folder, False)
            self.assertEqual(asked, ["-fsS -m 20 -o /dev/null -H Authorization: Bearer k1 -H x-failed: NO_DRIVER https://hub/v1/machine"])
            self.assertFalse(Path(folder, "code").exists())


class Guide(unittest.TestCase):
    def test_the_one_command_of_run_md(self):
        """Follows RUN.md against a pretend Modal: a new clone first, then the one command."""
        text = Path(hosted.__file__).parents[1].joinpath("RUN.md").read_text("utf-8").split("## Remove it")[0]
        setup, first, check = ([line.strip() for line in re.split(r"&&|\n", block) if line.strip()] for block in re.findall(r"```bash\n(.*?)```", text, re.S))
        ran, answers = [], iter(["k" * 40, "rtmps://or.example:443/x", "a" * 20, "b" * 20])

        def run(args, **_options):
            ran.append(args[1:3])
            return subprocess.CompletedProcess(args, 0, "https://me--spawn-lattice-stream-control.modal.run")
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {"HOME": home}), contextlib.redirect_stdout(io.StringIO()):
            os.environ.pop("SPAWN_LATTICE_STREAM_FILE", None)
            self.assertTrue(check[-1].endswith("spawn_lattice_stream.call check"))
            for line in first + setup + check[:-1]:
                match shlex.split(line):
                    case [".venv/bin/python", "-m", "spawn_lattice_stream.call", *args]:
                        self.assertEqual(call.main(args, lambda *_a, **_k: io.BytesIO(b'{"token": "sak_x"}'), run=run, ask=lambda _p: next(answers)), 0, line)
        self.assertEqual(ran[:3], [["secret", "create"], ["secret", "create"], ["deploy", "-m"]])


if __name__ == "__main__":
    unittest.main()

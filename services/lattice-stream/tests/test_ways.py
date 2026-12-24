"""Which way of running Chrome gets WebGPU into the picture. With real Chrome, where there is one."""

import asyncio
import base64
import ctypes
import os
import re
import shutil
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from spawn_lattice_stream import graphics, probe, ways
from spawn_lattice_stream.chrome import WAYS, tidy
from spawn_lattice_stream.machine import Line, run
from spawn_lattice_stream.picture import Judge, detail
from spawn_lattice_stream.report import LONGEST, Report
from spawn_lattice_stream.screen import ScreenError, bus_id, card_config, screen
from tests.helpers import REAL_DRIVER, broken_driver
from tests.test_live import CHROME

NOISE = [bytes((at * 37 + turn * 91 + at * at) % 200 for at in range(2304)) for turn in range(12)]


def judged(looks):
    judge = Judge()
    return [judge.add(look) for look in looks][-1], judge.why


class Pictures(unittest.TestCase):
    def test_only_a_detailed_moving_picture_passes(self):
        self.assertEqual(judged(NOISE)[0], True)
        self.assertEqual(judged([bytes(2304)] * 12), (False, "BLANK_PICTURE"))
        self.assertEqual(judged([bytes([255]) * 2304] * 12), (False, "BLANK_PICTURE"))
        self.assertEqual(judged([NOISE[0]] * 12), (False, "STILL_PICTURE"))
        self.assertFalse(judged(NOISE[:5])[0], "too soon to say")

    def test_a_loading_screen_with_a_bouncing_ball_does_not_pass(self):
        def loading(turn):
            look = bytearray([18] * 2304)
            for row in range(8, 24):
                look[row * 64 + 30:row * 64 + 34] = bytes([90, 60, 120, 70])  # the box
            look[(20 + turn % 5) * 64 + 33] = 255
            return bytes(look)
        self.assertLess(detail(loading(1)), 0.08)
        self.assertEqual(judged([loading(turn) for turn in range(12)]), (False, "EMPTY_PICTURE"))


class Screens(unittest.TestCase):
    def test_the_card_is_named_the_way_x_wants(self):
        self.assertEqual(bus_id("00000000:0A:00.0\n"), "PCI:10@0:0:0")
        with self.assertRaises(ScreenError):
            bus_id("[N/A]")
        config = card_config("PCI:10@0:0:0", 2176, 1280, ["/opt/a", "/usr/lib/xorg/modules"])
        for line in ('BusID "PCI:10@0:0:0"', "Virtual 2176 1280", 'ModulePath "/opt/a"', '"AllowEmptyInitialConfiguration" "true"'):
            self.assertIn(line, config)

    def test_there_is_a_way_without_x(self):
        self.assertEqual(list(WAYS)[:2], ["screen", "headless"])
        self.assertIsNone(WAYS["headless"].screen)
        self.assertNotIn("--disable-vulkan-surface", WAYS["headless"].flags, "that is what kept the picture black")

    @unittest.skipUnless(shutil.which("Xvfb"), "needs Xvfb")
    def test_a_screen_has_the_name_that_chrome_dies_without(self):
        """WM_STATE, on a screen with no window manager. The check of 24 December 2026 failed on it on three machines."""
        async def go():
            async with screen("virtual", 640, 360) as shown:
                x = ctypes.CDLL("libX11.so.6")
                x.XOpenDisplay.restype, x.XInternAtom.argtypes = ctypes.c_void_p, [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int]
                for _ in range(2):  # it is still there after everyone has left
                    opened = x.XOpenDisplay(shown["DISPLAY"].encode())
                    self.assertGreater(x.XInternAtom(opened, b"WM_STATE", 1), 0)
                    self.assertEqual(x.XInternAtom(opened, b"NOBODY_MADE_THIS", 1), 0)
                    x.XCloseDisplay(ctypes.c_void_p(opened))
        asyncio.run(go())

    def test_reports_hold_no_sign_in(self):
        self.assertEqual(tidy("GET https://www.spawn.co/a/b?t=abc123#x failed for sak_12345"), "GET https://www.spawn.co/a/b failed for (hidden)")


def found(size, keep, told, **options):
    async def every():
        return [name async for name in ways.find(CHROME, size, keep, told, **options)]
    return asyncio.run(every())


class Reports(unittest.TestCase):
    def test_every_step_is_sent_with_all_before_it(self):
        sent, clock = [], iter(range(0, 100, 10))
        report = Report(sent.append, lambda: next(clock))
        report.add("Driver", "one")
        report.add("Chrome", "x" * 3 * LONGEST)
        report.add("Driver", "two")
        self.assertEqual(len(sent), 3)
        self.assertTrue(sent[-1].startswith("== Driver (10 s) ==\ntwo\n\n== Chrome (20 s) ==\nxxx"))
        self.assertLess(len(sent[-1]), LONGEST + 200)


class Programs(unittest.TestCase):
    def test_a_program_that_hangs_is_asked_where_and_left(self):
        began = time.monotonic()
        answer = graphics.said("sh", "-c", "echo before; exec sleep 100", limit=1)
        self.assertLess(time.monotonic() - began, 10)
        self.assertIn("before", answer)
        self.assertIn("TimeoutExpired: no answer in 1 s", answer)
        self.assertIn("State:", answer)
        self.assertEqual(graphics.said("no-such-program"), "FileNotFoundError")


@unittest.skipUnless(REAL_DRIVER and all(shutil.which(tool) for tool in ("gcc", "vulkaninfo", "ffmpeg", "eu-stack")), "needs a compiler and Mesa's Vulkan driver")
class WithoutChrome(unittest.TestCase):
    """What the driver itself says, before Chrome is asked."""

    def ask(self, *wrong, **more):
        with broken_driver(*wrong, **more), mock.patch.object(probe, "LIMIT", 3), mock.patch.object(probe, "_find", graphics._find):
            graphics_found = graphics.ready(lambda *args, env: graphics.said(*args, env=env, limit=3))
            return graphics_found, probe.vulkan({"no screen": {"DISPLAY": ""}})

    def test_a_good_driver_opens_and_draws(self):
        ready, words = self.ask()
        self.assertTrue(ready["vulkan"])
        self.assertEqual((words.count("opens NVIDIA GeForce RTX 3060, driver 555.58.02"), words.count("draws, 5 different pictures")), (2, 2), words)

    def test_a_driver_that_hangs_is_named_with_the_place(self):
        _, words = self.ask("vkCreateDevice", who="ffmpeg")
        self.assertEqual((words.count("opens NVIDIA"), words.count("drawing: FAILS")), (2, 2), "it opens, and hangs when it has to draw")
        self.assertIn("nvidia_driver_goes_wrong", words)
        self.assertIn("vkCreateDevice", words)

    def test_a_driver_that_crashes_fails(self):
        ready, words = self.ask("vkCreateInstance", "crash", None)
        self.assertEqual((ready["vulkan"], words.count("FAILS")), (None, 2))


@unittest.skipUnless(CHROME and shutil.which("Xvfb"), "needs Chrome and Xvfb")
class RealChrome(unittest.TestCase):
    def test_the_same_chrome_shows_webgpu_only_with_a_screen(self):
        """What kept Lattice black on 23 December 2026."""
        kept, told = {}, {}
        works = found((1280, 720, 30), kept.__setitem__, told.__setitem__, chip=re.compile("swiftshader"), names=["software-no-screen", "software-screen", "software-headless"])
        self.assertEqual(works, ["software-screen", "software-headless"], told)
        self.assertGreater(told["software-no-screen"]["drawn"], 60, "it did draw")
        self.assertIn("BLANK_PICTURE", told["software-no-screen"]["problem"])
        self.assertGreater(len(kept["card-software-screen.jpg"]), 3 * len(kept["card-software-no-screen.jpg"]))
        self.assertIn(b"chrome://gpu", kept["card-software-screen.txt"])

    @unittest.skipUnless(REAL_DRIVER and shutil.which("gcc") and shutil.which("eu-stack"), "needs a compiler and Mesa's Vulkan driver")
    def test_a_driver_that_hangs_in_chrome_is_named(self):
        """Chrome waits for it when the recording starts, and the report says which call it is stuck in."""
        kept, told = {}, {}
        with broken_driver("vkCreateDevice"):
            graphics.ready()
            self.assertEqual(found((1280, 720, 30), kept.__setitem__, told.__setitem__, names=["screen"], limit=60), [])
        self.assertEqual(told["screen"]["problem"], "DID_NOT_RUN: no answer in 30 s at begin() in the page")
        words = kept["trouble-screen.txt"].decode()
        for sign in ("Chrome: still runs", "loaded: libGLX_nvidia.so.0", "nvidia_driver_goes_wrong", "vkCreateDevice", "Chrome's log:"):
            self.assertIn(sign, words)

    @unittest.skipUnless(REAL_DRIVER and all(shutil.which(tool) for tool in ("gcc", "eu-stack", "vulkaninfo")), "needs a compiler and Mesa's Vulkan driver")
    def test_a_machine_where_nothing_works_still_explains_itself(self):
        """The whole machine up to the game: an NVIDIA driver that opens and draws, and hangs in Chrome."""
        async def go():
            line = Line("http://127.0.0.1:1", "key")
            line.job = {"check": True, "machine": 2}
            reason = await run(line, CHROME, time.time() + 600)
            return reason, {name: base64.b64decode(data) for name, data in line.files.items()}
        with broken_driver("vkCreateDevice") as folder:
            smi = Path(folder, "nvidia-smi")
            smi.write_text("#!/bin/bash\n[[ $* == *=driver_version* ]] && echo 555.58.02 || echo 'NVIDIA GeForce RTX 3060, 555.58.02'\n")
            smi.chmod(0o755)
            few = {name: WAYS[name] for name in ("screen", "card")}
            with mock.patch.dict(os.environ, {"PATH": f"{folder}:{os.environ['PATH']}"}), mock.patch.object(ways, "WAYS", few), \
                    mock.patch.object(probe, "_find", graphics._find), mock.patch.object(probe, "LIBRARIES", (str(folder),)), \
                    mock.patch.object(probe, "installer", side_effect=OSError("no line here")), mock.patch("spawn_lattice_stream.screen.installer", side_effect=OSError("no line here")):
                reason, files = asyncio.run(go())
        self.assertEqual(reason, "NO_WAY_TO_DRAW")
        words = files["m2-report.txt"].decode()
        for sign in ("== Machine and driver (", "drawing parts left out: libnvidia-glcore", "could not add libnvidia-glcore", "libGLX_nvidia.so.0, virtual screen: opens NVIDIA GeForce RTX 3060",
                     "draws, 5 different pictures", "== OpenGL without Chrome (", "== Showing something on the virtual screen (", '"vulkan": "/tmp/spawn-graphics/libGLX_nvidia.json"',
                     "screen: {", "no answer in 30 s at begin()", "card: {", "DID_NOT_RUN: no line here", "== Chrome, screen (", "nvidia_driver_goes_wrong",
                     'software-screen: {"chip": "google swiftshader'):
            self.assertIn(sign, words)
        self.assertLess(len(words), 30_000, "short enough to paste")
        if shots := os.environ.get("SPAWN_LATTICE_STREAM_TEST_SHOTS"):
            Path(shots, "report.txt").write_text(words)

    def test_a_way_that_takes_too_long_is_ended_and_the_next_one_works(self):
        kept, told, began = {}, {}, time.monotonic()
        self.assertEqual(found((640, 360, 30), kept.__setitem__, told.__setitem__, names=["software-screen"], limit=5), [])
        self.assertEqual(told["software-screen"]["problem"], "DID_NOT_RUN: not finished in 5 s")
        self.assertIn("stopped at:", kept["trouble-software-screen.txt"].decode())
        self.assertLess(time.monotonic() - began, 30)

    def test_a_chrome_that_ends_says_so_at_once(self):
        kept, told, began = {}, {}, time.monotonic()
        with tempfile.TemporaryDirectory() as folder:
            wrapper = Path(folder, "chrome")
            wrapper.write_text(f"#!/bin/bash\n{CHROME} \"$@\" & child=$!\n(sleep 7; kill -SEGV $child) &\nwait $child\n")
            wrapper.chmod(0o755)
            with mock.patch(f"{__name__}.CHROME", str(wrapper)):
                found((640, 360, 30), kept.__setitem__, told.__setitem__, names=["software-screen"])
        self.assertRegex(told["software-screen"]["problem"], r"DID_NOT_RUN: Chrome ended, code 139, at \w+")
        self.assertLess(time.monotonic() - began, 25)

    def test_software_never_passes_for_a_graphics_card(self):
        told = {}
        self.assertEqual(found((640, 360, 30), lambda *_: None, told.__setitem__, names=["software-screen"]), [])
        self.assertEqual(told["software-screen"]["problem"], "NOT_THE_CARD")


if __name__ == "__main__":
    unittest.main()

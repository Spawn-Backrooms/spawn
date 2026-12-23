"""Which way of running Chrome gets WebGPU into the picture. With real Chrome, where there is one."""

import asyncio
import re
import shutil
import unittest

from spawn_lattice_stream import ways
from spawn_lattice_stream.chrome import WAYS, tidy
from spawn_lattice_stream.picture import Judge, detail
from spawn_lattice_stream.screen import ScreenError, bus_id, card_config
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

    def test_what_ran_before_is_still_tried_last_as_evidence(self):
        self.assertEqual((list(WAYS)[0], list(WAYS)[-1], WAYS["no-screen"].screen), ("screen", "no-screen", None))

    def test_reports_hold_no_sign_in(self):
        self.assertEqual(tidy("GET https://www.spawn.co/a/b?t=abc123#x failed for sak_12345"), "GET https://www.spawn.co/a/b failed for (hidden)")


@unittest.skipUnless(CHROME and shutil.which("Xvfb"), "needs Chrome and Xvfb")
class RealChrome(unittest.TestCase):
    def test_the_same_chrome_shows_webgpu_only_with_a_screen(self):
        """What kept Lattice black on 23 December 2026."""
        kept, told = {}, {}
        works = asyncio.run(ways.find(CHROME, (1280, 720, 30), kept.__setitem__, told.__setitem__, chip=re.compile("swiftshader"),
                                      names=["software-no-screen", "software-screen"]))
        self.assertEqual(works, ["software-screen"], told)
        self.assertGreater(told["software-no-screen"]["drawn"], 60, "it did draw")
        self.assertIn("BLANK_PICTURE", told["software-no-screen"]["problem"])
        self.assertGreater(len(kept["card-software-screen.jpg"]), 3 * len(kept["card-software-no-screen.jpg"]))
        self.assertIn(b"chrome://gpu", kept["card-software-screen.txt"])

    def test_software_never_passes_for_a_graphics_card(self):
        told = {}
        self.assertEqual(asyncio.run(ways.find(CHROME, (640, 360, 30), lambda *_: None, told.__setitem__, names=["software-screen"])), [])
        self.assertEqual(told["software-screen"]["problem"], "NOT_THE_CARD")


if __name__ == "__main__":
    unittest.main()

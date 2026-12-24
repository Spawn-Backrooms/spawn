"""Runs inside the machine that image.sh builds. The machine's own ways to draw, with their real settings, on Chrome's software chip."""

import asyncio
import os
import re
import unittest
from pathlib import Path
from unittest import mock

from spawn_lattice_stream import screen as screens
from spawn_lattice_stream import ways
from tests.test_live import CHROME


@unittest.skipUnless(os.environ.get("SPAWN_LATTICE_STREAM_IN_IMAGE"), "run tests/image.sh")
class RentedMachine(unittest.TestCase):
    def setUp(self):
        chip = str(Path(CHROME).with_name("vk_swiftshader_icd.json"))
        patch = mock.patch.dict(os.environ, {"VK_DRIVER_FILES": chip, "VK_ICD_FILENAMES": chip})
        patch.start()
        self.addCleanup(patch.stop)

    def draws(self, way):
        kept = {}
        found = asyncio.run(ways.try_way(CHROME, way, (1280, 720, 30), kept.__setitem__, chip=re.compile("swiftshader")))
        self.assertIsNone(found["problem"], f"{way}: {found} {kept.get(f'trouble-{way}.txt', b'').decode()[:3000]}")

    def test_on_a_virtual_screen(self):
        self.draws("screen")

    def test_with_no_x_at_all(self):
        self.draws("headless")

    def test_shown_by_the_driver_itself(self):
        self.draws("screen-surface")

    def test_with_fewer_features(self):
        self.draws("screen-plain")

    def test_the_name_is_enough_without_desktop_libraries(self):
        """GTK also keeps Chrome alive here, by accident. So this hides it, which is how the machines of 24 December were."""
        folder = Path("/usr/lib/x86_64-linux-gnu")
        hidden = [path for path in folder.glob("libgtk-3.so*")]
        self.assertTrue(hidden)
        for path in hidden:
            path.rename(path.with_name(f"hidden-{path.name}"))
        self.addCleanup(lambda: [path.with_name(f"hidden-{path.name}").rename(path) for path in hidden])
        self.draws("screen")
        with mock.patch.object(screens, "furnish", lambda _display: None):
            found = asyncio.run(ways.try_way(CHROME, "screen", (1280, 720, 30), lambda name, data: self.assertIn(b"BadAtom", data)))
        self.assertEqual(found["problem"], "DID_NOT_RUN: Chrome ended, code 1, at begin() in the page", "the failure of 24 December")


if __name__ == "__main__":
    unittest.main()

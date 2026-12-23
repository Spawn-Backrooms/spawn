import contextlib
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from spawn_lattice_stream import graphics

WORKS = "deviceName = Tesla T4\ndriverID = DRIVER_ID_NVIDIA_PROPRIETARY"
REFUSES = "ERROR: [Loader Message] Code 0 : Could not get 'vkCreateInstance'\nFound no drivers!"


class Driver(unittest.TestCase):
    @contextlib.contextmanager
    def machine(self, libraries=(), manifest=False):
        """A pretend host with only these driver libraries, and maybe the file that names the first one."""
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root)
            for name in ("lib", "icd", "made"):
                (folder / name).mkdir()
            for name in libraries:
                (folder / "lib" / name).touch()
            if manifest:
                (folder / "icd" / "nvidia_icd.json").write_text(json.dumps({"ICD": {"library_path": "libGLX_nvidia.so.0"}}))
            with (mock.patch.multiple(graphics, LIBRARIES=(str(folder / "lib"),), MANIFESTS=(str(folder / "icd"),), EGL_MANIFEST=str(folder / "none.json")),
                  mock.patch.dict(os.environ, clear=False)):
                yield folder

    def opens(self, *names):
        """A pretend vulkaninfo that opens the chip only through these libraries."""
        def ask(*_args, env):
            self.assertEqual(env["VK_DRIVER_FILES"], env["VK_ICD_FILENAMES"])
            return WORKS if json.loads(Path(env["VK_DRIVER_FILES"]).read_text())["ICD"]["library_path"] in names else REFUSES
        return ask

    def test_the_hosts_own_file_is_used_when_it_works(self):
        with self.machine(graphics.DRIVERS, manifest=True) as host:
            found = graphics.ready(self.opens("libGLX_nvidia.so.0"), host / "made")
            self.assertEqual(found["vulkan"], str(host / "icd" / "nvidia_icd.json"))
            self.assertEqual(os.environ["VK_DRIVER_FILES"], found["vulkan"])

    def test_a_missing_file_is_written(self):
        with self.machine(graphics.DRIVERS) as host:
            found = graphics.ready(self.opens("libGLX_nvidia.so.0"), host / "made")
            self.assertEqual(json.loads(Path(found["vulkan"]).read_text())["ICD"]["library_path"], "libGLX_nvidia.so.0")
            self.assertEqual(json.loads(Path(os.environ["__EGL_VENDOR_LIBRARY_FILENAMES"]).read_text())["ICD"]["library_path"], "libEGL_nvidia.so.0")

    def test_the_other_library_is_tried_when_the_first_refuses(self):
        with self.machine(graphics.DRIVERS, manifest=True) as host:
            found = graphics.ready(self.opens("libEGL_nvidia.so.0"), host / "made")
            self.assertEqual(json.loads(Path(found["vulkan"]).read_text())["ICD"]["library_path"], "libEGL_nvidia.so.0")
            self.assertEqual(len(found["tried"]), 3)
            self.assertIn("Found no drivers!", next(iter(found["tried"].values())))

    def test_a_virtual_screen_can_need_the_other_library(self):
        with self.machine(graphics.DRIVERS) as host:
            graphics.ready(self.opens("libGLX_nvidia.so.0"), host / "made")
            found = graphics.with_screen(":7", self.opens("libEGL_nvidia.so.0"), host / "made")
            self.assertEqual(json.loads(Path(found["VK_DRIVER_FILES"]).read_text())["ICD"]["library_path"], "libEGL_nvidia.so.0")
            self.assertEqual(graphics.with_screen(":7", self.opens(), host / "made"), {}, "then Chrome keeps what it had")

    def test_the_first_real_run_a_machine_with_only_the_computing_half(self):
        with self.machine() as host:
            found = graphics.ready(self.opens(), host / "made")
            self.assertEqual((found["vulkan"], found["egl"]), (None, None))
            self.assertEqual(os.environ["VK_DRIVER_FILES"], graphics.NOTHING, "never the software driver")
            self.assertEqual(graphics.inventory()["missing"], {name: "not mounted" for name in graphics.DRIVERS})

    def test_software_is_never_taken_for_the_chip(self):
        with self.machine(graphics.DRIVERS) as host:
            found = graphics.ready(lambda *_a, env: "deviceName = llvmpipe\ndriverID = DRIVER_ID_MESA_LLVMPIPE", host / "made")
            self.assertIsNone(found["vulkan"])
            self.assertEqual(found["tried"][str(host / "made" / "libGLX_nvidia.json")], ["llvmpipe"])


if __name__ == "__main__":
    unittest.main()

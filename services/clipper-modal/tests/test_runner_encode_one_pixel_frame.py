"""Proposed regression test: services/clipper-modal/tests/test_runner_encode_one_pixel_frame.py
_encode_vertical's crop clamp floors w/h at 2, so a 1-pixel-wide (or
1-pixel-high) source gets crop=2:... which exceeds the frame and ffmpeg
rejects the crop filter. The crop must stay inside the frame; the
following scale=720:1280 upscales it.
"""
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from spawn_clipper import runner


class EncodeOnePixelFrameTest(unittest.TestCase):
    def _filter_arg(self, width, height):
        clip = {
            "in_ms": 0, "out_ms": 1000, "aspect": "9:16", "framing": "manual",
            "crop": {"x": 0, "y": 0, "width": 1, "height": 1},
            "captions": [],
        }
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "clip.mp4"
            with mock.patch.object(runner.subprocess, "run") as run:
                runner._encode_vertical(Path(tmp) / "source", output, clip, width, height)
            args = run.call_args[0][0]
            return args[args.index("-vf") + 1]

    def test_one_pixel_wide_frame_crop_stays_inside_frame(self):
        self.assertIn("crop=1:64:0:0", self._filter_arg(1, 64))

    def test_one_pixel_high_frame_crop_stays_inside_frame(self):
        self.assertIn("crop=64:1:0:0", self._filter_arg(64, 1))


if __name__ == "__main__":
    unittest.main()

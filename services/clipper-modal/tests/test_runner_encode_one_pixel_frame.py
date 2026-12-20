"""The crop must stay inside a one-pixel-wide or one-pixel-high frame."""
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
        self.assertIn("w='min(in_w,max(2,", self._filter_arg(1, 64))

    def test_one_pixel_high_frame_crop_stays_inside_frame(self):
        self.assertIn("h='min(in_h,max(2,", self._filter_arg(64, 1))


if __name__ == "__main__":
    unittest.main()

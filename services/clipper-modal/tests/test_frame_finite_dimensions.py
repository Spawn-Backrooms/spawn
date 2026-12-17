import math
import types
import unittest
from pathlib import Path
from unittest.mock import patch

from spawn_clipper import runner


def fake_cv2(width, height):
    class Capture:
        def get(self, prop):
            return width if prop == "width" else height

        def release(self):
            pass

    return types.SimpleNamespace(
        CAP_PROP_FRAME_WIDTH="width",
        CAP_PROP_FRAME_HEIGHT="height",
        VideoCapture=lambda _source: Capture(),
    )


class FrameFiniteDimensionsTest(unittest.TestCase):
    def test_non_finite_frame_dimensions_fall_back_to_no_frame(self):
        # _face_sample already refuses non-finite fps/PTS readings from the
        # same capture; a NaN/Infinity dimension here must take the same
        # no-frame fallback instead of raising out of int() and failing
        # the whole suggestion job.
        for width, height in [
            (math.nan, 1080.0),
            (1920.0, math.nan),
            (math.inf, 1080.0),
            (1920.0, -math.inf),
        ]:
            with patch.dict("sys.modules", {"cv2": fake_cv2(width, height)}):
                self.assertIsNone(runner._frame(Path("source.mp4")))

    def test_finite_frame_dimensions_are_kept(self):
        with patch.dict("sys.modules", {"cv2": fake_cv2(1920.0, 1080.0)}):
            self.assertEqual(
                runner._frame(Path("source.mp4")),
                {"width": 1920, "height": 1080},
            )


if __name__ == "__main__":
    unittest.main()

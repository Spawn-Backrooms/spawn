import json
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from spawn_clipper import runner
from spawn_clipper.policy import PolicyError
from spawn_clipper.runner import _assert_render_output


def _probe(duration: str) -> SimpleNamespace:
    document = {
        "format": {"duration": duration},
        "streams": [{"codec_type": "video", "duration": duration}],
    }
    return SimpleNamespace(stdout=json.dumps(document), returncode=0)


class RenderToleranceDecimalTests(unittest.TestCase):
    # ffprobe prints durations as decimals. In binary float
    # float("2.007000") * 1000 is 2007.0000000000002 and
    # float("1.001000") * 1000 is 1000.9999999999999, so a render
    # exactly on either edge of the 250 ms tolerance was refused.
    def test_render_exactly_on_the_tolerance_edges_passes(self):
        for expected_ms, duration in ((1757, "2.007000"), (1251, "1.001000"),
                                      (1000, "1.250000"), (1000, "0.750000")):
            with self.subTest(expected_ms=expected_ms, duration=duration), \
                    mock.patch.object(runner.subprocess, "run", return_value=_probe(duration)):
                self.assertIsNone(_assert_render_output(Path("clip.mp4"), expected_ms))

    def test_render_one_millisecond_past_the_edges_is_refused(self):
        for expected_ms, duration in ((1757, "2.008000"), (1251, "1.000000"),
                                      (1757, "2.007001"), (1251, "1.000999")):
            with self.subTest(expected_ms=expected_ms, duration=duration), \
                    mock.patch.object(runner.subprocess, "run", return_value=_probe(duration)):
                with self.assertRaises(PolicyError) as caught:
                    _assert_render_output(Path("clip.mp4"), expected_ms)
                self.assertEqual(caught.exception.code, "RENDER_FAILED")


if __name__ == "__main__":
    unittest.main()

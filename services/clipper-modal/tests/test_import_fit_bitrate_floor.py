"""The re-encode fallback in _fit must not step over the bitrate floor.

For a first rate of 121-149 kbps, int(rate * 0.8) is 96-119 kbps, below
MIN_VIDEO_KBPS, so the attempt loop skipped the fallback entirely and the
import was refused IMPORT_TOO_LARGE after one oversize encode -- even
though the minimum legal rate (120 kbps) was never tried and could fit.
"""

import tempfile
import unittest
from pathlib import Path
from unittest import mock

from spawn_clipper import importer
from spawn_clipper.policy import PolicyError

PROBE = {
    "format": {"duration": "2.0"},
    # mpeg4 is not h264, so _fit takes the libx264 re-encode path; no
    # audio stream, so the decoded-audio cap check does not run.
    "streams": [{"index": 0, "codec_type": "video", "codec_name": "mpeg4"}],
}


class FitBitrateFloorTest(unittest.TestCase):
    def _run_fit(self, max_bytes, output_sizes):
        seen_rates = []
        sizes = iter(output_sizes)

        def fake_ffmpeg(args):
            seen_rates.append(args[args.index("-b:v") + 1])
            Path(args[-1]).write_bytes(b"x" * next(sizes))

        with (
            tempfile.TemporaryDirectory() as tmpdir,
            mock.patch.object(importer, "_probe", return_value=PROBE),
            mock.patch.object(importer, "_ffmpeg", side_effect=fake_ffmpeg),
        ):
            root = Path(tmpdir)
            source = root / "in.mp4"
            source.write_bytes(b"x" * 128)
            try:
                out = importer._fit(source, root, max_bytes=max_bytes, max_duration_ms=60_000)
                return out, seen_rates, None
            except PolicyError as error:
                return None, seen_rates, error.code

    def test_fallback_clamps_to_minimum_rate_instead_of_giving_up(self):
        # 36_200 bytes over 2 s fits at 130 kbps; the 0.8 step would be
        # 104 kbps, under the 120 kbps floor. The first encode overshoots
        # the cap, the clamped 120 kbps encode fits.
        out, rates, code = self._run_fit(36_200, [37_000, 35_000])
        self.assertIsNone(code)
        self.assertEqual(rates, ["130k", "120k"])
        self.assertEqual(out.name, "encoded.mp4")

    def test_at_the_floor_there_is_no_second_attempt(self):
        # 33_400 bytes over 2 s fits at exactly 120 kbps; no lower legal
        # rate exists, so an oversize encode is refused after one attempt.
        out, rates, code = self._run_fit(33_400, [34_000])
        self.assertIsNone(out)
        self.assertEqual(rates, ["120k"])
        self.assertEqual(code, "IMPORT_TOO_LARGE")


if __name__ == "__main__":
    unittest.main()

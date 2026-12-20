"""The import fit retry never drops below the minimum video bitrate.

``_fit`` encodes at the computed rate and, if that overshoots the byte cap,
retries at 80% of it. For a computed rate of 121-149 kbps the 80% retry is
96-119 kbps -- below ``MIN_VIDEO_KBPS`` -- so the loop broke and the import
failed ``IMPORT_TOO_LARGE`` without ever trying the legal 120 kbps floor,
even though that encode is 14-19% smaller and can fit. Overshoot in this
band is realistic: ``-maxrate`` is 1.2x the rate, so the actual total can
exceed the cap despite ``SIZE_HEADROOM``.
"""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from spawn_clipper import importer
from spawn_clipper.importer import _fit

# 2 s with audio: floor(56667 * 8 * 0.9 / 2 / 1000) - 64 = 140 kbps video.
MAX_BYTES = 56_667
PROBE = {
    "format": {"duration": "2.000"},
    "streams": [
        {"index": 0, "codec_type": "video", "codec_name": "mpeg4", "pix_fmt": "yuv420p"},
        {"index": 1, "codec_type": "audio", "codec_name": "aac"},
    ],
}


class ImportFitRetryFloorTest(unittest.TestCase):
    def test_retry_uses_the_bitrate_floor_instead_of_giving_up(self):
        attempts = []

        def fake_ffmpeg(args):
            rate = args[args.index("-b:v") + 1]
            attempts.append(rate)
            # The 140k encode overshoots the cap; the 120k floor fits.
            size = MAX_BYTES + 1000 if rate == "140k" else MAX_BYTES - 1000
            Path(args[-1]).write_bytes(b"\0" * size)

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "download.mp4"
            source.write_bytes(b"\0" * (MAX_BYTES + 1))
            with patch.object(importer, "_probe", return_value=PROBE), \
                    patch.object(importer, "_assert_decoded_audio_within_cap"), \
                    patch.object(importer, "_ffmpeg", side_effect=fake_ffmpeg):
                output = _fit(source, root, MAX_BYTES, 60_000)
            self.assertEqual(output.name, "encoded.mp4")
            self.assertLessEqual(output.stat().st_size, MAX_BYTES)
        self.assertEqual(attempts, ["140k", "120k"])


if __name__ == "__main__":
    unittest.main()

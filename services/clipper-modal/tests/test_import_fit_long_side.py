"""A re-encoded import caps the long side too, not only the tier's short side.

The tier comment promises a 720x1280 frame at the top tier, but the scale
expression only capped the short side: a 720x2880 portrait source (or its
2880x720 landscape twin) re-encoded at full height/width, so the import
kept a frame far larger than any render it feeds.
"""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from spawn_clipper.importer import _fit


def source(path: Path, width: int, height: int) -> None:
    # MPEG-4 Part 2 is not h264, so _fit must take the libx264 re-encode path.
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-f", "lavfi",
        "-i", f"testsrc=size={width}x{height}:rate=10:duration=2",
        "-c:v", "mpeg4", "-an", str(path),
    ], check=True, capture_output=True)


def frame_size(path: Path) -> tuple[int, int]:
    stream = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_streams", "-of", "json", str(path)]))["streams"][0]
    return stream["width"], stream["height"]


class ImportFitLongSideTest(unittest.TestCase):
    def fit(self, width: int, height: int) -> tuple[int, int]:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / "download.mp4"
            source(path, width, height)
            output = _fit(path, root, 64 * 1024 * 1024, 60_000)
            self.assertEqual(output.name, "encoded.mp4")
            return frame_size(output)

    def test_extreme_portrait_long_side_is_capped(self):
        self.assertEqual(self.fit(720, 2880), (320, 1280))

    def test_extreme_landscape_long_side_is_capped(self):
        self.assertEqual(self.fit(2880, 720), (1280, 320))


if __name__ == "__main__":
    unittest.main()

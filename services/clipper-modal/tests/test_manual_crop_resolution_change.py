"""A manual render survives a source whose resolution changes mid-clip.

The importer copy path stores such a source as-is (a splice, a lens or
screen-recording resize), and the contain framing evaluates its scale
expression per frame, but the manual crop was fixed pixels computed from
the first frame's size: once a later frame shrank below that rectangle,
ffmpeg refused the whole encode and the render job failed.
"""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from spawn_clipper import runner


def resized_source(path: Path) -> None:
    """640x360 red for 2s, then 320x180 blue for 2s, one H.264 stream."""
    segments = []
    for name, size, color in (("a", "640x360", "red"), ("b", "320x180", "blue")):
        segment = path.with_suffix(f".{name}.ts")
        subprocess.run([
            "ffmpeg", "-v", "error", "-y", "-f", "lavfi",
            "-i", f"color=c={color}:s={size}:r=15:d=2",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest",
            str(segment),
        ], check=True, capture_output=True)
        segments.append(segment)
    subprocess.run([
        "ffmpeg", "-v", "error", "-y",
        "-i", f"concat:{segments[0]}|{segments[1]}",
        "-c", "copy", str(path),
    ], check=True, capture_output=True)


def frame_mean(path: Path, at: str) -> tuple[float, float, float]:
    raw = subprocess.check_output([
        "ffmpeg", "-v", "error", "-ss", at, "-i", str(path), "-frames:v", "1",
        "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
    count = len(raw) // 3
    return tuple(sum(raw[channel::3]) / count for channel in range(3))


class ManualCropResolutionChangeTest(unittest.TestCase):
    def test_manual_render_crosses_a_resolution_change(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "source.mp4"
            output = Path(tmp) / "clip.mp4"
            resized_source(source)
            width, height = runner._probe_size(source)
            self.assertEqual((width, height), (640, 360))
            clip = {
                "in_ms": 0, "out_ms": 4000, "framing": "manual",
                "crop": {"x": 0.34, "y": 0, "width": 0.32, "height": 1},
                "captions": [],
            }
            runner._encode_vertical(source, output, clip, width, height)
            stream = json.loads(subprocess.check_output([
                "ffprobe", "-v", "error", "-select_streams", "v:0",
                "-show_entries", "stream=width,height,duration", "-of", "json",
                str(output)]))["streams"][0]
            self.assertEqual((stream["width"], stream["height"]), (720, 1280))
            self.assertAlmostEqual(float(stream["duration"]), 4.0, delta=0.25)
            # The second segment is in the output, not cut at the resize.
            red, _, blue = frame_mean(output, "3")
            self.assertGreater(blue, 128)
            self.assertLess(red, 64)


if __name__ == "__main__":
    unittest.main()

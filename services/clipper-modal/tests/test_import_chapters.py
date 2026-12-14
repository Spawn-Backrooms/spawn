"""An imported clip carries none of the source's chapters, on either path.

The importer strips format metadata (`-map_metadata -1`) but not chapters:
a source's chapter track and titles (which can name people and places)
were copied into the imported MP4 on both the stream-copy and re-encode
paths, while every render encode strips metadata and chapters alike
(framing.py, runner.py). Nothing downstream consumes imported chapters.
"""
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from spawn_clipper.importer import _fit


def chaptered_source(path: Path, pix_fmt: str) -> None:
    chapters = path.with_suffix(".ffmeta")
    chapters.write_text(
        ";FFMETADATA1\n"
        "title=Private home video\n"
        "[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=1000\ntitle=At home\n"
        "[CHAPTER]\nTIMEBASE=1/1000\nSTART=1000\nEND=3000\ntitle=Later chapter\n",
        encoding="utf-8",
    )
    subprocess.run([
        "ffmpeg", "-v", "error", "-y",
        "-f", "lavfi", "-i", "testsrc2=s=640x360:r=15",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
        "-i", str(chapters),
        "-t", "3", "-map", "0:v:0", "-map", "1:a:0", "-map_metadata", "2",
        "-map_chapters", "2",
        "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", pix_fmt,
        "-c:a", "aac", str(path),
    ], check=True, capture_output=True)


def chapters_of(path: Path) -> list:
    probe = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "chapter_tags",
        "-of", "json", str(path)]))
    return probe.get("chapters", [])


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg required")
class ImportChaptersTest(unittest.TestCase):
    def test_copy_and_reencode_drop_source_chapters(self):
        # yuv420p H.264 + AAC takes the stream-copy path; yuv422p is not
        # browser-decodable, so it takes the re-encode path. Both share
        # the common output arguments and both carried the chapters.
        for pix_fmt in ("yuv420p", "yuv422p"):
            with tempfile.TemporaryDirectory() as d:
                root = Path(d)
                source = root / "source.mp4"
                chaptered_source(source, pix_fmt)
                self.assertEqual(len(chapters_of(source)), 2, pix_fmt)
                output = _fit(source, root, 10 * 1024 * 1024, 60_000)
                self.assertEqual(chapters_of(output), [], pix_fmt)


if __name__ == "__main__":
    unittest.main()

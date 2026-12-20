"""The legacy render_clips path must not upload a short or empty render.

render_chosen already probes its output with _assert_render_output before
uploading, so a clip past the source end is refused instead of delivered.
_render (run_job with render_clips=true) uploaded whatever
process_video_to_vertical produced: ffmpeg exits 0 with an empty MP4 when
the cut starts past the source end, so an empty file was PUT to the clip
URL and recorded as a successful render.
"""

import shutil
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from spawn_clipper import runner
from spawn_clipper.policy import PolicyError


def fake_main() -> types.ModuleType:
    main = types.ModuleType("main")

    def process_video_to_vertical(src, dst, **kwargs):
        shutil.copy(src, dst)

    main.process_video_to_vertical = process_video_to_vertical
    return main


@unittest.skipUnless(
    shutil.which("ffmpeg") and shutil.which("ffprobe"), "ffmpeg and ffprobe are required"
)
class LegacyRenderOutputDurationTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.source = self.root / "source.mp4"
        subprocess.run(
            [
                "ffmpeg", "-v", "error", "-y", "-f", "lavfi",
                "-i", "color=black:s=320x180:r=30:d=3",
                "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                str(self.source),
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60,
        )

    def render(self, in_ms, out_ms):
        clips = [{"in_ms": in_ms, "out_ms": out_ms}]
        job = {"aspect": "9:16", "clip_put_urls": ["https://example.com/clip"]}
        with mock.patch.dict(sys.modules, {"main": fake_main()}), \
                mock.patch.object(runner, "_put") as put:
            runner._render(self.source, clips, job, str(self.root))
        return clips, put

    def test_clip_beyond_source_end_is_never_uploaded(self):
        with self.assertRaises(PolicyError) as caught:
            self.render(10_000, 13_000)
        self.assertEqual(caught.exception.code, "RENDER_FAILED")

    def test_clip_past_source_end_is_never_uploaded(self):
        with self.assertRaises(PolicyError) as caught:
            self.render(2_000, 10_000)
        self.assertEqual(caught.exception.code, "RENDER_FAILED")

    def test_full_source_clip_still_uploads(self):
        clips, put = self.render(0, 3_000)
        put.assert_called_once()
        self.assertGreater(clips[0]["rendered_object"]["bytes"], 0)


if __name__ == "__main__":
    unittest.main()

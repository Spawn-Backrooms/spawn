"""An imported AAC track is remuxed only when it is AAC-LC.

HE-AAC, Main and LD streams are still codec "aac", exactly as a 10-bit
stream is still "h264", but AAC-LC is the profile browsers and phones
reliably decode in an MP4. A non-LC track must take the re-encode path,
which pins the native AAC-LC encoder, instead of being stream-copied.
"""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from spawn_clipper.importer import _fit


def source_with_audio_profile(path: Path, profile: str) -> None:
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=10:duration=2",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-profile:a", profile, "-shortest", "-f", "mp4", str(path),
    ], check=True, capture_output=True)


def audio_stream(path: Path) -> dict:
    return json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "a:0", "-show_streams", "-of", "json", str(path)]))["streams"][0]


class ImportFitAudioProfileTest(unittest.TestCase):
    def test_he_aac_import_is_reencoded_to_aac_lc_not_remuxed(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "download.mp4"
            source_with_audio_profile(source, "aac_he")
            self.assertEqual(audio_stream(source)["codec_name"], "aac")
            self.assertEqual(audio_stream(source)["profile"], "HE-AAC")
            output = _fit(source, root, 8 * 1024 * 1024, 60_000)
            self.assertEqual(output.name, "encoded.mp4")
            self.assertEqual(audio_stream(output)["profile"], "LC")

    def test_aac_lc_import_is_still_remuxed(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "download.mp4"
            source_with_audio_profile(source, "aac_low")
            self.assertEqual(audio_stream(source)["profile"], "LC")
            output = _fit(source, root, 8 * 1024 * 1024, 60_000)
            self.assertEqual(output.name, "copy.mp4")
            self.assertEqual(audio_stream(output)["profile"], "LC")


if __name__ == "__main__":
    unittest.main()

"""Regression: a dangling final s16le byte does not refuse the whole speech."""
import array
import importlib.util
import unittest
from pathlib import Path


def _load_preview():
    path = Path(__file__).resolve().parents[1] / "scripts" / "preview_captions.py"
    spec = importlib.util.spec_from_file_location("preview_captions", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class OddS16leSampleTest(unittest.TestCase):
    def test_a_dangling_final_byte_does_not_refuse_the_whole_speech(self):
        preview = _load_preview()
        # ffmpeg s16le output truncated mid-sample: the whole samples
        # decode, the dangling byte carries no sample.
        self.assertEqual(preview._decode_s16le(b"\x01\x00\xff\x7f\x99"),
                         array.array("h", [1, 32767]))
        self.assertEqual(preview._decode_s16le(b"\x99"), array.array("h"))


if __name__ == "__main__":
    unittest.main()

import importlib.util
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "qualify_public_import.py"


def _load_script():
    spec = importlib.util.spec_from_file_location("qualify_public_import", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


class EvidenceSourceUrlTest(unittest.TestCase):
    def test_strips_signed_query_and_fragment(self):
        module = _load_script()
        self.assertEqual(
            module._evidence_source_url(
                "https://media.example/trailer.mp4?token=abc#fragment"
            ),
            "https://media.example/trailer.mp4",
        )

    def test_port_url_unchanged(self):
        module = _load_script()
        url = "https://media.example:8443/trailer.mp4"
        self.assertEqual(module._evidence_source_url(url), url)

    def test_default_port_and_root_dot_canonicalized(self):
        module = _load_script()
        self.assertEqual(
            module._evidence_source_url(
                "https://media.example.:443/trailer.mp4?token=signed"
            ),
            "https://media.example/trailer.mp4",
        )


class TruncatedFlagTest(unittest.TestCase):
    def test_truncated_output_flag_is_not_the_flag(self):
        with tempfile.TemporaryDirectory() as directory:
            result = subprocess.run(
                [sys.executable, str(SCRIPT), "--out", directory],
                capture_output=True, text=True)
            self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
            self.assertIn("--out", result.stderr)


if __name__ == "__main__":
    unittest.main()

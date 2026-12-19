import importlib.util
import sys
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
            "https://media.example",
        )

    def test_port_preserved_path_dropped(self):
        module = _load_script()
        self.assertEqual(
            module._evidence_source_url("https://media.example:8443/trailer.mp4"),
            "https://media.example:8443",
        )

    def test_path_credentials_never_recorded(self):
        module = _load_script()
        for url in (
            "https://media.example/token=SECRET/trailer.mp4",
            "https://media.example/SECRET/trailer.mp4",
            "https://media.example/trailer.mp4;token=SECRET",
            "https://media.example/SECRET.mp4",
        ):
            recorded = module._evidence_source_url(url)
            self.assertNotIn("SECRET", recorded)
            self.assertEqual(recorded, "https://media.example")


if __name__ == "__main__":
    unittest.main()

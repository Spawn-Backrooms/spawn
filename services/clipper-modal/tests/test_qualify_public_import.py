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
            "https://media.example/trailer.mp4",
        )

    def test_port_url_unchanged(self):
        module = _load_script()
        url = "https://media.example:8443/trailer.mp4"
        self.assertEqual(module._evidence_source_url(url), url)

    def test_trailing_dot_and_default_port_fold_to_the_same_source(self):
        module = _load_script()
        # classify_import_url folds the trailing root dot and admits only
        # the default port, so these spellings fetch the same public file;
        # the evidence record must name it the same way.
        self.assertEqual(
            module._evidence_source_url(
                "https://media.example.:443/trailer.mp4?token=signed"
            ),
            "https://media.example/trailer.mp4",
        )
        self.assertEqual(
            module._evidence_source_url("https://MEDIA.example/trailer.mp4"),
            "https://media.example/trailer.mp4",
        )


if __name__ == "__main__":
    unittest.main()

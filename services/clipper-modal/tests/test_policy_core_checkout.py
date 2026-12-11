import tempfile
import unittest
from pathlib import Path

from spawn_clipper.policy import PolicyError, assert_core_checkout


class CoreCheckoutTest(unittest.TestCase):
    def test_missing_or_file_root_is_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with self.assertRaises(PolicyError) as caught:
                assert_core_checkout(root / "absent")
            self.assertEqual(caught.exception.code, "OPENSHORTS_CORE_MISSING")
            file_root = root / "main.py"
            file_root.write_text("")
            with self.assertRaises(PolicyError) as caught:
                assert_core_checkout(file_root)
            self.assertEqual(caught.exception.code, "OPENSHORTS_CORE_MISSING")

    def test_dangling_cloud_symlink_is_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "cloud").symlink_to(root / "absent-target")
            with self.assertRaises(PolicyError) as caught:
                assert_core_checkout(root)
            self.assertEqual(caught.exception.code, "OPENSHORTS_CLOUD_PRESENT")

    def test_clean_directory_passes(self):
        with tempfile.TemporaryDirectory() as directory:
            assert_core_checkout(directory)


if __name__ == "__main__":
    unittest.main()

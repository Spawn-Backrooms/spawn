import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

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

    def test_empty_directory_is_refused(self):
        # An empty directory has neither cloud marker, but it is not a
        # checkout: importing `main` from it would resolve elsewhere.
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(PolicyError) as caught:
                assert_core_checkout(directory)
            self.assertEqual(caught.exception.code, "OPENSHORTS_CORE_MISSING")

    def test_clean_checkout_with_core_module_passes(self):
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory) / "main.py").write_text("")
            assert_core_checkout(directory)


class RunnerCoreCheckoutTest(unittest.TestCase):
    def test_run_job_refuses_absent_file_and_empty_roots_before_download(self):
        from spawn_clipper import runner

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            file_root = root / "core-file"
            file_root.write_text("")
            empty_root = root / "empty"
            empty_root.mkdir()
            for core_root in (root / "absent", file_root, empty_root):
                with patch.object(runner, "CORE_ROOT", str(core_root)), patch.object(
                    runner, "_download"
                ) as download:
                    with self.assertRaises(PolicyError) as caught:
                        runner.run_job({"job_id": "core-checkout-probe"})
                    self.assertEqual(
                        caught.exception.code, "OPENSHORTS_CORE_MISSING"
                    )
                    download.assert_not_called()


class FramingCoreCheckoutTest(unittest.TestCase):
    def test_missing_or_empty_core_falls_back_without_mutating_path_or_env(self):
        from spawn_clipper.framing import reframe_clip

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            empty_root = root / "empty"
            empty_root.mkdir()
            for core_root in (root / "absent", empty_root):
                with patch(
                    "spawn_clipper.framing._whole_frame"
                ) as whole, patch.dict(os.environ, {"AUTO_LAYOUT": "sentinel"}):
                    used = reframe_clip(
                        root / "source", root / "output", str(core_root), "auto"
                    )
                    self.assertEqual(used, "whole_frame_fallback")
                    whole.assert_called_once()
                    self.assertNotIn(str(core_root), sys.path)
                    self.assertEqual(os.environ["AUTO_LAYOUT"], "sentinel")

    def test_cloud_present_core_surfaces_policy_error_without_mutation(self):
        from spawn_clipper.framing import reframe_clip

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "main.py").write_text("")
            (root / "cloud").mkdir()
            with patch(
                "spawn_clipper.framing._whole_frame"
            ) as whole, patch.dict(os.environ, {"AUTO_LAYOUT": "sentinel"}):
                with self.assertRaises(PolicyError) as caught:
                    reframe_clip(root / "source", root / "output", str(root), "auto")
                self.assertEqual(caught.exception.code, "OPENSHORTS_CLOUD_PRESENT")
                whole.assert_not_called()
                self.assertNotIn(str(root), sys.path)
                self.assertEqual(os.environ["AUTO_LAYOUT"], "sentinel")

    def test_import_failure_fallback_removes_inserted_core_root(self):
        from spawn_clipper.framing import reframe_clip

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            # Valid core module, but the rest of the pinned tree is absent,
            # so the import inside the fallback boundary fails.
            (root / "main.py").write_text("")
            with patch("spawn_clipper.framing._whole_frame"), patch.dict(
                sys.modules
            ):
                for name in (
                    "main",
                    "reframe_v2",
                    "screencast_layout",
                    "split_layout",
                    "active_speaker",
                    "layout_picker",
                ):
                    sys.modules.pop(name, None)
                used = reframe_clip(
                    root / "source", root / "output", str(root), "auto"
                )
                self.assertEqual(used, "whole_frame_fallback")
                self.assertNotIn(str(root), sys.path)


if __name__ == "__main__":
    unittest.main()

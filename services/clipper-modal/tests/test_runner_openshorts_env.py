import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from spawn_clipper import runner


class OpenshortsEnvFlagsTest(unittest.TestCase):
    def test_openshorts_forces_turned_off_flags_before_core_import(self):
        # setdefault preserved a preset ENABLE_URL_INGEST=1 and the
        # BILLING_ENABLED=false that refuse_publish_environment accepts
        # as disabled, handing both to the OpenShorts core as-is.
        seen = {}
        fake_main = types.ModuleType("main")

        def transcribe_video(_source):
            seen.update(
                BILLING_ENABLED=os.environ.get("BILLING_ENABLED"),
                ENABLE_URL_INGEST=os.environ.get("ENABLE_URL_INGEST"),
            )
            return {
                "language": "en",
                "segments": [{"start": 0, "end": 1, "text": "hello"}],
            }

        fake_main.transcribe_video = transcribe_video
        fake_main.download_youtube_video = lambda *_args: None
        with (
            tempfile.TemporaryDirectory() as tmpdir,
            mock.patch.dict(
                os.environ,
                {"BILLING_ENABLED": "false", "ENABLE_URL_INGEST": "1"},
            ),
            mock.patch.dict(sys.modules, {"main": fake_main}),
            mock.patch.object(sys, "path", list(sys.path)),
            mock.patch.object(runner, "CORE_ROOT", tmpdir),
            mock.patch.object(runner, "_block_url_ingest", lambda: None),
            mock.patch.object(runner, "_frame", return_value=None),
        ):
            transcript, frame, _picked = runner._openshorts(
                Path(tmpdir) / "source.mp4", {"duration_ms": 1000}
            )
        self.assertEqual(
            seen, {"BILLING_ENABLED": "0", "ENABLE_URL_INGEST": "0"}
        )
        self.assertEqual(transcript["segments"][0]["text"], "hello")
        self.assertIsNone(frame)
        self.assertIs(fake_main.download_youtube_video, runner._blocked)

    def test_render_chosen_forces_turned_off_flags_before_framing(self):
        # Auto/contain framing imports the same core main module, and
        # render_chosen never set either flag at all.
        seen = {}

        def encode(_source, output, _clip, _width, _height):
            seen.update(
                BILLING_ENABLED=os.environ.get("BILLING_ENABLED"),
                ENABLE_URL_INGEST=os.environ.get("ENABLE_URL_INGEST"),
            )
            Path(output).write_bytes(b"mp4")

        job = {
            "job_id": "render_env_flags",
            "source_get_url": "https://r2.example.com/bucket/source",
            "source_bytes": 3,
            "source_sha256": "0" * 64,
            "clips": [
                {
                    "in_ms": 0,
                    "out_ms": 2000,
                    "aspect": "9:16",
                    "framing": "auto",
                    "put_url": "https://r2.example.com/bucket/clip",
                }
            ],
        }
        with (
            mock.patch.dict(
                os.environ,
                {"BILLING_ENABLED": "false", "ENABLE_URL_INGEST": "true"},
            ),
            mock.patch.object(runner, "_download", lambda *_args: None),
            mock.patch.object(runner, "_probe_size", return_value=(720, 1280)),
            mock.patch.object(runner, "_encode_vertical", encode),
            mock.patch.object(runner, "_read_render", return_value=b"mp4"),
            mock.patch.object(runner, "_assert_render_output", lambda *_args: None),
            mock.patch.object(runner, "_put", lambda *_args: None),
        ):
            result = runner.render_chosen(job)
        self.assertEqual(
            seen, {"BILLING_ENABLED": "0", "ENABLE_URL_INGEST": "0"}
        )
        self.assertEqual(len(result["renders"]), 1)


if __name__ == "__main__":
    unittest.main()

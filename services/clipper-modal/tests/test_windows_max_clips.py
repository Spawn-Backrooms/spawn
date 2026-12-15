"""Regression: a non-positive clip cap suggests no clips."""
import unittest

from spawn_clipper.policy import windows_from_transcript


class NonPositiveMaxClipsTest(unittest.TestCase):
    def test_negative_cap_returns_no_clips(self):
        segments = [
            {"start_ms": 0, "end_ms": 16_000, "text": "First burst"},
            {"start_ms": 20_000, "end_ms": 36_000, "text": "Second burst"},
        ]
        self.assertEqual(windows_from_transcript(segments, 60_000, -1), [])
        self.assertEqual(windows_from_transcript(segments, 60_000, 0), [])
        self.assertEqual(len(windows_from_transcript(segments, 60_000, 2)), 2)


if __name__ == "__main__":
    unittest.main()

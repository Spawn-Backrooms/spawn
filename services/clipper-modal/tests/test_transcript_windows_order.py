import unittest

from spawn_clipper.policy import windows_from_transcript


class TranscriptWindowsOrderTest(unittest.TestCase):
    def test_out_of_order_segments_are_grouped_chronologically(self):
        # Grouping is a single chronological pass, so a segment listed after
        # a later burst used to be folded into that burst's window: one
        # 50-58s clip captioned "later hello middle", with the 0-28s speech
        # never suggested at all.
        clips = windows_from_transcript(
            [
                {"start_ms": 50_000, "end_ms": 58_000, "text": "later"},
                {"start_ms": 0, "end_ms": 8_000, "text": "hello"},
                {"start_ms": 20_000, "end_ms": 28_000, "text": "middle"},
            ],
            60_000,
            3,
        )
        self.assertEqual(
            [(c["in_ms"], c["out_ms"]) for c in clips],
            [(0, 28_000), (50_000, 58_000)],
        )
        self.assertEqual(
            [c["captions"][0]["text"] for c in clips],
            ["hello middle", "later"],
        )

    def test_malformed_entries_still_skip_without_aborting(self):
        clips = windows_from_transcript(
            [
                None,
                {"start_ms": 50_000, "end_ms": 58_000, "text": "later"},
                {"start_ms": float("inf"), "end_ms": 4_000, "text": "broken"},
                {"start_ms": 0, "end_ms": 8_000, "text": "hello"},
            ],
            60_000,
            3,
        )
        self.assertEqual(
            [(c["in_ms"], c["out_ms"]) for c in clips],
            [(0, 8_000), (50_000, 58_000)],
        )


if __name__ == "__main__":
    unittest.main()

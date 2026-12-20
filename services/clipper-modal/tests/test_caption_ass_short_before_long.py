import unittest

from spawn_clipper import runner


class CaptionAssShortBeforeLongTest(unittest.TestCase):
    def test_short_caption_before_long_caption_does_not_overlap_it(self):
        # 511-513 ms rounds to 0.51-0.52 and the following 514-600 ms
        # caption starts at 0.51, so resolving the short caption against
        # the long caption as an anchored neighbour emitted both events
        # starting at 0.51. They must be split into disjoint intervals.
        ass = runner._ass(
            [
                {"text": "short", "from_ms": 511, "to_ms": 513},
                {"text": "long", "from_ms": 514, "to_ms": 600},
            ],
            duration_ms=5000,
        )
        dialogues = [
            line for line in ass.splitlines() if line.startswith("Dialogue:")
        ]
        self.assertEqual(
            [(line.split(",")[1], line.split(",")[2]) for line in dialogues],
            [("0:00:00.51", "0:00:00.52"), ("0:00:00.52", "0:00:00.60")],
        )

    def test_short_word_before_long_word_keeps_its_karaoke_state(self):
        # The same rounding on the karaoke path coalesced the short
        # word's state away entirely, so its highlight never showed.
        ass = runner._ass(
            [{"text": "short long", "from_ms": 511, "to_ms": 600}],
            [
                {"text": "short", "from_ms": 511, "to_ms": 513},
                {"text": "long", "from_ms": 514, "to_ms": 600},
            ],
            duration_ms=5000,
        )
        dialogues = [
            line for line in ass.splitlines() if line.startswith("Dialogue:")
        ]
        self.assertEqual(
            [(line.split(",")[1], line.split(",")[2]) for line in dialogues],
            [("0:00:00.51", "0:00:00.52"), ("0:00:00.52", "0:00:00.60")],
        )


if __name__ == "__main__":
    unittest.main()

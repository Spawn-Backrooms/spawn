import unittest

from spawn_clipper.runner import _ass


def renderable(index):
    return {
        "from_ms": index * 1000,
        "to_ms": index * 1000 + 500,
        "text": f"caption {index}",
    }


class AssCaptionCapFilterTest(unittest.TestCase):
    def test_skipped_rows_do_not_consume_the_32_row_cap(self):
        # The cap is on the rendered track: a blank row, a non-dict row
        # and a row wholly past the clip end render nothing, so the 32
        # renderable captions after them all reach the ASS document.
        captions = [
            {"from_ms": 0, "to_ms": 500, "text": "   "},
            "not a caption row",
            {"from_ms": 99_000, "to_ms": 99_500, "text": "past the clip"},
            *[renderable(index) for index in range(32)],
        ]
        document = _ass(captions, duration_ms=32_000)
        events = [line for line in document.splitlines()
                  if line.startswith("Dialogue:")]
        self.assertEqual(len(events), 32)
        self.assertIn("caption 0", events[0])
        self.assertIn("caption 31", events[-1])

    def test_cap_still_stops_at_32_renderable_captions(self):
        captions = [renderable(index) for index in range(33)]
        document = _ass(captions, duration_ms=33_000)
        events = [line for line in document.splitlines()
                  if line.startswith("Dialogue:")]
        self.assertEqual(len(events), 32)
        self.assertIn("caption 31", events[-1])
        self.assertNotIn("caption 32", document)


if __name__ == "__main__":
    unittest.main()

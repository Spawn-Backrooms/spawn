import unittest

from spawn_clipper.policy import MAX_CAPTION_TEXT, truncate_caption_text
from spawn_clipper.runner import _captions_between, _transcript


class CaptionNumericPrependTest(unittest.TestCase):
    def test_numeric_signs_survive_leading_blank_removal(self):
        for number in (
            "\u0605\u0661",
            "\u06dd\u0662",
            "\u0890\u06f3",
            "\u08e24",
            "\U000110bd\U00011067",
            "\U000110cd\U00011068",
        ):
            with self.subTest(number=number):
                self.assertEqual(truncate_caption_text("\u200b" * 300 + " \u2060" + number), number)

    def test_sign_requires_an_adjacent_decimal_digit(self):
        self.assertEqual(truncate_caption_text("\u0891\u200b"), "")
        self.assertEqual(truncate_caption_text("\u0891 \u0661"), "\u0661")
        self.assertEqual(truncate_caption_text("\u0891\u200b\u0661"), "\u0661")
        self.assertEqual(truncate_caption_text("\u0891text"), "text")
        self.assertEqual(truncate_caption_text("\u0891\u00b2"), "\u00b2")

    def test_sign_and_digit_count_toward_utf16_limit(self):
        number = "\u0605\u0661"
        emoji = "\U0001f600"
        self.assertEqual(
            truncate_caption_text(number + emoji * MAX_CAPTION_TEXT),
            number + emoji * ((MAX_CAPTION_TEXT - 2) // 2),
        )
        self.assertEqual(truncate_caption_text(number, 1), "\u0661")

        sign, digit = "\U000110bd", "\U00011067"
        self.assertEqual(truncate_caption_text(sign + digit, 4), sign + digit)
        self.assertEqual(truncate_caption_text(sign + digit, 3), digit)
        self.assertEqual(truncate_caption_text(sign + digit, 1), "")

    def test_whole_segment_preserves_numeric_sign(self):
        number = "\u0600\u0661\u0662"
        segment = {"start": 0.1, "end": 1.5, "text": "\u200b" + number}
        self.assertEqual(
            _captions_between(_transcript({"segments": [segment]}, 2000), 0, 2000),
            [{"start_ms": 100, "end_ms": 1500, "text": number}],
        )

    def test_partial_segment_preserves_numeric_sign_in_contained_word(self):
        number = "\u0891\u06f5"
        segment = {
            "start_ms": 0,
            "end_ms": 3000,
            "text": "before " + number + " after",
            "words": [
                {"start_ms": 0, "end_ms": 750, "text": "before"},
                {"start_ms": 1000, "end_ms": 1750, "text": "\u200b" + number},
                {"start_ms": 2250, "end_ms": 3000, "text": "after"},
            ],
        }
        self.assertEqual(
            _captions_between({"segments": [segment]}, 500, 2500),
            [{"start_ms": 1000, "end_ms": 1750, "text": number}],
        )

    def test_legacy_language_label_still_strips_leading_format_sign(self):
        result = _transcript({"language": "\u0600\u0661", "segments": []}, 2000)
        self.assertEqual(result["language"], "\u0661")


if __name__ == "__main__":
    unittest.main()

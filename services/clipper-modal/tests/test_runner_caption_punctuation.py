import unittest

from spawn_clipper.runner import _ass, _words_match_captions


def _captions(text):
    return [{"from_ms": 500, "to_ms": 1500, "text": text}]


def _words(texts):
    step = 1000 // len(texts)
    return [
        {"from_ms": 500 + i * step, "to_ms": 500 + (i + 1) * step, "text": text}
        for i, text in enumerate(texts)
    ]


class RunnerCaptionPunctuationTest(unittest.TestCase):
    def test_curly_apostrophe_caption_matches_straight_words(self):
        self.assertTrue(_words_match_captions(
            _captions("Don’t stop"), _words(["Don't", "stop"]), 2000))

    def test_curly_quotes_and_en_dash_caption_matches_straight_words(self):
        self.assertTrue(_words_match_captions(
            _captions("“well–known” moment"),
            _words(['"well-known"', "moment"]), 2000))

    def test_different_word_still_does_not_match(self):
        self.assertFalse(_words_match_captions(
            _captions("Don’t stop"), _words(["Don't", "go"]), 2000))

    def test_curly_caption_renders_karaoke_word_highlighting(self):
        ass = _ass(_captions("Don’t stop"), _words(["Don't", "stop"]),
                   duration_ms=2000)
        # Karaoke events carry a per-word colour tag; the sentence
        # fallback does not.
        self.assertIn(r"{\c&H", ass)

    def test_double_prime_and_double_quote_measurements_render_karaoke(self):
        for caption, words in (
            ("6″", ['6"']),
            ('6"', ["6″"]),
            ("6′ 2″", ["６＇", "２＂"]),
        ):
            with self.subTest(caption=caption, words=words):
                ass = _ass(_captions(caption), _words(words), duration_ms=2000)
                self.assertIn(r"{\c&H", ass)

    def test_mismatched_double_prime_measurement_renders_sentence_fallback(self):
        for word in ('7"', "6''"):
            with self.subTest(word=word):
                ass = _ass(_captions("6″"), _words([word]), duration_ms=2000)
                self.assertNotIn(r"{\c&H", ass)

    def test_different_word_renders_sentence_fallback(self):
        ass = _ass(_captions("Don’t stop"), _words(["Don't", "go"]),
                   duration_ms=2000)
        self.assertNotIn(r"{\c&H", ass)


if __name__ == "__main__":
    unittest.main()

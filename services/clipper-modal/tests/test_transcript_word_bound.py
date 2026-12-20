import unittest

from spawn_clipper.policy import MAX_CAPTION_WORDS, PolicyError
from spawn_clipper.runner import _transcript_words
from spawn_clipper.transcript import MAX_TEXT_BYTES, normalize_transcript


class _CountingWord(dict):
    reads = 0

    def get(self, key, default=None):
        type(self).reads += 1
        return super().get(key, default)


class TranscriptWordBoundTest(unittest.TestCase):
    def test_oversized_word_list_is_not_scanned_word_by_word(self):
        # _transcript_words retains at most MAX_CAPTION_WORDS words and
        # returns [] for a longer list, so validating the timing of every
        # word in an oversized list is unbounded work for a segment whose
        # words can never be retained.
        _CountingWord.reads = 0
        words = [
            _CountingWord(start=0.0, end=0.5, word="hi")
            for _ in range(MAX_CAPTION_WORDS * 40)
        ]
        raw = {"segments": [{"start": 0, "end": 1, "text": "hi", "words": words}]}
        value = normalize_transcript(raw, 60_000, _transcript_words)
        self.assertEqual(value["evidence"]["word_timed_segments"], 0)
        self.assertNotIn("words", value["segments"][0])
        self.assertEqual(_CountingWord.reads, 0)

    def test_word_list_at_the_cap_is_still_retained(self):
        words = [
            {"start": index / 1000, "end": (index + 1) / 1000, "word": "hi"}
            for index in range(MAX_CAPTION_WORDS)
        ]
        raw = {"segments": [{"start": 0, "end": 1, "text": "hi", "words": words}]}
        value = normalize_transcript(raw, 60_000, _transcript_words)
        self.assertEqual(value["evidence"]["word_timed_segments"], 1)
        self.assertEqual(len(value["segments"][0]["words"]), MAX_CAPTION_WORDS)

    def test_retained_word_text_is_bounded_in_aggregate(self):
        # Each segment below retains MAX_CAPTION_WORDS words of 64 bytes
        # while its segment text is two bytes, so the segment-text
        # aggregate stays tiny: without an aggregate bound on retained
        # word text, a transcript could carry orders of magnitude more
        # word text than MAX_TEXT_BYTES.
        per_segment = MAX_CAPTION_WORDS * 64
        at_cap = MAX_TEXT_BYTES // per_segment

        def raw(count):
            return {"segments": [
                {"start": segment, "end": segment + 1, "text": "hi", "words": [
                    {"start": segment + index / 1000,
                     "end": segment + (index + 1) / 1000, "word": "x" * 64}
                    for index in range(MAX_CAPTION_WORDS)]}
                for segment in range(count)]}

        value = normalize_transcript(raw(at_cap), 60_000, _transcript_words)
        self.assertEqual(value["evidence"]["word_timed_segments"], at_cap)
        with self.assertRaises(PolicyError) as raised:
            normalize_transcript(raw(at_cap + 1), 60_000, _transcript_words)
        self.assertEqual(str(raised.exception), "TRANSCRIPT_TEXT_LIMIT")


if __name__ == "__main__":
    unittest.main()

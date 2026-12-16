"""Prohibited controls at the edge of transcript text are refused, not stripped.

normalize_transcript stripped segment text and the language label before
checking them for prohibited characters. strip() also removes the
whitespace-class controls (VT, FF, FS/GS/RS/US, NEL) and the line/paragraph
separators, so an edge one was silently erased and the segment/label
accepted, while the same character inside the text was refused with
TRANSCRIPT_TEXT_INVALID / TRANSCRIPT_LANGUAGE_INVALID. A segment of only
such a control was likewise counted as empty speech instead of refused.
"""

import unittest

from spawn_clipper.policy import PolicyError
from spawn_clipper.runner import _transcript_words
from spawn_clipper.transcript import normalize_transcript


def normalized(raw, duration_ms=30_000):
    return normalize_transcript(raw, duration_ms, _transcript_words)


class TranscriptEdgeControlsTest(unittest.TestCase):
    def test_edge_whitespace_controls_in_segment_text_are_refused(self):
        for text in (
            "\x0bhello",
            "hello\x0c",
            "\x1chello\x1f",
            "\x85hello",
            "\x0b",
            "\x85",
        ):
            with self.subTest(text=text):
                with self.assertRaises(PolicyError) as caught:
                    normalized({"segments": [{"start": 0, "end": 1, "text": text}]})
                self.assertEqual(caught.exception.code, "TRANSCRIPT_TEXT_INVALID")

    def test_edge_controls_in_language_label_are_refused(self):
        for language in ("\x0ben", "en\x85", "\u2028en", "en\u2029", "\ten"):
            with self.subTest(language=language):
                with self.assertRaises(PolicyError) as caught:
                    normalized({"language": language, "segments": []})
                self.assertEqual(caught.exception.code, "TRANSCRIPT_LANGUAGE_INVALID")

    def test_ordinary_edge_whitespace_is_still_stripped(self):
        value = normalized({
            "language": " en ",
            "segments": [{"start": 0, "end": 1, "text": " \t hello \n"}],
        })
        self.assertEqual(value["language"], "en")
        self.assertEqual(value["segments"][0]["text"], "hello")


if __name__ == "__main__":
    unittest.main()

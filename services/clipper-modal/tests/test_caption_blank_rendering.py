"""Blank-rendering caption rows are refused like whitespace-only rows.

Transcript normalization already treats a segment or word made only of
zero-width format characters, variation selectors, or blank fillers as
empty speech. Caption admission (validate_captions /
validate_caption_words) and the edit manifest (_cues) only checked
strip(), which removes none of those characters, so a caption that
displays as nothing was admitted and burned as a blank caption.
"""
import hashlib
import json
import unittest
from pathlib import Path

from spawn_clipper.edit_plan import read_edit_manifest
from spawn_clipper.policy import (
    PolicyError,
    validate_caption_words,
    validate_captions,
)

BLANK_ONLY = [
    "\u200b",
    "\u2060",
    "\ufeff",
    "\u00ad",
    "\u2800",
    "\u3164",
    "\ufe0f",
    " \u200b ",
]


def _envelope(plan):
    encoded = json.dumps(plan, separators=(",", ":"), sort_keys=True,
                         ensure_ascii=False)
    return {
        "version": "spawn.clip-edit.v2",
        "canonical_json": encoded,
        "sha256": hashlib.sha256(encoded.encode()).hexdigest(),
    }


class CaptionBlankRenderingTest(unittest.TestCase):
    def test_validate_captions_rejects_blank_rendering_text(self):
        for text in BLANK_ONLY:
            with self.subTest(text=repr(text)), self.assertRaises(PolicyError):
                validate_captions(
                    [{"from_ms": 0, "to_ms": 1000, "text": text}], 1000)

    def test_validate_caption_words_rejects_blank_rendering_text(self):
        for text in BLANK_ONLY:
            with self.subTest(text=repr(text)), self.assertRaises(PolicyError):
                validate_caption_words(
                    [{"from_ms": 0, "to_ms": 1000, "text": text}], 1000)

    def test_edit_manifest_rejects_blank_rendering_cues(self):
        fixture = json.loads(
            (Path(__file__).parent / "fixtures" / "clip-edit-v2.json")
            .read_text())
        for text in BLANK_ONLY:
            if text != text.strip():
                continue
            plan = json.loads(fixture["canonical_json"])
            plan["captions"] = [{"from_ms": 0, "to_ms": 1000, "text": text}]
            plan["caption_words"] = [
                {"from_ms": 0, "to_ms": 1000, "text": text}]
            with self.subTest(text=repr(text)), self.assertRaisesRegex(
                    PolicyError, "RENDER_EDIT_MANIFEST_INVALID"):
                read_edit_manifest(_envelope(plan))

    def test_visible_text_with_joiners_still_passes(self):
        validate_captions(
            [{"from_ms": 0, "to_ms": 1000, "text": "گزارش پژوهش‌گران"}], 1000)
        validate_caption_words(
            [{"from_ms": 0, "to_ms": 1000, "text": "hello"}], 1000)


if __name__ == "__main__":
    unittest.main()

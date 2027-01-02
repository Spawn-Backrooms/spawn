import hashlib
import json
import unittest
from pathlib import Path

from spawn_clipper.edit_plan import read_edit_manifest
from spawn_clipper.policy import PolicyError


def _envelope(plan):
    encoded = json.dumps(plan, separators=(",", ":"), sort_keys=True, ensure_ascii=False)
    return {
        "version": "spawn.clip-edit.v2",
        "canonical_json": encoded,
        "sha256": hashlib.sha256(encoded.encode()).hexdigest(),
    }


def _plan(caption_text, word_texts):
    fixture = json.loads(
        (Path(__file__).parent / "fixtures" / "clip-edit-v2.json").read_text())
    plan = json.loads(fixture["canonical_json"])
    plan["captions"] = [{"from_ms": 500, "to_ms": 1500, "text": caption_text}]
    step = 1000 // len(word_texts)
    plan["caption_words"] = [
        {"from_ms": 500 + i * step, "to_ms": 500 + (i + 1) * step, "text": text}
        for i, text in enumerate(word_texts)
    ]
    return plan


class EditPlanCaptionPunctuationTest(unittest.TestCase):
    def test_curly_apostrophe_caption_matches_straight_word(self):
        plan = _plan("Don’t stop", ["Don't", "stop"])
        self.assertEqual(read_edit_manifest(_envelope(plan))["captions"], plan["captions"])

    def test_curly_quotes_and_en_dash_caption_matches_straight_words(self):
        plan = _plan("“well–known” moment", ['"well-known"', "moment"])
        self.assertEqual(read_edit_manifest(_envelope(plan))["captions"], plan["captions"])

    def test_double_prime_and_double_quote_measurements_match(self):
        for caption, words in (
            ("6″", ['6"']),
            ('6"', ["6″"]),
            ("6′ 2″", ["６＇", "２＂"]),
        ):
            with self.subTest(caption=caption, words=words):
                plan = _plan(caption, words)
                self.assertEqual(read_edit_manifest(_envelope(plan))["captions"], plan["captions"])

    def test_mismatched_double_prime_measurement_is_rejected(self):
        for word in ('7"', "6''"):
            with self.subTest(word=word):
                plan = _plan("6″", [word])
                with self.assertRaisesRegex(PolicyError, "RENDER_EDIT_MANIFEST_INVALID"):
                    read_edit_manifest(_envelope(plan))

    def test_different_word_still_rejected(self):
        plan = _plan("Don’t stop", ["Don't", "go"])
        with self.assertRaisesRegex(PolicyError, "RENDER_EDIT_MANIFEST_INVALID"):
            read_edit_manifest(_envelope(plan))


if __name__ == "__main__":
    unittest.main()

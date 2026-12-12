"""The yt-dlp format selector caps the short side, like _fit does.

A height<=480 cap alone fetches a 9:16 portrait Short at 240x426 (the
largest rendition whose height fits), even though the import pipeline is
built around a 480 short side and _fit keeps portrait tiers by width.
Each size/codec tier therefore tries a portrait width cap before the
landscape height cap, so portrait sources are fetched at 480x854 while
landscape selection is unchanged.
"""
import unittest

from spawn_clipper.importer import YTDLP_FORMAT

# Alternatives in fallback order, exactly as yt-dlp tries them.
TIERS = YTDLP_FORMAT.split("/")


class ImportFormatPortraitTest(unittest.TestCase):
    def test_tier_order_is_portrait_first_at_each_cap(self):
        self.assertEqual(
            TIERS,
            [
                # 480 short side, H.264/AAC preferred.
                "bv*[aspect_ratio<1][width<=480][vcodec^=avc1]+ba[acodec^=mp4a]",
                "b[aspect_ratio<1][width<=480][vcodec^=avc1]",
                "bv*[height<=480][vcodec^=avc1]+ba[acodec^=mp4a]",
                "b[height<=480][vcodec^=avc1]",
                # 480 short side, any codec.
                "bv*[aspect_ratio<1][width<=480]+ba",
                "b[aspect_ratio<1][width<=480]",
                "bv*[height<=480]+ba",
                "b[height<=480]",
                # 720 short side, any codec.
                "bv*[aspect_ratio<1][width<=720]+ba",
                "b[aspect_ratio<1][width<=720]",
                "bv*[height<=720]+ba",
                "b[height<=720]",
                # Worst available, as before.
                "wv*+wa",
                "w",
            ],
        )

    def test_portrait_tiers_cap_width_not_height(self):
        for tier in TIERS:
            if "aspect_ratio<1" in tier:
                self.assertIn("[width<=", tier)
                self.assertNotIn("[height<=", tier)

    def test_every_height_tier_is_preceded_by_its_portrait_tier(self):
        # If a height tier came first, a portrait source would match it at a
        # much smaller size (240x426 for the 480 cap) and never reach the
        # width-capped tier that fetches the intended rendition.
        for index, tier in enumerate(TIERS):
            if "[height<=" in tier:
                cap = tier.split("[height<=")[1].split("]")[0]
                portrait = [
                    earlier
                    for earlier in TIERS[:index]
                    if f"[aspect_ratio<1][width<={cap}]" in earlier
                ]
                self.assertTrue(portrait, f"no portrait tier before {tier!r}")


if __name__ == "__main__":
    unittest.main()

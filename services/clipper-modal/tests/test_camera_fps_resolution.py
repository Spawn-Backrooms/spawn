"""Frame-aligned camera commands must keep distinct frame timestamps.

Timestamps are formatted with eight decimals, so above 1e8 fps consecutive
frame midpoints collapse to the same emitted timestamp and the later crop
position overwrites the earlier frame instead of applying on its own frame.
"""

import unittest

from spawn_clipper.camera_path import frame_aligned_commands


class FrameAlignedFpsResolution(unittest.TestCase):
    def test_unrepresentable_frame_rate_is_refused(self):
        for fps in (100_000_001, 1e12):
            with self.assertRaises(ValueError):
                frame_aligned_commands([100, 200], fps)

    def test_high_real_frame_rate_keeps_distinct_timestamps(self):
        lines = frame_aligned_commands([100, 200, 300], 240)
        stamps = [line.split()[0] for line in lines]
        self.assertEqual(len(set(stamps)), 3)


if __name__ == "__main__":
    unittest.main()

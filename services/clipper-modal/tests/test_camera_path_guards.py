import unittest
from spawn_clipper.camera_path import _interpolate_boxes, frame_aligned_commands, smooth_scene_camera


class CameraPathGuardsTest(unittest.TestCase):
    def test_frame_aligned_commands_rejects_malformed_or_injectable_target(self):
        for bad_target in [
            "",
            "   ",
            "crop@c x 0;\n0.00000000 evil",
            "crop@c;evil",
            "crop c",
            "all",
            None,
            123,
        ]:
            with self.assertRaises(ValueError, msg=f"accepted bad target: {bad_target!r}"):
                frame_aligned_commands([100], 30.0, target=bad_target)  # type: ignore[arg-type]

    def test_frame_aligned_commands_rejects_negative_camera_positions(self):
        with self.assertRaises(ValueError):
            frame_aligned_commands([-1], 30.0)
        with self.assertRaises(ValueError):
            frame_aligned_commands([100, -50], 30.0)

    def test_frame_aligned_commands_normalizes_negative_zero(self):
        lines = frame_aligned_commands([-0.0, 10], 30.0)
        self.assertEqual(lines, ["0.00000000 crop@c x 0;", "0.01666667 crop@c x 10;"])

    def test_frame_aligned_commands_rejects_fractional_camera_positions(self):
        for bad_x in (10.5, 0.1):
            with self.assertRaises(ValueError, msg=f"accepted fractional position: {bad_x!r}"):
                frame_aligned_commands([100, bad_x], 30.0)

    def test_frame_aligned_commands_normalizes_integral_float_positions(self):
        lines = frame_aligned_commands([100.0, 100, 104.0], 30.0)
        self.assertEqual(lines, ["0.00000000 crop@c x 100;", "0.05000000 crop@c x 104;"])

    def test_frame_aligned_commands_keeps_huge_fps_timestamps_in_frame_window(self):
        # Eight decimals resolve 10 ns: at 1e8 fps the frame 1 and frame 2
        # changes both formatted as 0.00000001, and at 1e9 fps every
        # change formatted as 0.00000000, so FFmpeg applied the last
        # position from the first frame.
        for fps in (1e8, 1e9):
            lines = frame_aligned_commands([100, 200, 300, 400], fps)
            stamps = [float(line.split(" ", 1)[0]) for line in lines]
            self.assertEqual(len(set(stamps)), len(stamps), msg=f"fps={fps}: {lines}")
            for i, stamp in enumerate(stamps):
                if i:
                    self.assertLess((i - 1) / fps, stamp, msg=f"fps={fps}: {lines}")
                    self.assertLess(stamp, i / fps, msg=f"fps={fps}: {lines}")
        # A frame interval below float timestamp resolution cannot be
        # placed between frames at all; refuse it instead of emitting
        # collapsed command times.
        with self.assertRaises(ValueError):
            frame_aligned_commands([100, 200], 1e18)

    def test_interpolate_boxes_normalizes_list_boxes_to_float_tuples(self):
        out = _interpolate_boxes([[10, 20, 30, 40], (10.0, 20.0, 30.0, 40.0), [20, 20, 30, 40]])
        self.assertEqual(out, [(10.0, 20.0, 30.0, 40.0), (15.0, 20.0, 30.0, 40.0), (20.0, 20.0, 30.0, 40.0)])
        for box in out:
            self.assertIsInstance(box, tuple)

    def test_smooth_scene_camera_falls_back_on_fractional_pixel_dimensions(self):
        xs = [90, 95, 100]
        boxes = [None, None, None]
        # Fractional crop/video widths are not pixel counts: rounding
        # a position clamped to a fractional max_x could land past it.
        self.assertEqual(smooth_scene_camera(xs, boxes, 30.0, 100.5, 200), xs)
        self.assertEqual(smooth_scene_camera(xs, boxes, 30.0, 100, 200.5), xs)
        # Integral float dimensions keep smoothing.
        self.assertEqual(len(smooth_scene_camera(xs, boxes, 30.0, 100.0, 200.0)), 3)


if __name__ == "__main__":
    unittest.main()

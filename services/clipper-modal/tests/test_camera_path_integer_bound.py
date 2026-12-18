import unittest

from spawn_clipper.camera_path import smooth_scene_camera


class CameraPathIntegerBoundTest(unittest.TestCase):
    def test_rounding_stays_inside_the_padded_face_bound(self):
        # One frame, face x=133 w=50, crop 100: the 35% composition pad is
        # 17.5, so the feasible crop interval is [100.5, 115.5]. The raw
        # position 0 clamps to 100.5, and plain round() took that to 100
        # (banker's rounding), clipping the padded right edge at 200.5.
        # The nearest integer inside the interval is 101.
        self.assertEqual(
            smooth_scene_camera([0], [(133, 0, 50, 50)], 30, 100, 1000),
            [101],
        )

    def test_rounding_stays_below_the_padded_face_bound(self):
        # Mirror image: face x=219 w=50 gives the interval [186.5, 201.5];
        # a raw position past it clamps to 201.5, which round() took to
        # 202, past the padded left edge. The nearest integer inside the
        # interval is 201.
        self.assertEqual(
            smooth_scene_camera([900], [(219, 0, 50, 50)], 30, 100, 1000),
            [201],
        )


if __name__ == "__main__":
    unittest.main()

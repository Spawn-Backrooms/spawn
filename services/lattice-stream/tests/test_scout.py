import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from spawn_lattice_stream import box, scout

DRAWS = {"device": "Tesla T4", "driver": "620.70.06", "place": "aws eu-west", "libraries": True, "vulkan": True, "egl": True,
         "video": True, "draws": True, "why": "", "seconds": 4.0}
BARE = {**DRAWS, "driver": "620.70.10", "libraries": False, "vulkan": False, "egl": False, "video": False, "draws": False,
        "why": "Found no drivers!"}


def row(one, **found):
    return {"try": one.key, "gpu": one.gpu, "kind": one.kind, "usd": 0.01, **found}


class Money(unittest.TestCase):
    def worst(self, spent, wave):
        chosen = scout.affordable(wave, spent)
        film = max((one.usd(box.FILM_SECONDS + 30, scout.FILM_CORES) for one in chosen), default=0)
        return chosen, spent + sum(one.most for one in chosen) + film

    def test_the_first_group_runs_whole_and_the_worst_case_stays_under_a_dollar(self):
        chosen, first = self.worst(0, scout.WAVES[0])
        self.assertEqual(chosen, scout.WAVES[0])
        self.assertLess(first, scout.LIMIT_USD)
        for spent in (0, 0.1, 0.3, sum(one.most for one in chosen)):
            self.assertLess(self.worst(spent, scout.WAVES[1])[1], scout.LIMIT_USD)
        self.assertLess(scout.LIMIT_USD, 1)

    def test_nothing_starts_once_the_money_is_gone(self):
        self.assertEqual(scout.affordable(scout.WAVES[1], scout.LIMIT_USD), [])

    def test_every_try_is_known_and_different(self):
        tries = [one for wave in scout.WAVES for one in wave]
        self.assertEqual(len({one.key for one in tries}), len(tries))
        self.assertLessEqual({one.gpu for one in tries}, set(scout.GPU_USD))
        self.assertLessEqual(max(map(len, scout.WAVES)), 10)  # Modal's Starter plan runs 10 GPUs at once


class Report(unittest.TestCase):
    def test_every_ending_fits_in_a_chat(self):
        t4, l4 = scout.WAVES[0][:2]
        every = [one for wave in scout.WAVES for one in wave]
        up = {"way": "webgpu", "lattice": "UP", "frames_a_second": 29.5, "clip": "webgpu-clip.mp4"}
        for word, rows in {
            "NO:": [row(one, **BARE) for one in every],
            "YES: Lattice drew on T4": [row(t4, **DRAWS, lattice=up), row(l4, **DRAWS)],
            "HALF:": [row(t4, **DRAWS, lattice={"way": "webgl", "lattice": "NO_GRAPHICS"}), row(l4, problem="no machine was free")],
        }.items():
            with self.subTest(word=word):
                text = scout.table({"run": "r", "rows": rows, "skipped": [], "usd": 0.12})
                self.assertIn(word, text)
                self.assertLess(len(text), 2500)
                self.assertLessEqual(max(map(len, text.splitlines())), 230)


class Box(unittest.TestCase):
    def play(self, seen, said):
        filmed, out = [], io.StringIO()
        with (mock.patch.object(box, "driver", lambda: dict(seen)), mock.patch("sys.stdin", io.StringIO(said)), contextlib.redirect_stdout(out),
              mock.patch.object(box, "film", lambda *given: filmed.append(given) or {"lattice": "UP"})):
            box.main("/scout/r", "/chrome")
        return [json.loads(line) for line in out.getvalue().splitlines()], len(filmed)

    def test_it_films_only_when_it_draws_and_is_told_to(self):
        self.assertEqual(self.play(BARE, "go\n")[1], 0)
        self.assertEqual(self.play(DRAWS, "")[1], 0)
        lines, filmed = self.play(DRAWS, "go\n")
        self.assertEqual((filmed, lines[1]["draws"], lines[2]), (1, True, {"lattice": "UP"}))

    def film(self, seen, answers):
        tried = []

        async def attempt(_chrome, way, token):
            tried.append(way)
            answer = answers[way]
            if isinstance(answer, Exception):
                raise answer
            self.assertEqual(token, "sak_x")
            return {**answer, "files": {"clip.mp4": b"x"}}
        with tempfile.TemporaryDirectory() as folder:
            found = box.film(seen, Path(folder, "r"), "sak_x", "/chrome", attempt)
            return tried, found, sorted(path.name for path in Path(folder, "r").iterdir())

    def test_the_first_way_that_opens_lattice_ends_the_film(self):
        up = {"lattice": "UP", "frames_a_second": 30.0}
        self.assertEqual(self.film(DRAWS, {"webgpu": up})[0], ["webgpu"])
        tried, found, files = self.film(DRAWS, {"webgpu": RuntimeError("x"), "webgl": {"lattice": "NO_GRAPHICS"}, "egl": up})
        self.assertEqual((tried, found["clip"]), (["webgpu", "webgl", "egl"], "egl-clip.mp4"))
        self.assertEqual(files, ["egl-clip.mp4", "webgl-clip.mp4"])
        self.assertEqual(self.film({**DRAWS, "vulkan": False}, {"egl": {"lattice": "NO_GRAPHICS"}})[1], {"way": "egl", "lattice": "NO_GRAPHICS"})

    def test_a_machine_with_no_chip_answers_quickly_and_in_full(self):
        seen = box.driver()
        self.assertEqual(set(seen), set(DRAWS))
        self.assertFalse(seen["draws"])
        self.assertGreaterEqual(box.age(), 0)


if __name__ == "__main__":
    unittest.main()

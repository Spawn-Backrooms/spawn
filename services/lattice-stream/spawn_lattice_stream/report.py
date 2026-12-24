"""One text that explains a machine. It is sent again after every step, so a machine that dies still explains itself."""

from __future__ import annotations

import time

LONGEST = 9000  # letters a part. The whole has to fit into one paste


class Report:
    def __init__(self, keep, clock=time.monotonic):
        """keep(text) stores it. The last text wins."""
        self.keep, self.clock, self.began = keep, clock, clock()
        self.parts: dict[str, str] = {}

    def add(self, title: str, words: str) -> None:
        """A part of the report. The same title again replaces it."""
        words = str(words).strip()
        if len(words) > LONGEST:
            words = f"{words[:LONGEST // 3]}\n[...]\n{words[-LONGEST * 2 // 3:]}"
        at = self.parts.get(title, f"{self.clock() - self.began:.0f} s\n").split("\n", 1)[0]
        self.parts[title] = f"{at}\n{words}"
        self.keep(str(self))

    def __str__(self) -> str:
        return "\n\n".join(f"== {title} ({part.split(chr(10), 1)[0]}) ==\n{part.split(chr(10), 1)[1]}" for title, part in self.parts.items()) + "\n"

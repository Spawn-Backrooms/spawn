"""Tells the real game from a black picture, a card or a loading screen, from tiny grey pictures of the recording.

The limits come from screenshots of Lattice on 23 December 2026. Neighbouring dots differ in 5% of its loading screen, and
in 28% to 60% of its rooms and its night view.
"""

from __future__ import annotations

from collections import deque

WIDTH = 64
LEAST_DETAIL = 0.12
LEAST_CHANGE = 0.25


def detail(look: bytes) -> float:
    """How much of the picture has something in it: the share of dots that differ from the one beside them."""
    pairs = [(at, at + 1) for at in range(len(look) - 1) if at % WIDTH < WIDTH - 1]
    return sum(abs(look[a] - look[b]) > 5 for a, b in pairs) / len(pairs)


def change(before: bytes, now: bytes) -> float:
    """The share of dots that look different now."""
    return sum(abs(a - b) > 4 for a, b in zip(before, now, strict=True)) / len(now)


class Judge:
    """Give it one look a second. `sure` turns true once a detailed, moving picture has been there for ten."""

    def __init__(self, seconds: int = 10):
        self.looks: deque[bytes] = deque(maxlen=seconds)

    def add(self, look: bytes) -> bool:
        self.looks.append(look)
        return self.sure

    @property
    def _moved(self) -> float:
        return max((change(self.looks[0], look) for look in self.looks), default=0.0)

    @property
    def sure(self) -> bool:
        full = len(self.looks) == self.looks.maxlen
        return full and min(map(detail, self.looks)) >= LEAST_DETAIL and self._moved >= LEAST_CHANGE

    @property
    def why(self) -> str:
        """What is wrong with the picture, when it never became sure."""
        most = max(map(detail, self.looks), default=0.0)
        if most < 0.01:
            return "BLANK_PICTURE"
        return "EMPTY_PICTURE" if most < LEAST_DETAIL else "STILL_PICTURE"

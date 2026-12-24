"""Finds a way to run Chrome on this machine that draws on the chip and gets the drawing into the picture."""

from __future__ import annotations

import asyncio
import re
from collections.abc import AsyncIterator
from pathlib import Path

from spawn_lattice_stream.chrome import WAYS, Chrome, ChromeError
from spawn_lattice_stream.picture import Judge
from spawn_lattice_stream.screen import ScreenError, driver_modules

CHIP = re.compile(r"nvidia|geforce|rtx", re.I)
LEAST_PICTURES = 12  # a second
WAY_SECONDS = 80  # for one way, whatever Chrome or the driver does. What hangs is killed, and the next way starts afresh


async def try_way(chrome_path: str, name: str, size: tuple[int, int, int], keep, chip: re.Pattern = CHIP, seconds: int = 6,
                  limit: float = WAY_SECONDS) -> dict:
    """Shows our own WebGPU test card. Says which chip drew it, and whether the recording has it. Always answers in time."""
    width, height, fps = size
    found = {"chip": "", "drawn": 0, "pictures": 0.0, "problem": None}

    def explain(words: str) -> None:
        keep(f"trouble-{name}.txt", words.encode())

    try:
        if WAYS.get(name, (None,))[0] == "card":
            await asyncio.to_thread(driver_modules)  # a long download the first time, so it has its own limits
        async with asyncio.timeout(limit), Chrome(chrome_path, name, width, height, fps, explain=explain) as chrome:
            await chrome.open(f"http://127.0.0.1:{chrome.port}/testcard")
            judge = Judge(seconds)
            for _ in range(seconds * 3):
                await asyncio.sleep(1)
                if judge.add(await chrome.look()):
                    break
            card = await chrome.run(chrome.game, "card")
            found.update(chip=card["chip"][:80], drawn=card["frames"], pictures=round(await chrome.pace(3), 1))
            if card["state"] != "drawing":
                found["problem"] = f"DREW_NOTHING: {card['state']}"[:120]
            elif not chip.search(card["chip"]):
                found["problem"] = "NOT_THE_CARD"
            elif not judge.sure:
                found["problem"] = f"{judge.why}: drew, but it is not in the picture"
            elif found["pictures"] < LEAST_PICTURES:
                found["problem"] = "TOO_SLOW"
            keep(f"card-{name}.jpg", await chrome.frame())
            keep(f"card-{name}.txt", (await chrome.graphics()).encode())
    except (ChromeError, ScreenError) as error:
        found["problem"] = f"DID_NOT_RUN: {error}"[:300]
    except TimeoutError:
        found["problem"] = f"DID_NOT_RUN: not finished in {limit:g} s"
    return found


async def find(chrome_path: str, size: tuple[int, int, int], keep, told, first: str | None = None, names=None, **options) -> AsyncIterator[str]:
    """The ways that work here, best first, each as soon as it is found. A stream starts with the one its check found."""
    names = list(names or WAYS)
    if first in names:
        names.sort(key=lambda name: name != first)
    for name in names:
        found = await try_way(chrome_path, name, size, keep, **options)
        told(name, found)
        if not found["problem"]:
            yield name


def fresh_profile(folder: Path = Path("/tmp/spawn-profile")) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    return folder

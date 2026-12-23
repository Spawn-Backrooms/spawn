"""Finds a way to run Chrome on this machine that draws on the chip and gets the drawing into the picture."""

from __future__ import annotations

import asyncio
import re
from pathlib import Path

from spawn_lattice_stream.chrome import WAYS, Chrome, ChromeError
from spawn_lattice_stream.picture import Judge

CHIP = re.compile(r"nvidia|geforce|rtx", re.I)
LEAST_PICTURES = 12  # a second


async def try_way(chrome_path: str, name: str, size: tuple[int, int, int], keep, chip: re.Pattern = CHIP, seconds: int = 6) -> dict:
    """Shows our own WebGPU test card. Says which chip drew it, and whether the recording has it."""
    width, height, fps = size
    found = {"chip": "", "drawn": 0, "pictures": 0.0, "problem": None}
    try:
        async with Chrome(chrome_path, name, width, height, fps) as chrome:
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
    except (ChromeError, asyncio.TimeoutError) as error:
        found["problem"] = f"DID_NOT_RUN: {error}"[:200]
    return found


async def find(chrome_path: str, size: tuple[int, int, int], keep, told, first: str | None = None, all_of_them: bool = True, names=None, **options) -> list[str]:
    """The ways that work here, best first. A stream whose check already found one starts with that one and stops there."""
    names, works = list(names or WAYS), []
    if first in names:
        names.sort(key=lambda name: name != first)
    for name in names:
        found = await try_way(chrome_path, name, size, keep, **options)
        told(name, found)
        if not found["problem"]:
            works.append(name)
            if not all_of_them:
                break
    return works


def fresh_profile(folder: Path = Path("/tmp/spawn-profile")) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    return folder

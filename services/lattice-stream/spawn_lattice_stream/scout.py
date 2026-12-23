"""One command that settles whether any Modal machine can draw Lattice, for less than a dollar.

    modal run --quiet --detach -m spawn_lattice_stream.scout          # paid, see WAVES and LIMIT_USD
    modal run --quiet -m spawn_lattice_stream.scout --last            # prints the last answer again, starts nothing

It looks at several GPU types, places and kinds of machine at once, for seconds each. The first machine that opens
its graphics chip goes on, in the same container, to open the real Lattice and film 20 seconds of it. If none of the
first group draws, a second group tries other places. Nothing is sent anywhere, and nothing stays running.
"""

import asyncio
import contextlib
import json
import os
import time
from dataclasses import dataclass
from pathlib import Path

import modal

from spawn_lattice_stream.box import FILM_SECONDS
from spawn_lattice_stream.service import CHROME, SECRET_NAME, chrome_image

# modal.com/pricing, read 22 December 2026, in dollars a second.
GPU_USD = {"T4": 0.000150, "L4": 0.000206, "A10": 0.000275, "L40S": 0.000553, "A100-40GB": 0.000608, "RTX-PRO-6000": 0.000942}
# A Sandbox's CPU and memory cost three times a Function's. The higher price is used for both, so the bill can only be lower.
CORE_USD, GIB_USD = 0.00003942, 0.00000667
CORES, FILM_CORES, MEMORY_GIB = 1.0, 6.0, 4
# Naming a wide region costs 1.15 times as much. The page gives no price for naming a cloud, so this takes the highest it lists.
REGION_TIMES, CLOUD_TIMES = 1.15, 1.75

LIMIT_USD = 0.95
START_SECONDS = 100  # how long to wait for a machine
LOOK_SECONDS = 40    # how long it may take to answer
CAPTAIN_SECONDS = 1200


@dataclass(frozen=True)
class Try:
    gpu: str
    kind: str = "function"
    region: str | None = None
    cloud: str | None = None

    @property
    def key(self) -> str:
        return "-".join(part for part in (self.gpu, self.kind, self.region or self.cloud or "any") if part)

    def usd(self, seconds: float, cores: float = CORES) -> float:
        times = CLOUD_TIMES if self.cloud else REGION_TIMES if self.region else 1.0
        return seconds * times * (GPU_USD[self.gpu] + cores * CORE_USD + MEMORY_GIB * GIB_USD)

    @property
    def most(self) -> float:
        return self.usd(START_SECONDS + LOOK_SECONDS)


# A T4 in a Sandbox in Europe is what drew Chrome for another project on 4 December 2026. L40S is the other type with a
# report of Vulkan opening on today's driver. Three T4 Functions without a region already failed here.
WAVES = [
    [Try("T4", "sandbox", region="eu"), Try("L4", "sandbox"), Try("L4"), Try("A10"), Try("L40S"), Try("A100-40GB"), Try("RTX-PRO-6000")],
    [Try("T4", "sandbox", cloud="aws"), Try("T4", cloud="oci"), Try("T4", region="ap"), Try("L4", cloud="gcp"), Try("L4", region="eu"),
     Try("A10", region="us"), Try("A10", "sandbox", region="eu"), Try("L40S", "sandbox", region="eu"), Try("L40S", region="us")],
]

app = modal.App("spawn-lattice-scout")
# The source is baked in here, not mounted, so the captain can hand the same image to a Sandbox.
image = chrome_image.add_local_python_source("spawn_lattice_stream", copy=True, ignore=["**/__pycache__/**"])
secret = modal.Secret.from_name(SECRET_NAME)
notes = modal.Dict.from_name("spawn-lattice-scout", create_if_missing=True)
shelf = modal.Volume.from_name("spawn-lattice-scout", create_if_missing=True)
SHELF = Path("/scout")


@app.function(image=image, gpu="T4", cpu=(CORES, 8.0), memory=(MEMORY_GIB * 1024, 12288), secrets=[secret], volumes={str(SHELF): shelf},
              timeout=LOOK_SECONDS + FILM_SECONDS + 30, startup_timeout=START_SECONDS, retries=0, single_use_containers=True)
def look(run: str, key: str) -> dict:
    from spawn_lattice_stream import box

    notes[f"{run}:{key}:up"] = box.age()
    seen = box.driver()
    # The first machine that draws takes the film. This write can only succeed once.
    seen["film"] = seen["draws"] and notes.put(f"{run}:film", key, skip_if_exists=True)
    notes[f"{run}:{key}"] = seen
    if not seen["film"]:
        return {}
    answer = box.film(seen, SHELF / run, os.environ.get("SPAWN_LATTICE_STREAM_SPAWN_TOKEN", ""), CHROME)
    shelf.commit()
    return answer


async def _note(key: str, seconds: float):
    until = time.monotonic() + seconds
    while (found := await notes.get.aio(key)) is None:
        if time.monotonic() > until:
            raise TimeoutError
        await asyncio.sleep(1)
    return found


async def as_function(run: str, one: Try) -> dict:
    row, began = {}, time.monotonic()
    call = await look.with_options(gpu=one.gpu, region=one.region, cloud=one.cloud).spawn.aio(run, one.key)
    try:
        # Never more than the whole wait, in case the machine reports its host's age instead of its own.
        row["up"] = min(await _note(f"{run}:{one.key}:up", START_SECONDS), time.monotonic() - began)
        began = time.monotonic()
        row |= await _note(f"{run}:{one.key}", LOOK_SECONDS)
        if row["film"]:
            row["lattice"] = await call.get.aio(timeout=FILM_SECONDS + 30)
    except TimeoutError:
        row["problem"] = "no machine was free" if "up" not in row else "it did not answer in time"
    finally:
        row["held"] = time.monotonic() - began
        await call.cancel.aio(terminate_containers=True)
    return row


async def _lines(stream):
    rest = ""
    async for piece in stream:
        rest += piece
        while "\n" in rest:
            line, rest = rest.split("\n", 1)
            if line.startswith("{"):
                yield json.loads(line)


async def as_sandbox(run: str, one: Try) -> dict:
    row, began = {}, time.monotonic()
    machine = await modal.Sandbox.create.aio(
        "python", "-m", "spawn_lattice_stream.box", str(SHELF / run), CHROME, app=app,
        # This container runs the image the Sandbox needs, so the same one is used by its id.
        image=modal.Image.from_id(os.environ["MODAL_IMAGE_ID"]), workdir="/root", secrets=[secret], volumes={str(SHELF): shelf},
        gpu=one.gpu, region=one.region, cloud=one.cloud, cpu=(CORES, 8.0), memory=(MEMORY_GIB * 1024, 12288),
        timeout=START_SECONDS + LOOK_SECONDS + FILM_SECONDS + 30,
    )
    try:
        lines = _lines(machine.stdout)
        row["up"] = min((await asyncio.wait_for(anext(lines), START_SECONDS))["up"], time.monotonic() - began)
        began = time.monotonic()
        row |= await asyncio.wait_for(anext(lines), LOOK_SECONDS)
        row["film"] = row["draws"] and await notes.put.aio(f"{run}:film", one.key, skip_if_exists=True)
        if row["film"]:
            machine.stdin.write("go\n")
            await machine.stdin.drain.aio()
            row["lattice"] = await asyncio.wait_for(anext(lines), FILM_SECONDS + 30)
            # It ends by itself now. Ending it from here could lose the clip on its way to the volume.
            with contextlib.suppress(Exception):
                await asyncio.wait_for(machine.wait.aio(raise_on_termination=False), 20)
    except TimeoutError:
        row["problem"] = "no machine was free" if "up" not in row else "it did not answer in time"
    except StopAsyncIteration:
        row["problem"] = "it ended without an answer"
    finally:
        row["held"] = time.monotonic() - began
        await machine.terminate.aio()
    return row


async def attempt(run: str, one: Try) -> dict:
    began = time.monotonic()
    try:
        row = await (as_sandbox if one.kind == "sandbox" else as_function)(run, one)
    except Exception as error:  # a refused region or cloud, or a full account, is an answer too
        row = {"problem": f"{type(error).__name__}: {error}"[:160], "held": time.monotonic() - began}
    seconds = row.pop("held") + row.pop("up", 0)
    row["usd"] = round(one.usd(seconds, FILM_CORES if row.get("film") else CORES), 4)
    return {"try": one.key, "gpu": one.gpu, "kind": one.kind, **row}


def affordable(wave: list[Try], spent: float) -> list[Try]:
    """The tries that still fit under the limit if every one of them, and a film on the dearest, takes as long as it may."""
    chosen, reserved = [], spent + CAPTAIN_SECONDS * (0.25 * CORE_USD + GIB_USD)
    for one in wave:
        film = max(other.usd(FILM_SECONDS + 30, FILM_CORES) for other in [*chosen, one])
        if reserved + one.most + film <= LIMIT_USD:
            chosen.append(one)
            reserved += one.most
    return chosen


@app.function(image=image, cpu=0.25, memory=512, volumes={str(SHELF): shelf}, timeout=CAPTAIN_SECONDS, retries=0, max_containers=1)
async def captain(run: str) -> dict:
    rows, skipped = [], []
    for wave in WAVES:
        chosen = affordable(wave, sum(row["usd"] for row in rows))
        skipped += [one.key for one in wave if one not in chosen]
        rows += await asyncio.gather(*(attempt(run, one) for one in chosen))
        if any(row.get("draws") for row in rows):
            break
    report = {"run": run, "rows": rows, "skipped": skipped, "usd": round(sum(row["usd"] for row in rows), 2)}
    (SHELF / "last.json").write_text(json.dumps(report))
    await shelf.commit.aio()
    return report


def table(report: dict) -> str:
    """Short enough to paste into a chat, whatever happened."""
    def yes(value) -> str:
        return "yes" if value else "no"

    lines = [f"{'GPU':<13}{'as':<9}{'where':<20}{'driver':<12}{'files':<6}{'vulkan':<7}{'egl':<5}{'video':<6}"]
    for row in report["rows"]:
        head = f"{row['gpu']:<13}{row['kind']:<9}"
        if "draws" not in row:
            lines.append(f"{head}{row.get('problem', 'no answer')[:70]}")
            continue
        lines.append(f"{head}{row['place'][:19]:<20}{row['driver']:<12}{yes(row['libraries']):<6}{yes(row['vulkan']):<7}{yes(row['egl']):<5}{yes(row['video']):<6}")
    drew = sorted({row["gpu"] for row in report["rows"] if row.get("draws")}, key=GPU_USD.get)
    filmed = next((row for row in report["rows"] if row.get("lattice")), None)
    if filmed and filmed["lattice"].get("clip"):
        found = filmed["lattice"]
        lines.append(f"YES: Lattice drew on {filmed['gpu']} ({filmed['try']}, {found['way']}), {found.get('frames_a_second', 0)} new frames a second.")
    elif drew:
        lines.append(f"HALF: a graphics chip opened on {', '.join(drew)}, but Lattice did not: {json.dumps(filmed['lattice'])[:200] if filmed else 'the film never started'}")
    else:
        whys = sorted({row["why"] for row in report["rows"] if row.get("why")})
        lines.append("NO: no Modal machine opened a graphics chip." + (f" Last error: {whys[0][:120]}" if whys else ""))
    if len(drew) > 1:
        lines.append(f"Types that can draw, cheapest first: {', '.join(drew)}")
    lines.append(f"At most ${report['usd']:.2f} spent, by list prices.")
    return "\n".join(lines)


@app.local_entrypoint()
def scout(last: bool = False, out: str = "scout"):
    if last:
        try:
            report = json.loads(b"".join(shelf.read_file("last.json")))
        except FileNotFoundError:
            print("No answer has been saved yet.")
            return
    else:
        print(f"Looking at Modal's GPUs. About 5 minutes, ${LIMIT_USD:.2f} at the very most.")
        print("If your internet drops, wait 10 minutes and run it again with --last at the end.")
        report = captain.spawn(time.strftime("%Y%m%d-%H%M%S", time.gmtime())).get()
    print(table(report))
    clip = next((row["lattice"]["clip"] for row in report["rows"] if (row.get("lattice") or {}).get("clip")), None)
    if clip:
        folder = Path(out)
        folder.mkdir(parents=True, exist_ok=True)
        for wait in (0, 5, 15):  # a clip can take a few seconds to reach the volume
            time.sleep(wait)
            with contextlib.suppress(Exception), open(folder / "lattice.mp4", "wb") as file:
                if shelf.read_file_into_fileobj(f"{report['run']}/{clip}", file):
                    print(f"Clip: {folder / 'lattice.mp4'}")
                    return
        print("The clip is not here yet. Run the same command with --last in a minute.")

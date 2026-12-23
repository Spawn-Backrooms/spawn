"""The hosted service: the control page, and the relay between a rented machine and X.

    python -m spawn_lattice_stream.call setup    # asks for the keys, then deploys this

Modal runs only small computers here. No Modal GPU could draw Lattice, so the filming is hired from Vast.ai.
Deploying starts nothing.
"""

import asyncio
import io
import os
import tarfile
import time
from pathlib import Path

import modal

from spawn_lattice_stream.api import Api, encode, read_body
from spawn_lattice_stream.policy import MAX_REQUEST_BYTES, OVERLAP_SECONDS, PARTS, part_times, settings
from spawn_lattice_stream.streams import Streams

# Its own app, secrets and stores. It never uses the clipper's, the mint's or the 3D service's.
APP_NAME = SECRET_NAME = "spawn-lattice-stream"
CONTROL_SECRET_NAME = "spawn-lattice-stream-control"
PACKAGE = Path(__file__).parent
CLIPS = Path("/moments")

app = modal.App(APP_NAME)
records = modal.Dict.from_name("spawn-lattice-streams", create_if_missing=True)
clips = modal.Volume.from_name("spawn-lattice-moments", create_if_missing=True)
stream_secret = modal.Secret.from_name(SECRET_NAME)


def with_source(image: modal.Image) -> modal.Image:
    # The page and the scripts travel with the code, which Modal would leave out by default.
    return image.add_local_python_source("spawn_lattice_stream", ignore=["**/__pycache__/**"])


web_image = with_source(modal.Image.debian_slim(python_version="3.12").pip_install("fastapi==0.136.1"))
# The same Ubuntu, and so the same FFmpeg, as the rented machine has. What both make has to fit together.
relay_image = with_source(
    modal.Image.from_registry("ubuntu:24.04", add_python="3.12").apt_install("ca-certificates", "ffmpeg", "fonts-liberation").pip_install("websockets==17.4")
)

# What a new machine runs first. It gets this package from the control page, with the machine's own key.
START = r"""#!/bin/bash
exec > >(tee -a /var/log/spawn-lattice.log) 2>&1
export DEBIAN_FRONTEND=noninteractive
command -v curl >/dev/null || { apt-get update -qq; apt-get install -y -qq --no-install-recommends ca-certificates curl >/dev/null; }
# A host that left the graphics half of the driver out is no use. It says so at once, before anything else is fetched.
if ! find /usr -name 'libGLX_nvidia.so*' -o -name 'libEGL_nvidia.so*' 2>/dev/null | grep -q .; then
  for i in 1 2 3; do curl -fsS -m 20 -o /dev/null -H "Authorization: Bearer $SPAWN_LATTICE_KEY" -H "x-failed: NO_DRIVER" "$SPAWN_LATTICE_HUB/v1/machine" && exit; done
fi
mkdir -p /srv/code && cd /srv/code
for i in 1 2 3 4 5 6; do
  curl -fsSL -m 60 -H "Authorization: Bearer $SPAWN_LATTICE_KEY" "$SPAWN_LATTICE_HUB/v1/code" | tar -xz && break
  sleep 5
done
nohup bash spawn_lattice_stream/machine.sh >>/var/log/spawn-lattice.log 2>&1 </dev/null &
"""


def package() -> bytes:
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode="w:gz") as archive:
        for path in sorted(PACKAGE.glob("*")):
            if path.suffix in (".py", ".html", ".sh"):
                archive.add(path, f"spawn_lattice_stream/{path.name}")
    return data.getvalue()


def addresses(env, stream: dict, part: int) -> list[str]:
    """Where this part of the stream goes. A check goes nowhere."""
    if not stream["send"]:
        return []
    return [f"{env['SPAWN_LATTICE_STREAM_X_URL'].rstrip('/')}/{env[f'SPAWN_LATTICE_STREAM_X_KEY_{part + 1}']}"]


# Modal does not take a non-preemptible computer back in the middle of a broadcast. At three times the list price it is still about
# four cents an hour. It may use more than it asks for, as it does for a minute to draw the card.
@app.function(
    image=relay_image, secrets=[stream_secret], volumes={CLIPS: clips}, cpu=0.125, memory=768, nonpreemptible=True, timeout=24 * 3600,
    retries=modal.Retries(max_retries=8, initial_delay=1.0, backoff_coefficient=1.0), max_containers=PARTS, single_use_containers=True,
)
def relay(stream_id: str, part: int = 0, hub: str = "") -> None:
    """Carries one part of an accepted stream. Started again after a crash, it goes on where the store says it was."""
    from spawn_lattice_stream.director import Director
    from spawn_lattice_stream.game import login_link
    from spawn_lattice_stream.relay import PORT, Relay
    from spawn_lattice_stream.vast import Vast

    streams = Streams(records)
    stream = streams.get(stream_id)
    if stream is None or streams.ended(stream_id):
        return
    start, end = part_times(stream, part)
    try:
        where, token = addresses(os.environ, stream, part), os.environ["SPAWN_LATTICE_STREAM_SPAWN_TOKEN"]
        director = Director(streams, stream_id, Vast(os.environ["SPAWN_LATTICE_STREAM_VAST_KEY"]),
                            float(os.environ["SPAWN_LATTICE_STREAM_BUDGET_USD"]), START, hub)
    except (KeyError, ValueError) as error:
        print(f"the secret is not complete: {error}")
        streams.end(stream_id, "NOT_SET_UP")
        return
    job = Relay(
        streams=streams, stream_id=stream_id, addresses=where, login=lambda: login_link(token), folder=CLIPS, director=director,
        # While two parts overlap, the first one still decides about the machine.
        directs=lambda: part == 0 or time.time() >= start + OVERLAP_SECONDS, until=end, kept=clips.commit,
    )

    async def carry() -> str:
        async with job.listen():
            with modal.forward(PORT) as tunnel:
                address = tunnel.url.replace("https://", "wss://")
                streams.open_feed(stream_id, part, address)
                following = asyncio.create_task(follow())
                try:
                    return await job.run()
                finally:
                    following.cancel()
                    streams.close_feed(stream_id, part, address)

    async def follow() -> None:
        """Starts the next part while this one is still on air."""
        after = part_times(stream, part + 1)[0]
        if part + 1 < PARTS and after < stream["deadline"]:
            await asyncio.sleep(max(0.0, after - time.time()))
            if streams.first(f"part:{stream_id}:{part + 1}"):
                await relay.spawn.aio(stream_id, part + 1, hub)

    print(f"part {part + 1} ended: {asyncio.run(carry())}")


@app.function(image=web_image, secrets=[stream_secret], timeout=300, schedule=modal.Period(minutes=10), max_containers=1)
def sweep() -> None:
    """Deletes every machine of ours while no stream is on, in case the relay could not."""
    from spawn_lattice_stream import director
    from spawn_lattice_stream.vast import Vast

    if Streams(records).current() is None and (key := os.environ.get("SPAWN_LATTICE_STREAM_VAST_KEY")):
        director.sweep(Vast(key))


def build_web(api: Api):
    from fastapi import FastAPI, Request, Response
    from fastapi.concurrency import run_in_threadpool

    web = FastAPI(title="SPAWN Lattice stream", docs_url=None, redoc_url=None, openapi_url=None)
    remote = PACKAGE.joinpath("remote.html").read_text("utf-8")
    page_headers = {
        "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src blob:; img-src blob:; "
                                   "connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
    }

    @web.get("/")
    async def page():
        return Response(remote, 200, page_headers, "text/html; charset=utf-8")

    @web.api_route("/{path:path}", methods=["GET", "POST"])
    async def route(request: Request):
        body = await read_body(request, MAX_REQUEST_BYTES)
        if body is None:
            code, content = 413, {"error": "REQUEST_TOO_LARGE"}
        else:
            code, content = await run_in_threadpool(api.handle, request.method, request.url.path, request.headers, body)
        raw = isinstance(content, bytes)
        return Response(content if raw else encode(content), code, {"cache-control": "no-store"}, "application/octet-stream" if raw else "application/json")

    return web


def moments() -> list[str]:
    clips.reload()
    checks = sorted((CLIPS / "checks").glob("*.*"), key=lambda path: path.stat().st_mtime, reverse=True)[:40]
    return [f"checks/{path.name}" for path in checks] + [path.name for path in sorted(CLIPS.glob("*.mp4"), reverse=True)][:24]


def moment(name: str) -> bytes | None:
    path = CLIPS / name
    return path.read_bytes() if path.is_file() else None


# One container that takes one request at a time, so two starts can never both find the stage empty.
@app.function(image=web_image, secrets=[modal.Secret.from_name(CONTROL_SECRET_NAME)], volumes={CLIPS: clips.read_only()}, timeout=60, max_containers=1)
@modal.asgi_app()
def control():
    return build_web(Api(
        streams=Streams(records), config=settings(os.environ), moments=moments, read=moment, code=package,
        spawn=lambda stream_id: relay.spawn(stream_id, 0, control.get_web_url()),
        sweep=lambda: sweep.spawn(),
    ))

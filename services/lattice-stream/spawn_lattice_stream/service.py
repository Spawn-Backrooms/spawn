"""The hosted service: a signed start and stop in front of one GPU machine.

    modal run -m spawn_lattice_stream.service::probe    # one short paid check, sends nothing anywhere
    modal deploy -m spawn_lattice_stream.service

Deploying starts nothing and leaves the service off. See README.md for the switch.
"""

import asyncio
import os
import time

import modal

from spawn_lattice_stream.api import Api, encode, read_body
from spawn_lattice_stream.policy import CPU_CORES, FPS, GPU, MAX_REQUEST_BYTES, MEMORY_GIB, SIZES, settings
from spawn_lattice_stream.streams import Streams

# Its own app, secret and store. It never uses the clipper's, the mint's or the 3D service's.
APP_NAME = SECRET_NAME = "spawn-lattice-stream"
CONTROL_SECRET_NAME = "spawn-lattice-stream-control"

# The Chrome this was tested with, from Google's own download address.
CHROME_VERSION = "161.0.8219.4"
CHROME_SHA256 = "bab3d35844e4db61a3393fef2347fb6c8f41d2e8a5eaafb2aa87e4696684d859"
CHROME_URL = f"https://storage.googleapis.com/chrome-for-testing-public/{CHROME_VERSION}/linux64/chrome-linux64.zip"
CHROME = "/opt/chrome-linux64/chrome"

app = modal.App(APP_NAME)
records = modal.Dict.from_name("spawn-lattice-streams", create_if_missing=True)


def with_source(image: modal.Image) -> modal.Image:
    # The two HTML pages travel with the code, which Modal would leave out by default.
    return image.add_local_python_source("spawn_lattice_stream", ignore=["**/__pycache__/**"])


web_image = with_source(modal.Image.debian_slim(python_version="3.12").pip_install("fastapi==0.136.1"))
chrome_image = (
    modal.Image.from_registry("ubuntu:24.04", add_python="3.12")
    .apt_install(
        "ca-certificates", "curl", "unzip", "ffmpeg", "fonts-liberation", "fonts-noto-color-emoji",
        # Modal mounts the NVIDIA driver, and that driver needs these loaders beside it.
        "libvulkan1", "vulkan-tools", "libglvnd0", "libgl1", "libglx0", "libegl1",
        # What Chrome itself links to.
        "libasound2t64", "libatk-bridge2.0-0t64", "libatk1.0-0t64", "libatspi2.0-0t64", "libcairo2", "libcups2t64",
        "libdbus-1-3", "libgbm1", "libglib2.0-0t64", "libnspr4", "libnss3", "libpango-1.0-0", "libx11-6", "libxcb1",
        "libxcomposite1", "libxdamage1", "libxext6", "libxfixes3", "libxkbcommon0", "libxrandr2",
    )
    .run_commands(
        f"curl -fsSL -o /tmp/chrome.zip {CHROME_URL}",
        f"echo '{CHROME_SHA256}  /tmp/chrome.zip' | sha256sum --check",
        "unzip -q /tmp/chrome.zip -d /opt && rm /tmp/chrome.zip",
        f"{CHROME} --version",
    )
    .pip_install("websockets==17.4")
    # NVIDIA's container tools mount only the computing half of the driver unless the image asks for all of it.
    .env({"NVIDIA_DRIVER_CAPABILITIES": "all"})
)
gpu_image = with_source(chrome_image)
stream_secret = modal.Secret.from_name(SECRET_NAME)
machine = {"image": gpu_image, "gpu": GPU, "cpu": CPU_CORES, "memory": MEMORY_GIB * 1024, "retries": 0}


@app.function(**machine, secrets=[stream_secret], timeout=24 * 3600, max_containers=1, single_use_containers=True)
def broadcast(stream_id: str) -> None:
    """Runs one accepted stream. If Modal takes the machine back, it runs this again until the same deadline."""
    from spawn_lattice_stream.broadcast import Broadcast
    from spawn_lattice_stream.chrome import Chrome
    from spawn_lattice_stream.encoder import destination
    from spawn_lattice_stream.game import Lattice, side_for
    from spawn_lattice_stream.graphics import ready

    streams = Streams(records)
    stream = streams.get(stream_id)
    if stream is None or streams.ended(stream_id):
        return
    try:
        target = destination(os.environ["SPAWN_LATTICE_STREAM_INGEST_URL"], os.environ["SPAWN_LATTICE_STREAM_INGEST_KEY"])
        token = os.environ["SPAWN_LATTICE_STREAM_SPAWN_TOKEN"]
    except (KeyError, ValueError) as error:
        print(f"the secret is not complete: {error}")
        streams.end(stream_id, "NOT_SET_UP")
        return
    size, side = SIZES[stream["size"]], side_for(stream["scenes"])
    graphics = os.environ.get("SPAWN_LATTICE_STREAM_GRAPHICS") or "webgpu"
    print(f"graphics driver: {ready()}")
    job = Broadcast(
        open_chrome=lambda: Chrome(CHROME, graphics, size[0], size[1], FPS, side),
        open_game=lambda chrome: Lattice(chrome, token),
        target=target, size=size, fps=FPS, scenes=stream["scenes"], scene_seconds=stream["scene_seconds"],
        side=side,
        seconds_left=lambda: stream["deadline"] - time.time(),
        # A stop ends the machine. If that call is lost, the machine still finds the end here.
        stopped=lambda: streams.ended(stream_id),
        beat=lambda word: streams.beat(stream_id, word),
    )
    try:
        reason = asyncio.run(job.run())
    except Exception as error:
        print(f"{stream_id} failed: {type(error).__name__}: {str(error)[:500]}")
        reason = "MACHINE_FAILED"
    streams.end(stream_id, reason)


@app.function(**machine, secrets=[stream_secret], timeout=900, max_containers=1, single_use_containers=True)
def look(sign_in: bool) -> dict:
    from spawn_lattice_stream.probe import check

    token = os.environ.get("SPAWN_LATTICE_STREAM_SPAWN_TOKEN", "") if sign_in else ""
    return asyncio.run(check(CHROME, token))


@app.local_entrypoint()
def probe(lattice: bool = True, out: str = "probe"):
    """What the machine can draw, record and encode. Everything stays in the `out` folder on your computer."""
    from spawn_lattice_stream.call import keep_key
    from spawn_lattice_stream.probe import best, save

    # Hosts differ. One without the driver gives up within a minute, and the next one is a new host.
    for _ in range(3):
        result = look.remote(lattice)
        if result["driver"]["vulkan"] or result["driver"]["egl"]:
            break
        print("no graphics driver on this machine, trying another")
    save(result, out)
    if lattice and (graphics := best(result)):
        keep_key("SPAWN_LATTICE_STREAM_GRAPHICS", graphics)
        print(f"✓ Lattice draws. Kept the setting: {graphics}")
    elif lattice:
        print("✗ Lattice did not draw. The report above says what this machine had.")


def build_web(api: Api):
    from pathlib import Path

    from fastapi import FastAPI, Request, Response
    from fastapi.concurrency import run_in_threadpool

    web = FastAPI(title="SPAWN Lattice stream", docs_url=None, redoc_url=None, openapi_url=None)
    remote = Path(__file__).with_name("remote.html").read_text("utf-8")
    page_headers = {
        "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; "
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
        return Response(encode(content), code, {"cache-control": "no-store"}, "application/json")

    return web


# One container that takes one request at a time, so two starts can never both find the stage empty.
@app.function(image=web_image, secrets=[modal.Secret.from_name(CONTROL_SECRET_NAME)], timeout=60, max_containers=1)
@modal.asgi_app()
def control():
    return build_web(Api(
        streams=Streams(records),
        config=settings(os.environ),
        spawn=lambda stream_id, _seconds: broadcast.spawn(stream_id).object_id,
        stop=lambda call_id: modal.FunctionCall.from_id(call_id).cancel(terminate_containers=True),
    ))

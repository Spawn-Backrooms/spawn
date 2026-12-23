"""The signed control API as one plain function, so it can be tested without a web server."""

from __future__ import annotations

import json
import re
import time

from spawn_lattice_stream.policy import PolicyError, longest, parse_start, verify_request
from spawn_lattice_stream.streams import Streams

KEPT = re.compile(r"^/v1/moments/([a-z0-9-]{1,80}\.mp4|checks/[a-z0-9-]{1,60}\.(?:jpg|txt))$")
LEAST_USD = 0.25


class Api:
    def __init__(self, *, streams: Streams, config: dict, spawn, sweep, moments=lambda: [], read=lambda _name: None, code=lambda: b"", clock=time.time):
        """spawn(stream id) starts the relay. sweep() deletes rented machines at once. moments() lists the kept clips.
        code() is this package, for the rented machine."""
        self.streams, self.config, self.clock = streams, config, clock
        self.spawn, self.sweep, self.moments, self.read, self.code = spawn, sweep, moments, read, code

    def handle(self, method: str, path: str, headers, body: bytes) -> tuple[int, dict | bytes]:
        if method == "GET" and path in ("/v1/machine", "/v1/code"):
            found = self.streams.for_machine((headers.get("authorization") or "").removeprefix("Bearer "))
            if not found:
                return 401, {"error": "UNAUTHORIZED"}
            if failed := headers.get("x-failed"):
                self.streams.fail(failed)
            return 200, {**found, "club_share": self.config["club_share"]} if path == "/v1/machine" else self.code()
        if not verify_request(
            self.config["secret"], headers.get("x-spawn-timestamp"), headers.get("x-spawn-signature"),
            method, path, body, self.clock(),
        ):
            return 401, {"error": "UNAUTHORIZED"}
        match method, path:
            case "GET", "/v1/status":
                return 200, self.status()
            case "POST", "/v1/start":
                return self.start(body)
            case "POST", "/v1/stop":
                return 200, self.end()
        if method == "GET" and (name := KEPT.match(path)) and (clip := self.read(name[1])):
            return 200, clip
        return 404, {"error": "NOT_FOUND"}

    def status(self) -> dict:
        """Reads only. It never starts a machine."""
        latest = self.streams.store.get("current")
        return {
            "enabled": self.config["enabled"],
            "x_hours": longest(self.config["x_keys"]) / 3600,
            "vast_usd_spent": round(self.streams.spent(), 2),
            "vast_usd_budget": self.config["budget_usd"],
            "stream": self.streams.view(latest) if latest else None,
            "check": self.streams.check(),
            "moments": self.moments(),
        }

    def start(self, body: bytes) -> tuple[int, dict]:
        try:
            options = parse_start(body)
        except PolicyError as error:
            return 422, {"error": error.code}
        if not self.config["enabled"]:
            return 403, {"error": "SERVICE_OFF"}
        if options["send"] and options["hours"] * 3600 > longest(self.config["x_keys"]):
            return 409, {"error": "X_KEYS_MISSING"}
        if options["send"] and not self.streams.check():
            return 409, {"error": "CHECK_FIRST"}
        # One at a time. A repeated start answers with the running stream and never adds a machine.
        running = self.streams.current()
        if running:
            return 200, {**self.streams.view(running), "already": True}
        if self.config["budget_usd"] - self.streams.spent() < LEAST_USD:
            return 409, {"error": "BUDGET_USED"}
        stream_id = self.streams.accept(options)
        try:
            self.spawn(stream_id)
        except Exception as error:
            print(f"starting {stream_id} failed: {type(error).__name__}")
            # Modal may still have taken the call. The relay finds this end and leaves.
            self.streams.end(stream_id, "NOT_STARTED")
            return 502, self.streams.view(stream_id)
        return 202, self.streams.view(stream_id)

    def end(self) -> dict:
        """Ends the newest stream and deletes its machine. A repeated stop tries again."""
        stream_id = self.streams.store.get("current")
        if not stream_id:
            return {"stream": None}
        self.streams.end(stream_id, "STOPPED")
        try:
            self.sweep()
            swept = True
        except Exception as error:
            print(f"deleting the machine failed: {type(error).__name__}")
            swept = False  # the relay, the ten-minute sweep and the machine itself each do it too
        return {"stream": self.streams.view(stream_id), "machine_told": swept}


async def read_body(request, limit: int) -> bytes | None:
    """The body, or None once it passes the limit. It is read before the signature can be checked."""
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > limit:
            return None
    return bytes(data)


def encode(content: dict) -> bytes:
    return json.dumps(content, separators=(",", ":")).encode()

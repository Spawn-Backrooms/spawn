"""The signed control API as one plain function, so it can be tested without a web server."""

from __future__ import annotations

import json
import time

from spawn_lattice_stream.policy import PolicyError, modal_usd, parse_start, verify_request
from spawn_lattice_stream.streams import Streams


class Api:
    def __init__(self, *, streams: Streams, config: dict, spawn, stop, clock=time.time):
        """spawn(stream id, seconds) -> call id. stop(call id) ends the machine."""
        self.streams, self.config, self.clock = streams, config, clock
        self.spawn, self.stop = spawn, stop

    def handle(self, method: str, path: str, headers, body: bytes) -> tuple[int, dict]:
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
        return 404, {"error": "NOT_FOUND"}

    def status(self) -> dict:
        """Reads only. It never starts a machine."""
        used = self.streams.used_seconds()
        latest = self.streams.store.get("current")
        return {
            "enabled": self.config["enabled"],
            "hours_today": round(used / 3600, 2),
            "hours_per_day": self.config["hours_per_day"],
            "modal_usd_today": modal_usd(used),
            "stream": self.streams.view(latest) if latest else None,
        }

    def start(self, body: bytes) -> tuple[int, dict]:
        try:
            options = parse_start(body)
        except PolicyError as error:
            return 422, {"error": error.code}
        if not self.config["enabled"]:
            return 403, {"error": "SERVICE_OFF"}
        # One at a time. A repeated start answers with the running stream and never adds a machine.
        running = self.streams.current()
        if running:
            return 200, {**self.streams.view(running), "already": True}
        left = self.config["hours_per_day"] * 3600 - self.streams.used_seconds()
        seconds = min(options["hours"] * 3600, left)
        if seconds < 180:
            return 409, {"error": "DAILY_LIMIT"}
        stream_id = self.streams.accept(options, seconds)
        if stream_id is None:
            return 409, {"error": "DAILY_LIMIT"}
        try:
            call_id = self.spawn(stream_id, seconds)
        except Exception as error:
            print(f"starting {stream_id} failed: {type(error).__name__}")
            # Modal may still have taken the call. The machine finds this end and leaves.
            self.streams.end(stream_id, "NOT_STARTED")
            return 502, self.streams.view(stream_id)
        self.streams.record_call(stream_id, call_id)
        return 202, {**self.streams.view(stream_id), "modal_usd_at_most": modal_usd(seconds)}

    def end(self) -> dict:
        """Ends the newest stream. A repeated stop tries again, because the first may not have reached Modal."""
        stream_id = self.streams.store.get("current")
        if not stream_id:
            return {"stream": None}
        self.streams.end(stream_id, "STOPPED")
        call_id = self.streams.call(stream_id)
        machine_ended = False
        if call_id:
            try:
                self.stop(call_id)
                machine_ended = True
            except Exception as error:
                print(f"ending {stream_id} failed: {type(error).__name__}")
        return {"stream": self.streams.view(stream_id), "machine_told": machine_ended}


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

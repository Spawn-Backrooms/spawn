import json
import time

from spawn_lattice_stream.api import Api
from spawn_lattice_stream.policy import sign_request
from spawn_lattice_stream.streams import Streams

SECRET = "s" * 64


class Store(dict):
    """The part of modal.Dict this package uses."""

    def put(self, key, value, *, skip_if_exists=False):
        if skip_if_exists and key in self:
            return False
        self[key] = value
        return True


class Clock:
    def __init__(self, at=1_800_000_000.0):
        self.at = at

    def __call__(self):
        return self.at


def service(clock, enabled=True, hours_per_day=4.0, spawn=None, stop=None):
    calls = {"spawned": [], "stopped": []}

    def spawned(stream_id, seconds):
        calls["spawned"].append((stream_id, seconds))
        return f"fc-{len(calls['spawned'])}"

    api = Api(
        streams=Streams(Store(), clock), clock=clock,
        config={"secret": SECRET, "enabled": enabled, "hours_per_day": hours_per_day},
        spawn=spawn or spawned, stop=stop or calls["stopped"].append,
    )
    return api, calls


def ask(api, method, path, content=None, secret=SECRET, at=None):
    body = b"" if content is None else json.dumps(content).encode()
    stamp = str(int(at if at is not None else api.clock()))
    headers = {"x-spawn-timestamp": stamp, "x-spawn-signature": sign_request(secret, stamp, method, path, body)}
    return api.handle(method, path, headers, body)


def wait_for(check, seconds=10):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        if check():
            return True
        time.sleep(0.05)
    return False

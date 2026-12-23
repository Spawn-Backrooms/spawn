import json
import time

from spawn_lattice_stream.api import Api
from spawn_lattice_stream.policy import sign_request
from spawn_lattice_stream.streams import Streams
from spawn_lattice_stream.vast import LABEL, VastError

SECRET = "s" * 64


class Store(dict):
    """The part of modal.Dict this package uses. Values are copied, as Modal does, so nothing is saved by accident."""

    def put(self, key, value, *, skip_if_exists=False):
        if skip_if_exists and key in self:
            return False
        self[key] = value
        return True

    def get(self, key, default=None):
        return json.loads(json.dumps(super().get(key, default)))

    def __setitem__(self, key, value):
        super().__setitem__(key, json.loads(json.dumps(value)))


class Clock:
    def __init__(self, at=1_800_000_000.0):
        self.at = at

    def __call__(self):
        return self.at


class FakeVast:
    """A market with a few machines. `down` makes every call fail."""

    def __init__(self, count=8, usd=0.07):
        self.market = [{"id": 100 + n, "machine_id": 200 + n, "gpu_name": "RTX 3060", "geolocation": "Quebec, CA", "dph_total": usd + n / 1000,
                        "inet_up_cost": 0.013, "inet_down_cost": 0.013, "reliability": 0.995} for n in range(count)]
        self.alive, self.rents, self.down, self.lose_answer = {}, [], False, False

    def _up(self):
        if self.down:
            raise VastError("VAST_FAILED")

    def offers(self, _seconds):
        self._up()
        return self.market

    def rent(self, offer, label, env, start):
        self._up()
        machine = 1000 + len(self.rents)
        self.rents.append({"offer": offer, "label": label, "env": env, "start": start, "id": machine})
        self.alive[machine] = label
        if self.lose_answer:
            self.lose_answer = False
            raise VastError("VAST_FAILED")
        return machine

    def machines(self):
        self._up()
        return [{"id": machine, "label": label} for machine, label in self.alive.items() if label.startswith(LABEL)]

    def destroy(self, machine):
        self._up()
        self.alive.pop(machine, None)


def service(clock, enabled=True, budget=9.5, x_keys=2, spawn=None, sweep=None, checked=True, **more):
    calls = {"spawned": [], "swept": 0}

    def swept():
        calls["swept"] += 1

    api = Api(
        streams=Streams(Store(), clock), clock=clock,
        config={"secret": SECRET, "enabled": enabled, "budget_usd": budget, "x_keys": x_keys, "club_share": 0.5},
        spawn=spawn or calls["spawned"].append, sweep=sweep or swept, **more,
    )
    if checked:
        api.streams.passed({"way": "screen", "card": "RTX 3060", "place": "Quebec, CA"})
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

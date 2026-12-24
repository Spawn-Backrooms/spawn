"""Stream records on a modal.Dict, whose only atomic step is put(skip_if_exists=True).

    current         the newest stream's id
    stream:<id>     written once, when a start is accepted: its options and deadline
    end:<id>        written once, by whoever ends it first: a stop, the relay, or the clock
    beat:<id>       the relay's latest word: what is on air, the machine, the money
    feed:<id>:<n>   where the machine sends its picture during part n
    rented:<id>     the machine rented for it now, and those that failed
    failed:<id>     why a machine is no use, when it knew before it reached the relay
    part:<id>:<n>   written once, when part n is started
    aired:<id>      written once, when the first real picture went out
    check           the last private check that showed the real game
    spent           what every machine so far has cost, by its own meter

An end is never overwritten, so a late relay cannot undo a stop.
"""

from __future__ import annotations

import hashlib
import re
import secrets
import time

from spawn_lattice_stream.policy import CHECK_COUNTS_SECONDS, PARTS

# The relay reports every few seconds. Modal may need minutes to start one again.
SILENT_SECONDS = 900


def mark(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


class Streams:
    def __init__(self, store, clock=time.time):
        self.store, self.clock = store, clock

    def _once(self, key: str, value) -> bool:
        return self.store.put(key, value, skip_if_exists=True)

    def first(self, what: str) -> bool:
        """True for whoever asks first, and never again."""
        return self._once(what, self.clock())

    def current(self) -> str | None:
        """The stream that is running or starting now, if any."""
        stream_id = self.store.get("current")
        return stream_id if stream_id and self.view(stream_id)["state"] in ("starting", "running") else None

    def accept(self, options: dict) -> str:
        now, stream_id = self.clock(), f"stream_{secrets.token_hex(8)}"
        self._once(f"stream:{stream_id}", {**options, "accepted_at": now, "deadline": now + options["hours"] * 3600, "spent_before": self.spent()})
        self.store["current"] = stream_id
        return stream_id

    def get(self, stream_id: str) -> dict | None:
        return self.store.get(f"stream:{stream_id}")

    def beat(self, stream_id: str, word: dict) -> None:
        self.store[f"beat:{stream_id}"] = {**word, "at": self.clock()}

    def end(self, stream_id: str, reason: str) -> bool:
        return self._once(f"end:{stream_id}", {"at": self.clock(), "reason": reason})

    def ended(self, stream_id: str) -> bool:
        return self.store.get(f"end:{stream_id}") is not None

    def view(self, stream_id: str) -> dict:
        stream = self.store.get(f"stream:{stream_id}")
        if stream is None:
            return {"stream_id": stream_id, "state": "not_found"}
        beat = self.store.get(f"beat:{stream_id}")
        end = self.store.get(f"end:{stream_id}")
        if end is None:
            now = self.clock()
            if now > stream["deadline"] + 120:
                self.end(stream_id, "TIME_UP")
            elif now - (beat or {}).get("at", stream["accepted_at"]) > SILENT_SECONDS:
                self.end(stream_id, "RELAY_LOST")
            end = self.store.get(f"end:{stream_id}")
        return {
            "stream_id": stream_id,
            "state": "ended" if end else "running" if beat else "starting",
            "reason": end["reason"] if end else None,
            "ends_at": int(stream["deadline"]),
            "options": {"hours": stream["hours"], "send": stream["send"]},
            "on_air": beat,
            "machines": self.rented(stream_id).get("history", []),
        }

    def air(self, stream_id: str) -> None:
        self.first(f"aired:{stream_id}")

    def aired(self, stream_id: str) -> bool:
        return self.store.get(f"aired:{stream_id}") is not None

    def passed(self, word: dict) -> None:
        """A private check showed the real, moving game."""
        self.store["check"] = {**word, "at": self.clock()}

    def check(self) -> dict | None:
        """The last check that passed, while it still counts."""
        last = self.store.get("check")
        return last if last and self.clock() - last["at"] < CHECK_COUNTS_SECONDS else None

    # ---- the rented machine

    def rented(self, stream_id: str) -> dict:
        return self.store.get(f"rented:{stream_id}") or {"now": None, "bad": [], "failed": 0}

    def remember(self, stream_id: str, rented: dict) -> None:
        self.store[f"rented:{stream_id}"] = rented

    def fail(self, code: str) -> None:
        """What a machine says about itself before it can reach the relay."""
        stream_id = self.store["current"]
        if re.fullmatch(r"[A-Z_]{3,30}", code):
            self.store[f"failed:{stream_id}"] = {"key": self.rented(stream_id)["now"]["key"], "code": code}

    def failed(self, stream_id: str, machine: dict) -> str | None:
        word = self.store.get(f"failed:{stream_id}")
        return word["code"] if word and word["key"] == machine["key"] else None

    def spent(self) -> float:
        return self.store.get("spent") or 0.0

    def spend(self, usd: float) -> None:
        self.store["spent"] = self.spent() + usd

    def open_feed(self, stream_id: str, part: int, address: str) -> None:
        self.store[f"feed:{stream_id}:{part}"] = address

    def close_feed(self, stream_id: str, part: int, address: str) -> None:
        if self.store.get(f"feed:{stream_id}:{part}") == address:
            self.store[f"feed:{stream_id}:{part}"] = None

    def for_machine(self, key: str) -> dict | None:
        """What the machine holding this key should do now. Only the machine rented now has a key that works."""
        stream_id = self.store.get("current")
        now = self.rented(stream_id)["now"] if stream_id else None
        if not now or now["key"] != mark(key):
            return None
        feeds = [self.store.get(f"feed:{stream_id}:{part}") for part in range(PARTS)]
        stream = self.get(stream_id)
        return {"stop": self.ended(stream_id), "ends_at": stream["deadline"], "feeds": [feed for feed in feeds if feed],
                "check": not stream["send"], "way": (self.store.get("check") or {}).get("way"),
                "machine": len(self.rented(stream_id).get("history", [])) + 1}

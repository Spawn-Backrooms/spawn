"""Stream records on a modal.Dict, whose only atomic step is put(skip_if_exists=True).

    stream:<id>     written once, when a start is accepted: its options, deadline and day
    current         the newest stream's id
    day:<day>:<n>   the ids started that UTC day, in order
    call:<id>       the Modal call, so a stop can end the machine
    beat:<id>       the machine's latest word about itself
    end:<id>        written once, by whoever ends it first: a stop, the machine, or the clock

An end is never overwritten, so a late machine cannot undo a stop.
"""

from __future__ import annotations

import secrets
import time

# A machine reports every few seconds. Modal may take minutes to find a chip, or to replace a machine it took back.
SILENT_SECONDS = 900
MAX_STARTS_PER_DAY = 200


class Streams:
    def __init__(self, store, clock=time.time):
        self.store, self.clock = store, clock

    def _once(self, key: str, value) -> bool:
        return self.store.put(key, value, skip_if_exists=True)

    def _day(self) -> str:
        return time.strftime("%Y-%m-%d", time.gmtime(self.clock()))

    def _today(self) -> list[str]:
        day, found = self._day(), []
        for n in range(MAX_STARTS_PER_DAY):
            stream_id = self.store.get(f"day:{day}:{n}")
            if stream_id is None:
                break
            found.append(stream_id)
        return found

    def used_seconds(self) -> float:
        """Machine time of the streams started today (UTC), counted from acceptance so it is never too low."""
        return sum(self._seconds(stream_id) for stream_id in self._today())

    def _seconds(self, stream_id: str) -> float:
        stream = self.store.get(f"stream:{stream_id}")
        if stream is None:
            return 0.0
        end = self.store.get(f"end:{stream_id}")
        return max(0.0, (end["at"] if end else self.clock()) - stream["accepted_at"])

    def current(self) -> str | None:
        """The stream that is running or starting now, if any."""
        stream_id = self.store.get("current")
        return stream_id if stream_id and self.view(stream_id)["state"] in ("starting", "running") else None

    def accept(self, options: dict, seconds: float) -> str | None:
        now, day = self.clock(), self._day()
        stream_id = f"stream_{secrets.token_hex(8)}"
        self._once(f"stream:{stream_id}", {**options, "accepted_at": now, "deadline": now + seconds})
        if not any(self._once(f"day:{day}:{n}", stream_id) for n in range(MAX_STARTS_PER_DAY)):
            self.end(stream_id, "TOO_MANY_STARTS")
            return None
        self.store["current"] = stream_id
        return stream_id

    def get(self, stream_id: str) -> dict | None:
        return self.store.get(f"stream:{stream_id}")

    def record_call(self, stream_id: str, call_id: str) -> None:
        self.store[f"call:{stream_id}"] = call_id

    def call(self, stream_id: str) -> str | None:
        return self.store.get(f"call:{stream_id}")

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
                self.end(stream_id, "MACHINE_LOST")
            end = self.store.get(f"end:{stream_id}")
        return {
            "stream_id": stream_id,
            "state": "ended" if end else "running" if beat else "starting",
            "reason": end["reason"] if end else None,
            "seconds": round(self._seconds(stream_id)),
            "ends_at": int(stream["deadline"]),
            "options": {key: stream[key] for key in ("hours", "size", "scenes", "scene_seconds")},
            "machine": beat,
        }

"""Decides about the rented machine: when to hire one, when to give up on it, and when the money is used up.

`look` is called every few seconds and does at most one hire. Everything it knows is in the store, so a relay that is
started again carries on. Only one relay directs at a time.
"""

from __future__ import annotations

import secrets
import time

from spawn_lattice_stream.policy import CHECK_USD, SENT_KBPS
from spawn_lattice_stream.streams import Streams, mark
from spawn_lattice_stream.vast import LABEL, SETUP_GB, VastError, pick

# From hire to the first word: the host fetches Ubuntu, then the machine fetches Chrome.
FIRST_WORD_SECONDS = 540
# From the first word to a picture: the way to draw that the check found, then the game's own loading.
FIRST_PICTURE_SECONDS = 600
# A check tries every way to draw first, and may have to load the game in several of them.
CHECK_PICTURE_SECONDS = 1500
SILENT_SECONDS = 45  # the machine says every ten seconds that it is alive, whatever it is doing
NO_PICTURE_SECONDS = 240
# So many machines in a row without a picture means that the trouble is not the machine.
MAX_FAILURES = 6
RETRY_SECONDS = 30
AUDIT_SECONDS = 60
# Another machine cannot fix these, unless the stream has shown the game before.
FINAL = {"TOKEN_REFUSED", "NOT_SIGNED_IN", "LOGIN_LINK_LIMIT", "SIGN_IN_PAGE", "NO_GAME", "SETUP_BROKEN"}
# The machine's own fault. Even a check, which otherwise tells all it can from one machine, goes on to another.
HOSTS_FAULT = {"NO_DRIVER", "SETUP_FAILED", "NEVER_ANSWERED", "WENT_SILENT", "MACHINE_FAILED", "TOO_SLOW", "NO_WAY_TO_DRAW", "CHROME_ENDED"}
# The driver's part in that. The next machine gets another version of it.
DRIVERS_FAULT = {"NO_DRIVER", "WENT_SILENT", "NO_WAY_TO_DRAW", "CHROME_ENDED"}
CHECK_MACHINES = 3


class Director:
    def __init__(self, streams: Streams, stream_id: str, vast, budget: float, start_script, hub: str, clock=time.time):
        """start_script(environment) is what the machine runs first. `hub` is the address it asks what to do."""
        self.streams, self.stream_id, self.vast, self.budget = streams, stream_id, vast, budget
        self.start_script, self.hub, self.clock = start_script, hub, clock
        stream = streams.get(stream_id)
        self.until, self.check = stream["deadline"], not stream["send"]
        if self.check:
            self.budget = min(budget, stream["spent_before"] + CHECK_USD)
        self.began = clock()
        self.heard = {"at": None, "state": None, "live_at": None, "failed": None}
        self.wait_until = self.audited = 0.0
        self.note, self.done, self.way, self.card = "", False, None, None

    def hear(self, word: dict) -> None:
        """The machine's own word, passed on by the relay."""
        now = self.clock()
        if word.get("alive"):
            self.heard["at"] = now
            return
        state, failed = word.get("state"), word.get("failed")
        if state == "done":
            self.done = True
        self.way, self.card = word.get("way") or self.way, word.get("card") or self.card
        self.heard = {"at": now, "state": state, "failed": failed or self.heard["failed"], "live_at": now if state == "live" else self.heard["live_at"]}

    def look(self) -> str | None:
        """One round. Returns why the stream must end, or None."""
        now, rented = self.clock(), self.streams.rented(self.stream_id)
        if self.streams.ended(self.stream_id) or now >= self.until:
            self.clear()
            return "TIME_UP"
        if rented["now"]:
            self._meter(rented, now)
            if self.done:
                place = rented["now"]["place"]
                self.clear("CHECK_PASSED")
                self.streams.passed({"way": self.way, "card": self.card, "place": place})
                return "CHECK_PASSED"
            if self.budget - self.streams.spent() <= (0.02 if self.check else 0.05):
                self.clear("MONEY_USED")
                return "CHECK_MONEY_USED" if self.check else "BUDGET_USED"
            why = self._wrong(rented["now"], now)
            if why and (why in FINAL and not self.streams.aired(self.stream_id) or self.check and why not in HOSTS_FAULT):
                self.clear(why)
                return why
            if why:
                self._drop(rented, why)
        elif rented["failed"] >= (CHECK_MACHINES if self.check else MAX_FAILURES):
            return "NO_MACHINE_WORKED"
        elif now >= self.wait_until:
            return self._hire(rented, now)
        if now - self.audited > AUDIT_SECONDS:
            self._audit(now)
        return None

    def _wrong(self, machine: dict, now: float) -> str | None:
        heard, hired = self.heard, max(machine["at"], self.began)
        if failed := heard["failed"] or self.streams.failed(self.stream_id, machine):
            return failed
        if heard["at"] is None:
            return "NEVER_ANSWERED" if now - hired > FIRST_WORD_SECONDS else None
        if now - heard["at"] > SILENT_SECONDS:
            return "WENT_SILENT"
        if heard["live_at"] is None:
            return "NO_PICTURE" if now - hired > FIRST_WORD_SECONDS + (CHECK_PICTURE_SECONDS if self.check else FIRST_PICTURE_SECONDS) else None
        return "LOST_PICTURE" if now - heard["live_at"] > NO_PICTURE_SECONDS else None

    def _hire(self, rented: dict, now: float) -> str | None:
        left, money = self.until - now, self.budget - self.streams.spent()
        if left < 300:
            return None
        self.wait_until = now + RETRY_SECONDS
        try:
            offer = pick(self.vast.offers(left), left, SENT_KBPS, money, set(rented["bad"]), set(rented.get("drivers", [])))
            if not offer:
                self.note = "no machine fits the money and the time left"
                return None if now - self.began < 1200 or self.heard["live_at"] else "NO_MACHINE_FITS"
            key = secrets.token_hex(24)
            env = {"SPAWN_LATTICE_HUB": self.hub, "SPAWN_LATTICE_KEY": key, "SPAWN_LATTICE_UNTIL": str(int(self.until))}
            # Written down before the hire, so a hire whose answer got lost is still found and deleted by the audit.
            rented["now"] = {"id": None, "machine_id": offer.get("machine_id"), "card": offer.get("gpu_name"), "place": offer.get("geolocation"),
                             "driver": str(offer.get("driver_version") or ""),
                             "usd_per_hour": offer["dph_total"], "up_usd_per_gb": offer.get("inet_up_cost") or 0,
                             "down_usd_per_gb": offer.get("inet_down_cost") or 0, "key": mark(key), "at": now, "metered": now}
            self.streams.remember(self.stream_id, rented)
            rented["now"]["id"] = self.vast.rent(offer["id"], f"{LABEL}-{self.stream_id}", env, self.start_script)
            self.streams.remember(self.stream_id, rented)
            self.streams.spend(rented["now"]["down_usd_per_gb"] * SETUP_GB)
        except VastError as error:
            self.note = error.code
            print(f"hiring failed: {error.code}", flush=True)
            if rented["now"]:
                rented["bad"].append(rented["now"]["machine_id"])
                rented["now"] = None
                self.streams.remember(self.stream_id, rented)
                self.audited = 0.0
            return "VAST_KEY_REFUSED" if error.code == "VAST_KEY_REFUSED" else None
        self.heard = {"at": None, "state": None, "live_at": None, "failed": None}
        self.note = ""
        print(f"hired {rented['now']['card']} in {rented['now']['place']} at ${rented['now']['usd_per_hour']:.3f} an hour", flush=True)
        return None

    def _meter(self, rented: dict, now: float) -> None:
        """Counts what the machine costs as it runs, as if it sent its picture the whole time."""
        machine = rented["now"]
        seconds = now - machine["metered"]
        if seconds < 60:
            return
        self.streams.spend(seconds / 3600 * machine["usd_per_hour"] + seconds * SENT_KBPS / 8e6 * machine["up_usd_per_gb"])
        machine["metered"] = now
        self.streams.remember(self.stream_id, rented)

    def _drop(self, rented: dict, why: str) -> None:
        machine = rented["now"]
        print(f"giving up on the machine in {machine['place']}: {why}", flush=True)
        try:
            if machine["id"]:
                self.vast.destroy(machine["id"])
        except VastError:
            self.audited = 0.0  # the audit tries again
        self._told(rented, why)
        rented["bad"].append(machine["machine_id"])
        if why in DRIVERS_FAULT and not self.heard["live_at"] and machine.get("driver"):
            rented["drivers"] = [*rented.get("drivers", []), machine["driver"]]
        # A machine that did show the game says nothing about the next one.
        rented["failed"] = 0 if self.heard["live_at"] else rented["failed"] + 1
        rented["now"], self.note, self.wait_until = None, why, 0.0
        self.streams.remember(self.stream_id, rented)

    def _audit(self, now: float) -> None:
        """Deletes every machine of ours that this stream is not using."""
        self.audited = now
        keep = (self.streams.rented(self.stream_id)["now"] or {}).get("id")
        try:
            for machine in self.vast.machines():
                if machine.get("id") != keep:
                    self.vast.destroy(machine["id"])
        except VastError as error:
            print(f"looking for stray machines failed: {error.code}", flush=True)

    def _told(self, rented: dict, why: str) -> None:
        """What became of a machine, for the report. The last twelve are enough."""
        machine = rented["now"]
        rented["history"] = [*rented.get("history", []), {
            **{name: machine.get(name) for name in ("card", "place", "driver", "usd_per_hour")}, "minutes": round((self.clock() - machine["at"]) / 60, 1),
            "last_state": self.heard["state"], "end": why}][-12:]

    def clear(self, why: str = "STOPPED") -> None:
        """Deletes the machine at the end. The sweep and the machine itself do the same, so one failure costs little."""
        rented = self.streams.rented(self.stream_id)
        if rented["now"]:
            self._meter(rented, self.clock())
            self._told(rented, why)
        sweep(self.vast)
        rented["now"] = None
        self.streams.remember(self.stream_id, rented)

    def view(self) -> dict:
        now = self.streams.rented(self.stream_id)["now"]
        return {"machine": now and {name: now[name] for name in ("card", "place", "usd_per_hour", "at")}, "note": self.note}


def sweep(vast, tries: int = 5, wait=time.sleep) -> bool:
    """Deletes every machine this package ever rented."""
    for turn in range(tries):
        try:
            machines = vast.machines()
            for machine in machines:
                vast.destroy(machine["id"])
            if not machines:
                return True
        except VastError as error:
            print(f"deleting machines failed: {error.code}", flush=True)
        wait(2 * turn + 1)
    return False

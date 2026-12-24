"""Renting one machine at a time on Vast.ai, a market where private owners rent out their GPUs."""

from __future__ import annotations

import json
import urllib.error
import urllib.request

API = "https://console.vast.ai/api"
LABEL = "spawn-lattice"
IMAGE = "ubuntu:24.04"
DISK_GB = 16
# Consumer cards with a display engine. Lattice needs little, so the cheapest that is free will do.
CARDS = [
    "RTX 3060", "RTX 3060 Ti", "RTX 3070", "RTX 3070 Ti", "RTX 3080", "RTX 3080 Ti", "RTX 3090", "RTX 4060", "RTX 4060 Ti",
    "RTX 4070", "RTX 4070S", "RTX 4070 Ti", "RTX 5060", "RTX 5060 Ti", "RTX 5070", "RTX A4000",
]
MAX_USD_PER_HOUR = 0.16
# Chrome records and FFmpeg encodes on the processor.
MIN_CORES, MIN_MEMORY_MB, MIN_UP_MBPS, MIN_DOWN_MBPS = 8, 12_000, 50, 100
MIN_RELIABILITY = 0.99
# On 23 and 24 December 2026 Chrome drew WebGPU on 580.173.02, 595.99.02, 610.57.04, 620.70.06 and 620.70.10. Other people's
# reports of WebGPU in Chrome on rented NVIDIA cards start at 570. Older ones are not known to be bad, only not known.
KNOWN_DRIVER, LEAST_DRIVER = 580, 570
# Chrome's download and spawn.co have to be reachable.
NOT_FROM = ["CN", "RU", "IR"]
SETUP_GB = 4  # Chrome, Ubuntu's packages and the game's own files


class VastError(RuntimeError):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class Vast:
    def __init__(self, key: str, opener=urllib.request.urlopen):
        self.key, self.opener = key, opener

    def _ask(self, method: str, path: str, body: dict | None = None) -> dict:
        request = urllib.request.Request(
            f"{API}{path}", data=None if body is None else json.dumps(body).encode(), method=method,
            headers={"authorization": f"Bearer {self.key}", "content-type": "application/json", "user-agent": "spawn-lattice-stream"},
        )
        try:
            with self.opener(request, timeout=30) as response:
                return json.loads(response.read() or b"{}")
        except urllib.error.HTTPError as error:
            raise VastError({401: "VAST_KEY_REFUSED", 403: "VAST_KEY_REFUSED", 404: "GONE", 410: "GONE", 429: "BUSY"}.get(error.code, "VAST_FAILED")) from None
        except (OSError, ValueError):
            raise VastError("VAST_FAILED") from None

    def offers(self, seconds: float) -> list[dict]:
        found = self._ask("POST", "/v0/bundles/", {
            "gpu_name": {"in": CARDS}, "num_gpus": {"eq": 1}, "type": "ondemand", "verified": {"eq": True}, "rentable": {"eq": True},
            "reliability": {"gte": MIN_RELIABILITY}, "cpu_cores_effective": {"gte": MIN_CORES}, "cpu_ram": {"gte": MIN_MEMORY_MB},
            "inet_up": {"gte": MIN_UP_MBPS}, "inet_down": {"gte": MIN_DOWN_MBPS}, "disk_space": {"gte": DISK_GB},
            "dph_total": {"lte": MAX_USD_PER_HOUR}, "duration": {"gte": seconds + 3600}, "geolocation": {"notin": NOT_FROM},
            "allocated_storage": DISK_GB, "order": [["dph_total", "asc"]], "limit": 200,
        })
        return [offer for offer in found.get("offers") or [] if isinstance(offer.get("id"), int)]

    def rent(self, offer: int, label: str, env: dict, start: str) -> int:
        answer = self._ask("PUT", f"/v0/asks/{offer}/", {
            "image": IMAGE, "disk": DISK_GB, "label": label, "runtype": "ssh_direct", "target_state": "running", "cancel_unavail": True,
            # NVIDIA's tools mount the graphics half of the driver only for a container that asks for it.
            "env": {"NVIDIA_DRIVER_CAPABILITIES": "all", **env}, "onstart": start,
        })
        if not answer.get("success") or not isinstance(answer.get("new_contract"), int):
            raise VastError("NOT_RENTED")
        return answer["new_contract"]

    def machines(self) -> list[dict]:
        """Every machine this package rented that still exists. Any other machine on the account is left alone."""
        found, after = [], None
        for _ in range(20):
            page = self._ask("GET", "/v1/instances/" + (f"?after_token={after}" if after else ""))
            found += page.get("instances") or []
            after = page.get("next_token")
            if not after:
                break
        return [one for one in found if str(one.get("label") or "").startswith(LABEL)]

    def destroy(self, machine: int) -> None:
        """Deletes it, disk and all, so nothing is billed any more. A machine that is already gone is fine."""
        try:
            self._ask("DELETE", f"/v0/instances/{machine}/", {})
        except VastError as error:
            if error.code != "GONE":
                raise


def cost(offer: dict, seconds: float, kbps: int) -> float:
    """What the machine costs for that long, in US dollars: the hire with its disk, and every byte in and out."""
    sent_gb = seconds * kbps / 8 / 1e6
    return offer["dph_total"] * seconds / 3600 + (offer.get("inet_up_cost") or 0) * sent_gb + (offer.get("inet_down_cost") or 0) * SETUP_GB


def driver(offer: dict) -> int:
    """The main number of the host's NVIDIA driver, or 0 when Vast.ai does not say."""
    first = str(offer.get("driver_version") or "").split(".")[0]
    return int(first) if first.isdigit() else 0


def pick(offers: list[dict], seconds: float, kbps: int, budget: float, bad: set[int], drivers: set[str] = frozenset()) -> dict | None:
    """The cheapest over the whole time, where a less reliable machine has to be cheaper to win. A driver that is known to
    draw comes first, then one that probably does, then one that Vast.ai does not name. `drivers` have failed already."""
    fits = [offer for offer in offers if offer.get("machine_id") not in bad and offer.get("driver_version") not in drivers and cost(offer, seconds, kbps) <= budget]
    for good in (lambda major: major >= KNOWN_DRIVER, lambda major: LEAST_DRIVER <= major < KNOWN_DRIVER, lambda major: major == 0):
        if found := [offer for offer in fits if good(driver(offer))]:
            return min(found, key=lambda offer: cost(offer, seconds, kbps) + 40 * (1 - (offer.get("reliability") or offer.get("reliability2") or 0)))
    return None

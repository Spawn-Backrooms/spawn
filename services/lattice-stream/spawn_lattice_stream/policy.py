"""What a stream may be, what it may cost, and who may ask for one."""

from __future__ import annotations

import hashlib
import hmac
import json
import re

# modal.com/pricing and developers.cloudflare.com/stream/pricing, read 22 December 2026.
GPU = "T4"
CPU_CORES = 4.0
MEMORY_GIB = 8
MODAL_USD_PER_SECOND = 0.000150 + CPU_CORES * 0.0000131 + MEMORY_GIB * 0.00000222
CLOUDFLARE_USD_PER_OUTPUT_MINUTE = 0.001

# Modal ends any function after 24 hours. This leaves it room to close down by itself.
MAX_HOURS = 23.5
DEFAULT_HOURS = 2.0
DEFAULT_HOURS_PER_DAY = 4.0
MAX_REQUEST_BYTES = 4096
MIN_SECRET_LENGTH = 32
SIGNATURE_SKEW_SECONDS = 300

# Each visit to a room is a page load, and Spawn counts page loads against the account.
MIN_SCENE_SECONDS = 120
MAX_SCENES = 12

SIZES = {"1080p": (1920, 1080, 6000), "720p": (1280, 720, 4000)}
FPS = 30

_ROOM = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,91}$")
_SHA256 = re.compile(r"^[a-f0-9]{64}$")
STREAM_ID = re.compile(r"^stream_[a-f0-9]{16}$")


class PolicyError(ValueError):
    """`code` is safe to show to the caller."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def _need(condition: bool, code: str) -> None:
    if not condition:
        raise PolicyError(code)


def _number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def parse_start(body: bytes) -> dict:
    """The options of one stream. Unknown fields are refused, so a typo never means a default."""
    try:
        given = json.loads(body or b"{}")
    except ValueError:
        raise PolicyError("BODY_REFUSED") from None
    _need(isinstance(given, dict), "BODY_REFUSED")
    _need(not set(given) - {"hours", "size", "scenes", "scene_seconds"}, "FIELD_UNKNOWN")
    hours = given.get("hours", DEFAULT_HOURS)
    _need(_number(hours) and 0.05 <= hours <= MAX_HOURS, "HOURS_REFUSED")
    size = given.get("size", "1080p")
    _need(isinstance(size, str) and size in SIZES, "SIZE_REFUSED")
    scenes = given.get("scenes", ["constellation"])
    _need(isinstance(scenes, list) and 1 <= len(scenes) <= MAX_SCENES, "SCENES_REFUSED")
    _need(all(isinstance(scene, str) and _ROOM.match(scene) for scene in scenes), "SCENES_REFUSED")
    seconds = given.get("scene_seconds", 300)
    _need(_number(seconds) and MIN_SCENE_SECONDS <= seconds <= 86400, "SCENE_SECONDS_REFUSED")
    return {"hours": float(hours), "size": size, "scenes": scenes, "scene_seconds": int(seconds)}


def settings(env) -> dict:
    """Off unless the switch says exactly "true"."""
    try:
        per_day = float(env.get("SPAWN_LATTICE_STREAM_HOURS_PER_DAY") or DEFAULT_HOURS_PER_DAY)
    except ValueError:
        per_day = DEFAULT_HOURS_PER_DAY
    return {
        "secret": env.get("SPAWN_LATTICE_STREAM_CONTROL_SECRET", ""),
        "enabled": env.get("SPAWN_LATTICE_STREAM_ENABLED") == "true",
        "hours_per_day": min(per_day, 24.0) if per_day > 0 else 0.0,
    }


def modal_usd(seconds: float) -> float:
    return round(seconds * MODAL_USD_PER_SECOND, 2)


def sign_request(secret: str, timestamp: str, method: str, path: str, body: bytes) -> str:
    """The signature SPAWN's clipper uses: hex(hmac_sha256(secret, "ts.METHOD.path.body"))."""
    message = f"{timestamp}.{method.upper()}.{path}.".encode() + body
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


def verify_request(secret: str, timestamp, signature, method: str, path: str, body: bytes, now: float) -> bool:
    if len(secret) < MIN_SECRET_LENGTH:
        return False
    if not isinstance(timestamp, str) or not re.fullmatch(r"[0-9]{1,12}", timestamp):
        return False
    if not isinstance(signature, str) or not _SHA256.match(signature):
        return False
    if abs(int(timestamp) - int(now)) > SIGNATURE_SKEW_SECONDS:
        return False
    return hmac.compare_digest(sign_request(secret, timestamp, method, path, body), signature)

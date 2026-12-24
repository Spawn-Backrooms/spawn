"""What a stream may be, what it may cost, and who may ask for one."""

from __future__ import annotations

import hashlib
import hmac
import json
import re

# All the money this may ever spend on Vast.ai, checks included. It leaves a little of a $10 deposit unspent.
BUDGET_USD = 9.50
SIZE = (1920, 1080, 4500)  # width, height, kbit/s
SOUND_KBPS = 128
FPS = 30
SENT_KBPS = 4900  # both, with the packaging around them

# X ends any broadcast after 24 hours, and so does Modal with a function. So a long stream is made of two parts, each
# its own broadcast. The second is on air before the first ends.
PART_SECONDS = 23 * 3600 + 50 * 60
OVERLAP_SECONDS = 10 * 60
PARTS = 2
MAX_HOURS = 47.5
DEFAULT_HOURS = 1.0
CHECK_HOURS = 1.0  # long enough for three machines. The money below is the real limit
CHECK_USD = 0.30  # the most one private check may cost, whatever happens to its machines
CHECK_FILM_SECONDS = 270  # a check films the tour that long once the picture is right: a few rooms and the club
CHECK_COUNTS_SECONDS = 24 * 3600  # a stream to X needs a check that passed within this time

# How much of its time the tour spends in the club. The rest goes to travelling from room to room. `call club <percent>` changes it.
CLUB_SHARE = 0.5

MAX_REQUEST_BYTES = 4096
MIN_SECRET_LENGTH = 32
SIGNATURE_SKEW_SECONDS = 300

_SHA256 = re.compile(r"^[a-f0-9]{64}$")


class PolicyError(ValueError):
    """`code` is safe to show to the caller."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def _need(condition: bool, code: str) -> None:
    if not condition:
        raise PolicyError(code)


def parse_start(body: bytes) -> dict:
    """The options of one stream. Unknown fields are refused, so a typo never means a default."""
    try:
        given = json.loads(body or b"{}")
    except ValueError:
        raise PolicyError("BODY_REFUSED") from None
    _need(isinstance(given, dict), "BODY_REFUSED")
    _need(not set(given) - {"hours", "send"}, "FIELD_UNKNOWN")
    send = given.get("send", False)
    _need(isinstance(send, bool), "SEND_REFUSED")
    hours = given.get("hours", DEFAULT_HOURS if send else CHECK_HOURS)
    _need(isinstance(hours, (int, float)) and not isinstance(hours, bool) and 0.05 <= hours <= MAX_HOURS, "HOURS_REFUSED")
    return {"hours": float(hours), "send": send}


def part_times(stream: dict, part: int) -> tuple[float, float]:
    """When this part of a stream is on, start and end."""
    start = stream["accepted_at"] + part * (PART_SECONDS - OVERLAP_SECONDS)
    return start, min(start + PART_SECONDS, stream["deadline"])


def longest(keys: int) -> float:
    """How many seconds a stream to X may last with that many stream keys, one for each broadcast."""
    return min(MAX_HOURS * 3600, keys * PART_SECONDS - (keys - 1) * OVERLAP_SECONDS) if keys > 0 else 0


def settings(env) -> dict:
    """Off unless the switch says exactly "true"."""
    try:
        budget = float(env.get("SPAWN_LATTICE_STREAM_BUDGET_USD") or BUDGET_USD)
    except ValueError:
        budget = BUDGET_USD
    try:
        club = float(env.get("SPAWN_LATTICE_STREAM_CLUB_SHARE") or CLUB_SHARE)
    except ValueError:
        club = CLUB_SHARE
    return {
        "club_share": min(max(club, 0.0), 0.9),
        "secret": env.get("SPAWN_LATTICE_STREAM_CONTROL_SECRET", ""),
        "enabled": env.get("SPAWN_LATTICE_STREAM_ENABLED") == "true",
        "budget_usd": budget if budget > 0 else 0.0,
        "x_keys": min(PARTS, int(env.get("SPAWN_LATTICE_STREAM_X_KEYS") or 0)),
    }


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

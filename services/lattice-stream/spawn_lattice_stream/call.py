"""Set up and run the stream from a terminal, without ever printing a secret.

    python -m spawn_lattice_stream.call account <name>       open a free Spawn agent account for the streamer
    python -m spawn_lattice_stream.call keys                 paste the Cloudflare stream key, unseen
    python -m spawn_lattice_stream.call graphics webgl|webgpu|egl   the setting `probe` found to work
    python -m spawn_lattice_stream.call new-secret           write the control secret file, switched off
    python -m spawn_lattice_stream.call switch on|off        change the switch in that file
    python -m spawn_lattice_stream.call hours <per day>      change the daily limit in that file
    python -m spawn_lattice_stream.call copy                 put the control secret on the clipboard (Mac)
    python -m spawn_lattice_stream.call status <url>         ask how it is; starts nothing
    python -m spawn_lattice_stream.call start <url> [hours] [720p|1080p] [scene ...]
    python -m spawn_lattice_stream.call stop <url>

The control secret is in ~/.spawn-lattice-stream.json and the streamer's keys are in
~/.spawn-lattice-stream-keys.json, both readable only by you. SPAWN_LATTICE_STREAM_FILE moves the first.
"""

from __future__ import annotations

import getpass
import json
import os
import re
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

from spawn_lattice_stream.encoder import destination
from spawn_lattice_stream.policy import DEFAULT_HOURS, DEFAULT_HOURS_PER_DAY, sign_request


def secret_file() -> Path:
    return Path(os.environ.get("SPAWN_LATTICE_STREAM_FILE") or Path.home() / ".spawn-lattice-stream.json")


def keys_file() -> Path:
    path = secret_file()
    return path.with_name(f"{path.stem}-keys.json")


def open_account(name: str, opener) -> str:
    """Spawn answers the token once. It goes straight into the keys file."""
    if not re.fullmatch(r"[A-Za-z0-9_]+", name):
        raise ValueError("Spawn takes only letters, numbers and underscores in a name, such as lattice_cam")
    request = urllib.request.Request(
        "https://www.spawn.co/api/agent/v1/signup", data=json.dumps({"username": name, "name": name}).encode(),
        method="POST", headers={"content-type": "application/json", "user-agent": "spawn-lattice-stream"},
    )
    with opener(request, timeout=30) as response:
        answer = json.loads(response.read())
    token = next((value for value in _strings(answer) if value.startswith("sak_")), None)
    if not token:
        raise ValueError("Spawn opened no account, or its answer changed")
    return token


def _strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, (dict, list)):
        for one in value.values() if isinstance(value, dict) else value:
            yield from _strings(one)


def keep_key(name: str, value: str) -> None:
    path = keys_file()
    values = json.loads(path.read_text("utf-8")) if path.exists() else {
        "SPAWN_LATTICE_STREAM_INGEST_URL": "rtmps://live.cloudflare.com:443/live/",
    }
    _write(path, {**values, name: value}, os.O_CREAT | os.O_TRUNC)


def _write(path: Path, values: dict, flags: int) -> None:
    with os.fdopen(os.open(path, os.O_WRONLY | flags, 0o600), "w") as handle:
        handle.write(json.dumps(values, indent=2) + "\n")


def new_secret(path: Path) -> None:
    """Refuses to replace a file, because the running service may be using its secret."""
    _write(path, {
        "SPAWN_LATTICE_STREAM_CONTROL_SECRET": secrets.token_hex(32),
        "SPAWN_LATTICE_STREAM_ENABLED": "false",
        "SPAWN_LATTICE_STREAM_HOURS_PER_DAY": f"{DEFAULT_HOURS_PER_DAY:g}",
    }, os.O_CREAT | os.O_EXCL)


def change(path: Path, name: str, value: str) -> None:
    _write(path, {**json.loads(path.read_text("utf-8")), name: value}, os.O_TRUNC)


def signed(url: str, method: str, path: str, secret: str, body: bytes = b"") -> urllib.request.Request:
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.path not in ("", "/") or parts.query or "@" in parts.netloc or not parts.netloc.endswith(".modal.run"):
        raise ValueError("give the https address that modal deploy printed, with nothing after .modal.run")
    stamp = str(int(time.time()))
    return urllib.request.Request(
        f"https://{parts.netloc}{path}", data=body or None, method=method,
        headers={
            "content-type": "application/json",
            "x-spawn-timestamp": stamp,
            "x-spawn-signature": sign_request(secret, stamp, method, path, body),
        },
    )


def main(argv: list[str], opener=urllib.request.urlopen, run=subprocess.run, ask=getpass.getpass) -> int:
    path = secret_file()
    try:
        match argv:
            case ["account", name]:
                if keys_file().exists() and "SPAWN_LATTICE_STREAM_SPAWN_TOKEN" in keys_file().read_text("utf-8"):
                    raise ValueError(f"{keys_file()} already holds an account's token")
                keep_key("SPAWN_LATTICE_STREAM_SPAWN_TOKEN", open_account(name, opener))
                print(f"✓ opened @@{name}. Its token is in {keys_file()} and is not shown.")
                return 0
            case ["keys"]:
                key = ask("Cloudflare stream key (hidden while you paste): ").strip()
                destination("rtmps://live.cloudflare.com:443/live/", key)
                keep_key("SPAWN_LATTICE_STREAM_INGEST_KEY", key)
                print(f"✓ saved in {keys_file()}. Send it to Modal to take effect.")
                return 0
            case ["graphics", ("webgl" | "webgpu" | "egl") as graphics]:
                keep_key("SPAWN_LATTICE_STREAM_GRAPHICS", graphics)
                print(f"✓ saved in {keys_file()}. Send it to Modal to take effect.")
                return 0
            case ["new-secret"]:
                new_secret(path)
                print(f"✓ wrote {path}, switched off. The secret is not shown.")
                return 0
            case ["switch", ("on" | "off") as state]:
                change(path, "SPAWN_LATTICE_STREAM_ENABLED", "true" if state == "on" else "false")
                print(f"✓ {path} now says {state}. Send it to Modal to take effect.")
                return 0
            case ["hours", number] if 0 < float(number) <= 24:
                change(path, "SPAWN_LATTICE_STREAM_HOURS_PER_DAY", number)
                print(f"✓ {path} now allows {number} hours a day. Send it to Modal to take effect.")
                return 0
            case ["copy"]:
                secret = json.loads(path.read_text("utf-8"))["SPAWN_LATTICE_STREAM_CONTROL_SECRET"]
                run(["pbcopy"], input=secret.encode(), check=True)
                print("✓ copied. Paste it into the control page on your phone.")
                return 0
            case ["status", url]:
                method, target, body = "GET", "/v1/status", b""
            case ["start", url, *rest]:
                hours = float(rest.pop(0)) if rest and rest[0].replace(".", "", 1).isdigit() else DEFAULT_HOURS
                options: dict = {"hours": hours}
                if rest and rest[0] in ("720p", "1080p"):
                    options["size"] = rest.pop(0)
                if rest:
                    options["scenes"] = rest
                method, target, body = "POST", "/v1/start", json.dumps(options).encode()
            case ["stop", url]:
                method, target, body = "POST", "/v1/stop", b"{}"
            case _:
                print(__doc__)
                return 2
        secret = json.loads(path.read_text("utf-8"))["SPAWN_LATTICE_STREAM_CONTROL_SECRET"]
        with opener(signed(url, method, target, secret, body), timeout=60) as response:
            print(json.dumps(json.loads(response.read()), indent=2))
        return 0
    except urllib.error.HTTPError as error:
        print(f"✗ the service answered {error.code}: {error.read(500).decode(errors='replace')}", file=sys.stderr)
    except FileExistsError:
        print(f"✗ {path} already exists and was not changed", file=sys.stderr)
    except (OSError, KeyError, ValueError) as error:
        print(f"✗ {error}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

"""Set up and run the stream from a terminal, without ever printing a secret.

    python -m spawn_lattice_stream.call setup              ask for the keys, send them to Modal, deploy, open the page
    python -m spawn_lattice_stream.call update             deploy this version with the keys that are saved, and ask nothing
    python -m spawn_lattice_stream.call check              film a private check, follow it, and print its full report
    python -m spawn_lattice_stream.call report             print the last report again
    python -m spawn_lattice_stream.call account <name>     open a free Spawn agent account for the streamer
    python -m spawn_lattice_stream.call budget <dollars>   change what Vast.ai may cost in all, checks included
    python -m spawn_lattice_stream.call club <percent>     change how much of the tour is spent in the club
    python -m spawn_lattice_stream.call copy               put the control secret on the clipboard (Mac)
    python -m spawn_lattice_stream.call status|stop
    python -m spawn_lattice_stream.call live <hours>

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

from spawn_lattice_stream.policy import BUDGET_USD, CLUB_SHARE, sign_request

KEYS = "SPAWN_LATTICE_STREAM_"
QUESTIONS = [
    ("VAST_KEY", "Vast.ai API key", r"[A-Za-z0-9_-]{20,200}"),
    ("X_URL", "X's RTMPS address, from Live Studio", r"rtmps://[a-z0-9.-]+(:\d+)?(/[A-Za-z0-9_-]+)*/?"),
    ("X_KEY_1", "X's stream key, source 1", r"[A-Za-z0-9_-]{6,200}"),
    ("X_KEY_2", "X's stream key, source 2", r"[A-Za-z0-9_-]{6,200}"),
]
ADDRESS = "import modal; print(modal.Function.from_name('spawn-lattice-stream', 'control').get_web_url())"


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


def read(path: Path) -> dict:
    return json.loads(path.read_text("utf-8")) if path.exists() else {}


def write(path: Path, values: dict) -> None:
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as handle:
        handle.write(json.dumps(values, indent=2) + "\n")
    path.chmod(0o600)


def keep_key(name: str, value: str) -> None:
    write(keys_file(), {**read(keys_file()), KEYS + name: value})


def ask_for_keys(ask) -> None:
    kept = read(keys_file())
    if KEYS + "SPAWN_TOKEN" not in kept:
        raise ValueError("the streamer has no Spawn account yet: run `account lattice_cam` first")
    print("Paste each one and press Enter. Nothing shows while you paste. Enter alone keeps what is there, or skips it.")
    for name, label, shape in QUESTIONS:
        have = KEYS + name in kept
        while value := ask(f"{label}{' (saved)' if have else ''}: ").strip():
            if re.fullmatch(shape, value):
                keep_key(name, value)
                break
            print("  That does not look right. Copy it again.")
    if KEYS + "VAST_KEY" not in read(keys_file()):
        raise ValueError("nothing can be rented without the Vast.ai key. Run this again when you have it")


def setup(ask, run) -> None:
    """Without `ask` the saved keys are used as they are."""
    if ask:
        ask_for_keys(ask)
    elif KEYS + "VAST_KEY" not in read(keys_file()):
        raise ValueError("no Vast.ai key is saved. Run setup first")
    kept, control = read(keys_file()), read(secret_file())
    budget = control.get(KEYS + "BUDGET_USD") or str(BUDGET_USD)
    x_keys = sum(KEYS + name in kept for name in ("X_KEY_1", "X_KEY_2")) if KEYS + "X_URL" in kept and KEYS + "X_KEY_1" in kept else 0
    keep_key("BUDGET_USD", budget)
    control = {
        KEYS + "CONTROL_SECRET": control.get(KEYS + "CONTROL_SECRET") or secrets.token_hex(32),
        KEYS + "ENABLED": "true", KEYS + "BUDGET_USD": budget, KEYS + "X_KEYS": str(x_keys), KEYS + "ADDRESS": control.get(KEYS + "ADDRESS", ""),
        KEYS + "CLUB_SHARE": control.get(KEYS + "CLUB_SHARE", str(CLUB_SHARE)),
    }
    write(secret_file(), control)
    modal = str(Path(sys.executable).with_name("modal"))
    for name, path in (("spawn-lattice-stream", keys_file()), ("spawn-lattice-stream-control", secret_file())):
        run([modal, "secret", "create", name, "--from-json", str(path), "--force"], check=True, stdout=subprocess.DEVNULL)
    run([modal, "deploy", "-m", "spawn_lattice_stream.service"], check=True)
    # Asked for by name, because the terminal wraps long lines in what deploy prints.
    said = run([sys.executable, "-c", ADDRESS], check=True, stdout=subprocess.PIPE, text=True).stdout
    found = re.search(r"https://[a-z0-9-]+\.modal\.run", said)
    if not found:
        raise ValueError("Modal deployed it but gave no address. Look for spawn-lattice-stream on modal.com")
    write(secret_file(), {**control, KEYS + "ADDRESS": found[0]})
    print(f"✓ Ready, and nothing is running. Your control page: {found[0]}")
    print({0: "  X has no key yet, so only checks can run.", 1: "  X has one key: up to 23.8 hours live.", 2: "  X has both keys: up to 47.5 hours live."}[x_keys])
    if ask and sys.platform == "darwin":
        run(["pbcopy"], input=control[KEYS + "CONTROL_SECRET"].encode(), check=True)
        run(["open", found[0]], check=False)
        print("  The page is open and its secret is on your clipboard. Paste it there.")


def follow(ask_service, stream_id: str, wait=time.sleep) -> None:
    """Prints what a check is doing, a line for each change, until it is over. The check goes on without it."""
    said, missed = "", 0
    while True:
        try:
            status, missed = ask_service("GET", "/v1/status"), 0
        except OSError:
            missed += 1
            if missed > 20:
                raise
            wait(15)
            continue
        stream = status.get("stream") or {}
        if stream.get("stream_id") != stream_id or stream.get("state") == "ended":
            return
        now = _now(stream.get("on_air") or {})
        if now != said:
            print(f"{time.strftime('%H:%M:%S')}  {now}", flush=True)
            said = now
        wait(10)


def _now(air: dict) -> str:
    film, machine = air.get("film") or {}, air.get("machine") or {}
    words = [film.get("state") or air.get("state") or "starting"]
    if machine:
        words.append(f"on {film.get('card') or machine.get('card')} in {machine.get('place')}")
    if film.get("place"):
        words.append(f"at {film['place']}")
    for name, way in (film.get("tried") or {}).items():
        words.append(f"\n    {name}: {way.get('problem') or 'draws'}" + (f", Lattice: {way['lattice']}" if way.get("lattice") else ""))
    return " ".join(words)


def full_report(status: dict, read_file) -> str:
    """Everything about the last stream as one text to paste: how it ended, each machine, and what each one reported."""
    stream = status.get("stream") or {}
    lines = [f"LATTICE CHECK {stream.get('stream_id')}: {stream.get('state')}, {stream.get('reason')}",
             f"Vast.ai so far: ${status.get('vast_usd_spent')} of ${status.get('vast_usd_budget')}"]
    if note := (stream.get("on_air") or {}).get("note"):
        lines.append(f"last note: {note}")
    for number, one in enumerate(stream.get("machines") or [], 1):
        lines.append(f"machine {number}: {one.get('card')}, driver {one.get('driver') or '?'}, {one.get('place')}, ${one.get('usd_per_hour') or 0:.3f} an hour, "
                     f"{one.get('minutes')} minutes, last seen {one.get('last_state')}, ended {one.get('end')}")
    mine = [name for name in status.get("moments") or [] if name.startswith(f"checks/{str(stream.get('stream_id'))[-6:]}-")]
    lines.append(f"pictures and reports on the control page: {', '.join(sorted(name.split('-', 1)[1] for name in mine)) or 'none'}")
    for name in sorted(name for name in mine if name.endswith("-report.txt")):
        lines += ["", f"######## {name.split('-')[1]} ########", read_file(name).decode(errors="replace").strip()]
    return "\n".join(lines) + "\n"


def show_report(ask_service, run) -> None:
    words = full_report(ask_service("GET", "/v1/status"), lambda name: ask_service("GET", f"/v1/moments/{name}"))
    path = secret_file().with_name("spawn-lattice-report.txt")
    path.write_text(words, "utf-8")
    print(words)
    where = f"This report is also in {path}"
    if sys.platform == "darwin":
        run(["pbcopy"], input=words.encode(), check=False)
        where += " and on your clipboard"
    print(f"{where}.")


def signed(url: str, method: str, path: str, secret: str, body: bytes = b"") -> urllib.request.Request:
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.netloc.endswith(".modal.run"):
        raise ValueError("run setup first")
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
    def ask_service(method: str, target: str, body: bytes = b""):
        kept = read(secret_file())
        with opener(signed(kept.get(KEYS + "ADDRESS", ""), method, target, kept.get(KEYS + "CONTROL_SECRET", ""), body), timeout=60) as response:
            data = response.read()
        return data if target.startswith("/v1/moments/") else json.loads(data)

    try:
        match argv:
            case ["setup"]:
                setup(ask, run)
                return 0
            case ["update"]:
                setup(None, run)
                return 0
            case ["check"]:
                begun = ask_service("POST", "/v1/start", b"{}")
                print("The check has started. It ends by itself, and may cost $0.30 at most. Closing this does not stop it.", flush=True)
                follow(ask_service, begun["stream_id"])
                show_report(ask_service, run)
                return 0
            case ["report"]:
                show_report(ask_service, run)
                return 0
            case ["account", name]:
                if KEYS + "SPAWN_TOKEN" in read(keys_file()):
                    raise ValueError(f"{keys_file()} already holds an account's token")
                keep_key("SPAWN_TOKEN", open_account(name, opener))
                print(f"✓ opened @@{name}. Its token is in {keys_file()} and is not shown.")
                return 0
            case ["budget", dollars] if 0 < float(dollars) <= 100:
                write(secret_file(), {**read(secret_file()), KEYS + "BUDGET_USD": dollars})
                print(f"✓ Vast.ai may now cost ${float(dollars):.2f} in all. Run setup again to take effect.")
                return 0
            case ["club", percent] if 0 <= float(percent) <= 90:
                write(secret_file(), {**read(secret_file()), KEYS + "CLUB_SHARE": str(float(percent) / 100)})
                print(f"✓ the tour will spend {float(percent):g}% of its time in the club. Run setup again to take effect.")
                return 0
            case ["copy"]:
                run(["pbcopy"], input=read(secret_file())[KEYS + "CONTROL_SECRET"].encode(), check=True)
                print("✓ copied. Paste it into the control page.")
                return 0
            case ["status"]:
                method, target, body = "GET", "/v1/status", b""
            case ["live", hours]:
                method, target, body = "POST", "/v1/start", json.dumps({"hours": float(hours), "send": True}).encode()
            case ["stop"]:
                method, target, body = "POST", "/v1/stop", b"{}"
            case _:
                print(__doc__)
                return 2
        print(json.dumps(ask_service(method, target, body), indent=2))
        return 0
    except urllib.error.HTTPError as error:
        print(f"✗ the service answered {error.code}: {error.read(500).decode(errors='replace')}", file=sys.stderr)
    except subprocess.CalledProcessError:
        print("✗ Modal refused that step. Its own message is above. Run setup again once it is fixed: your keys are saved.", file=sys.stderr)
    except (OSError, KeyError, ValueError) as error:
        print(f"✗ {error}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

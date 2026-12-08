#!/usr/bin/env python3
# Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
"""Fetch the pinned Linux KTX release into a caller-owned scratch directory."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tarfile
import tempfile
import urllib.request


def digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify(path: Path, expected: dict) -> None:
    if not path.is_file() or path.stat().st_size != expected["bytes"] or digest(path) != expected["sha256"]:
        raise RuntimeError(f"Pinned KTX file does not match: {path}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, required=True, help="Scratch tool cache; no global installation")
    args = parser.parse_args()
    if sys.version_info < (3, 12):
        raise RuntimeError("The bootstrap requires Python 3.12 or newer for filtered archive extraction.")
    if sys.platform != "linux" or platform.machine() != "x86_64":
        raise RuntimeError("This exact release pin is qualified for Linux x86_64 only.")
    pin = json.loads(Path(__file__).with_name("encoder-toolchain.json").read_text())
    directory = args.directory.resolve()
    directory.mkdir(parents=True, exist_ok=True)
    archive = directory / pin["archive"]["name"]
    if not archive.exists():
        with tempfile.TemporaryDirectory(prefix="ktx-download-", dir=directory) as temporary:
            download = Path(temporary) / archive.name
            with urllib.request.urlopen(pin["archive"]["url"], timeout=60) as response, download.open("xb") as output:
                while chunk := response.read(1024 * 1024):
                    output.write(chunk)
            verify(download, pin["archive"])
            # Publish without replacing an existing cache entry from another process.
            try:
                os.link(download, archive)
            except FileExistsError:
                pass
    verify(archive, pin["archive"])
    extracted = directory / pin["archive"]["directory"]
    if not extracted.exists():
        with tempfile.TemporaryDirectory(prefix="ktx-extract-", dir=directory) as temporary:
            with tarfile.open(archive, mode="r:bz2") as package:
                prefix = pin["archive"]["directory"]
                if any(member.name != prefix and not member.name.startswith(prefix + "/") for member in package):
                    raise RuntimeError("The pinned KTX archive has an unexpected root directory.")
                package.extractall(temporary, filter="data")
            (Path(temporary) / prefix).rename(extracted)
    executable = extracted / pin["executable"]["path"]
    verify(executable, pin["executable"])
    for library in pin["libraries"]:
        verify(extracted / library["path"], library)
        loader_path = extracted / library["loaderPath"]
        if loader_path.resolve(strict=True) != (extracted / library["path"]).resolve(strict=True):
            raise RuntimeError(f"Packaged KTX library link does not match: {loader_path}")
    actual = subprocess.run([executable, "--version"], check=True, capture_output=True, text=True, timeout=15).stdout.strip()
    if actual != pin["versionOutput"]:
        raise RuntimeError(f"Unexpected KTX version: {actual}")
    print(json.dumps({
        "status": "PASS",
        "executable": str(executable),
        "version": actual,
        "archiveSha256": pin["archive"]["sha256"],
        "executableSha256": pin["executable"]["sha256"],
        "librarySha256": [entry["sha256"] for entry in pin["libraries"]],
    }, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, subprocess.SubprocessError, tarfile.TarError) as error:
        print(json.dumps({"status": "FAIL", "error": str(error)}), file=sys.stderr)
        raise SystemExit(1)

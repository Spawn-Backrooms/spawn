#!/usr/bin/env python3
"""Read-only preservation evidence for the isolated Observatory texture specimen PR."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--repo", type=Path, required=True)
parser.add_argument("--base", required=True)
args = parser.parse_args()
repo = args.repo.resolve()
package = repo / "examples/observatory"
allowed = {"examples/observatory/THIRD_PARTY_NOTICES.md", ".github/workflows/observatory.yml"}
raw = subprocess.check_output(["git", "ls-tree", "-rz", args.base], cwd=repo)
items, checked = [], 0
for record in raw.split(b"\0"):
    if not record:
        continue
    metadata, name = record.split(b"\t", 1)
    name = name.decode()
    mode, kind, old = metadata.decode().split()
    if kind != "blob" or name in allowed:
        continue
    path = repo / name
    data = path.read_bytes()
    actual = hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()
    if actual != old:
        raise RuntimeError("Protected baseline changed: " + name)
    checked += 1
    if name.startswith("examples/observatory/"):
        items.append({"path": name, "gitBlob": old, "bytes": len(data),
                      "sha256": hashlib.sha256(data).hexdigest()})

report = {
    "format": "observatory-texture-preservation/v1", "status": "PASS",
    "baseCommit": args.base,
    "checkedCommit": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip(),
    "method": "Compare each existing tracked file with its base Git blob identity; additionally SHA-256 hash every protected Observatory file and reconstruct the original master assembly.",
    "methodSHA256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
    "protectedExistingTrackedFiles": checked,
    "allowedExistingChanges": sorted(allowed),
    "observatoryFiles": items,
}
references = {}
for name, expected in (
    ("approved-world.jpg", "b0f434b8804c4967f6d27c76ac888911f00e4cbe42cfbd4d03c451b4480ec78b"),
    ("approved-room.webp", "c0d0ed0a2322126fa99104f33989c542c5d4ba945687f7c781694d12bb766c79"),
):
    actual = hashlib.sha256((package / "web/reference" / name).read_bytes()).hexdigest()
    if actual != expected:
        raise RuntimeError("Approved reference changed: " + name)
    references[name] = actual
report["approvedReferences"] = references
world = json.loads((package / "web/assets/world.json").read_text())
parts_path = package / "web" / world["model"]["url"]
parts = json.loads(parts_path.read_text())
data = b"".join((parts_path.parent / p["file"]).read_bytes() for p in parts["parts"])
digest = hashlib.sha256(data).hexdigest()
if digest != "e1257bc0e571653500bdd73780999f016aea67b9ac9d79499137be7c64f6d0b0":
    raise RuntimeError("Original master assembly changed")
report["originalMasterAssembly"] = {"parts": len(parts["parts"]), "bytes": len(data), "sha256": digest}
print(json.dumps(report, indent=2))

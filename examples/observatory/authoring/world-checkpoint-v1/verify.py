"""Verify a checkout of the Observatory Blender authoring checkpoint."""
import argparse
import csv
from collections import Counter
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def read_csv(name):
    with (ROOT / name).open(encoding="utf-8", newline="") as source:
        return list(csv.DictReader(source))


def sha256(path):
    with path.open("rb") as source:
        digest = hashlib.sha256()
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def verify(private_archive=None):
    metadata = json.loads((ROOT / "checkpoint.json").read_text(encoding="utf-8"))
    indexed = {}
    for line in (ROOT / "SHA256SUMS").read_text(encoding="utf-8").splitlines():
        checksum, name = line.split("  ", 1)
        require(name not in indexed, f"Duplicate manifest entry: {name}")
        indexed[name] = checksum
    local = {p.relative_to(ROOT).as_posix(): p for p in ROOT.rglob("*")
             if p.is_file() and p.name != "SHA256SUMS" and "__pycache__" not in p.parts}
    require(local.keys() == indexed.keys(), "Checkpoint filenames differ from SHA256SUMS")
    for name, path in local.items():
        require(sha256(path) == indexed[name], f"Changed file: {name}")

    rooms = read_csv("room-register.csv")
    room_ids = {r["room_id"] for r in rooms}
    paths = {r["editable_file"] for r in rooms}
    require(len(rooms) == len(room_ids) == len(paths) == metadata["native_room_count"],
            "Duplicate or missing room identities")
    require(paths <= local.keys(), "Room register points outside the checked files")
    bindings = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["files"]
    native = {entry["relative_file"]: entry for entry in bindings}
    require(len(native) == len(bindings) and paths <= native.keys(), "Incomplete native manifest")
    for name, entry in native.items():
        require(indexed.get(name) == entry["sha256"], f"Native file digest differs: {name}")
    for room in rooms:
        require(native[room["editable_file"]]["owner_native_sha256"] == room["private_master_sha256"],
                f'Private master identity differs: {room["room_id"]}')
    require(Counter(r["campus"] for r in rooms) == metadata["campus_room_counts"],
            "Campus membership totals differ")
    gaps = read_csv("unlocated-machines.csv")
    recorded_gaps = Counter(r["room"] for r in gaps)
    require(len({r["machine_id"] for r in gaps}) == len(gaps) == metadata["unlocated_machines"],
            "Machine exceptions differ")
    require(set(recorded_gaps) <= room_ids and len(recorded_gaps) == metadata["rooms_with_unlocated_machines"],
            "Machine exceptions have an unknown or missing room")
    for room in rooms:
        require(recorded_gaps[room["room_id"]] == int(room["unlocated_machines"]),
                f'Wrong exception count for {room["room_id"]}')

    sites = read_csv("world-placements.csv")
    site_ids = {r["instance_id"] for r in sites}
    world = metadata["existing_world"]
    require(len(sites) == len(site_ids) == world["placements"], "Placement identities differ")
    require(len({r["spatial_group"] for r in sites}) == world["spatial_groups"],
            "Spatial group count differs")
    registered = {r["room_id"]: r["world_instance"] for r in rooms if r["world_instance"]}
    require(set(registered) == set(world["furnished_rooms"]) and set(registered.values()) <= site_ids,
            "Invalid furnished room-to-site binding")
    require(set(world["original_splice_instances"]) <= site_ids, "Original SPLICE site missing")
    # When the authoring folder is checked out with the upstream world, verify its coordinate source.
    manifest = ROOT.parents[1] / "web/reference/scene-r3.json"
    if manifest.is_file():
        upstream = json.loads(manifest.read_text(encoding="utf-8"))
        require({i["id"] for i in upstream["instances"]} == site_ids, "Registered world diverged")
        require(len(upstream["routes"]) == world["routes"] and
                sum(len(r["points"]) for r in upstream["routes"]) == world["route_points"],
                "Registered route count or sample count differs")

    if private_archive is not None:
        archive = metadata["private_handoff"]
        require(private_archive.stat().st_size == archive["bytes"] and
                sha256(private_archive) == archive["archive_sha256"],
                "The supplied private archive differs from the checkpoint")
    print(f'Verified {len(local)} files, {len(rooms)} rooms, {len(metadata["campus_room_counts"])} '
          f'campuses and {len(sites)} registered placements.')


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--private-archive", type=Path,
                        help="also verify the optional original render-ready ZIP")
    verify(parser.parse_args().private_archive)

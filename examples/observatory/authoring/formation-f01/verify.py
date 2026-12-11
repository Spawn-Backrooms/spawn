"""Validate the released F01 snapshot and linked assets with the Python standard library."""
import csv
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CHECKPOINT = ROOT.parent / "world-checkpoint-v1"
MASTER = ROOT / "assembly/Observatory-Formation.blend"


def need(condition, problem):
    if not condition:
        raise SystemExit(problem)


def digest(path):
    sha = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def read(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def verify():
    need((CHECKPOINT / "room-register.csv").is_file(),
         "Check out the sibling world-checkpoint-v1 directory alongside formation-f01.")
    hashes = (ROOT / "SHA256SUMS").read_text(encoding="utf-8").splitlines()
    seen = set()
    for line in hashes:
        expected, name = line.split("  ", 1)
        path = ROOT / name
        need(name not in seen and path.is_file() and ROOT in path.resolve().parents,
             f"Missing, duplicated or external file: {name}")
        need(digest(path) == expected, f"Changed snapshot file: {name}")
        seen.add(name)

    formation = read("layout/formation.json")
    report = read("checks/public-assembly.json")["native_open_checks"]
    master_sha = digest(MASTER)
    need(report["passed"] and master_sha == report["assembly_sha256"], "Assembly readback mismatch")
    need(digest(ROOT / "layout/formation.json") == report["layout_sha256"], "Ledger mismatch")
    need(formation["baseline_sha256"] == digest(CHECKPOINT / "Observatory-first-pass.blend"),
         "The baseline world changed")
    need(report["unchanged_registered_placement_roots"] == 97 and
         report["unchanged_registered_route_curves"] == 57 and
         report["unchanged_route_spline_points"] == 1383, "Registered world totals differ")
    need(report["resolved_relative_public_libraries"] == 110 and
         report["editable_linked_physical_objects"] == 24100 and
         report["measured_room_seats_intersecting_owner_mesh"] == 220,
         "Check physical links and mounting seats")
    for k in ("image_media_datablocks", "ids_with_packed_data", "id_previews_with_pixels"):
        need(report[k] == 0, "The public scene must contain no source pixels")

    rooms = {s["room_id"]: s for s in rows(CHECKPOINT / "room-register.csv")}
    files = read("checks/public-rooms.json")
    need(files["selection_sha256"] == digest(ROOT / "build/public-room-selections.json"),
         "Different object selection")
    images = read("checks/public-room-views.json")
    need(len(rooms) == 111 and len(files["owners"]) == 110, "Room owner count changed")
    campuses = formation["campuses"]
    need([len(c["rooms"]) for c in campuses] == [11,14,12,9,10,10,8,9,5,11,12], "Campus count changed")
    csv_sites = rows(ROOT / "layout/sites.csv")
    sites = {r["site_id"]: r["room_id"] for r in csv_sites}
    need(len(csv_sites) == len(sites) == 111 and set(sites.values()) == set(rooms), "Site register drift")
    counted = set()
    for c in campuses:
        for r in c["rooms"]:
            rid = r["id"]
            need(rid not in counted and sites.get(r["site_id"]) == rid, f"Duplicate or misbound site: {rid}")
            counted.add(rid)
            owner = rooms[rid]
            need(owner["campus"] == c["name"] and owner["editable_file"] == r["path"], rid)
            need(owner["private_master_sha256"] == r["sha256"], f"Historical identity changed for {rid}")
            path = CHECKPOINT / owner["editable_file"]
            sha = digest(path)
            if rid == "GRAIN-02":
                need(r["status"] == "Retained" and rid not in files["owners"], "GRAIN must be retained")
            else:
                need(r["status"] == "Proposed" and (ROOT / r["library"]).resolve() == path.resolve(),
                     f"Incorrect relative link for {rid}")
                need(sha == r["library_sha256"] == files["owners"][rid]["public_native_sha256"],
                     f"Different public source for {rid}")
            proof = images["rooms"][rid]
            need(proof["source_sha256"] == sha and not proof["image_inputs"], f"Unexpected input for {rid}")
            need(set(proof["views"]) == {"facing", "working"}, f"Missing camera pair for {rid}")
            for frame in proof["views"].values():
                need(digest(ROOT / frame["file"]) == frame["sha256"], f"Room image changed for {rid}")
    need(counted == set(rooms), "Missing rooms")
    survey = read("views/verification.json")
    need(survey["source_sha256"] == master_sha and survey["public_geometry_only"],
         "Camera source mismatch")
    need(survey["source_image_count_at_input_and_render"] == 0, "Unexpected image inputs")
    names = ["world-hero", "world-oblique", "world-reverse"] + [f"campus-{n:02d}" for n in range(1,12)]
    need({v["name"] for v in survey["views"]} == set(names), "Survey is incomplete")
    for name in names:
        cam = read(f"views/{name}.json")
        need(cam["source_sha256"] == master_sha and cam["public_geometry_only"], name)
        need(digest(ROOT / "views" / (name + ".png")) == cam["png_sha256"], name)
    print(f"Verified {len(seen)} files, 111 sites, 110 linked rooms, 14 survey views and 222 room views.")


if __name__ == "__main__":
    verify()

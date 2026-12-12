"""Check the public shell roster and exact geometry libraries without starting Blender."""
import csv
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "formation-f01"


def require(test, message):
    if not test:
        raise ValueError(message)


def digest(path):
    with path.open("rb") as stream:
        h = hashlib.sha256()
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
        return h.hexdigest()


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def main():
    plan = json.loads((HERE / "placements.json").read_text(encoding="utf-8"))
    require(digest(BASE / "assembly/Observatory-Formation.blend") == plan["public_base_sha256"], "Wrong F01 assembly")
    require(digest(BASE / "layout/formation.json") == plan["public_layout_sha256"], "Wrong F01 layout")
    roster = rows(HERE / "rooms.csv")
    known = {r["room_id"]: r["site_id"] for r in rows(BASE / "layout/sites.csv")}
    require(len(roster) == len(known) == len(set(known.values())) == plan["registered_sites"] == 111, "Expected 111 sites")
    require({r["Room"]: r["Site"] for r in roster} == known, "Site mismatch")
    require(len({r["Campus"] for r in roster}) == 11, "Expected 11 campuses")
    included = {r["Room"] for r in roster if r["Public shell geometry"] == "Yes"}
    installed = {r["Room"] for r in roster if r["Working assembly"] == "Shell"}
    placements = plan["replacements"]
    require(len(included) == len(placements) and included == {r["id"] for r in placements}, "Inconsistent selection")
    require(included <= installed, "Unexpected uninstalled library")
    require({p.stem for p in (HERE / "proxies").glob("*.blend")} == included, "Check proxy directory")
    candidates = json.loads((HERE / "review/candidates.json").read_text(encoding="utf-8"))
    held = {item["room"] for item in candidates}
    require(len(held) == len(candidates) and held.isdisjoint(installed), "Review rooms overlap the installation")
    require(held == {p.stem for p in (HERE / "review").glob("*.blend")}, "Check review library folder")
    for item in candidates:
        rid = item["room"]
        require(known[rid] == item["site"] and item["file"] == rid + ".blend", "Invalid review candidate")
        path = HERE / "review" / item["file"]
        require(not path.is_symlink() and digest(path) == item["sha256"], f"Review library changed for {rid}")
    for entry in placements:
        rid = entry["id"]
        require(known[rid] == entry["site_id"] and Path(rid).name == rid, "Invalid placement")
        path = HERE / "proxies" / (rid + ".blend")
        require(not path.is_symlink() and digest(path) == entry["library_sha256"], f"Unexpected library for {rid}")
        require(entry["triangles"] > 0 and entry["front_axis"] in ("+X", "-X", "+Y", "-Y"), f"Invalid geometry for {rid}")
    readback = json.loads((HERE / "readback.json").read_text(encoding="utf-8"))
    require(readback["passed"] and readback["registered_sites_verified"] == 111, "Invalid Blender readback")
    require(digest(HERE / "Observatory-Review.blend") == readback["assembly_sha256"], "Review master changed")
    require(digest(HERE / "placements.json") == readback["placements_sha256"], "Review placements changed")
    require(set(readback["replacements"]) == included, "Readback selection differs")
    gallery = HERE / "campuses"
    index = json.loads((gallery / "rooms.json").read_text(encoding="utf-8"))
    views = {item["room"]: item for item in index}
    require(len(index) == len(known) and set(views) == set(known), "Incomplete campus index")
    require(held == {r["Room"] for r in roster if r["Production stage"] == "Held"}, "Review roster differs")
    for number in range(1, 12):
        require((gallery / f"campus-{number:02d}.jpg").is_file(), f"Missing sheet for campus {number}")
    for row in roster:
        rid = row["Room"]
        view = views[rid]
        expected = "Placed" if rid in included else "Blocked" if row["Production stage"].endswith("blocked") else "Review"
        require(view["status"] == expected and view["site"] == row["Site"] and view["campus"] == row["Campus"],
                f"Incorrect campus entry for {rid}")
        if rid in included:
            dimensions = [float(row[k]) for k in ("Width m", "Full outer depth m", "Height m")]
            require(len(view["size"]) == 3 and all(abs(x-y) <= .00051 for x,y in zip(view["size"], dimensions)),
                    f"Campus dimensions differ for {rid}")
            extensions = readback["replacements"][rid]["bearing_extensions"]
            require(extensions == (2 if row["Rear support"] == "Paired extensions" else 0),
                    f"Rear support count differs for {rid}")
        if row["Room"] not in installed:
            continue
        outer = float(row["Full outer depth m"])
        require(min(outer, float(row["Width m"]), float(row["Height m"])) > 0, "Invalid size")
        for key, value in row.items():
            if key.startswith("Clear m at") and value:
                require(0 < float(value) <= outer + .002, f"Invalid span at {row['Site']}")
    print(f"Verified {len(included)} placed shells, {len(held)} review candidates, {len(roster)} sites and 11 campuses.")


if __name__ == "__main__":
    main()

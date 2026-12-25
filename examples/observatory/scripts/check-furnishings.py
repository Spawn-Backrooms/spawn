# Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
"""Cross-check the public furnishing registers without needing the private models."""

import csv
import json
from collections import Counter
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]


def load(name):
    with (ROOT / f"FURNISHING-{name}.csv").open(encoding="utf-8", newline="") as src:
        return list(csv.DictReader(src))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check():
    registry = json.loads((ROOT / "web/constellation/registry.json").read_text(encoding="utf-8"))
    sites = {site["id"]: site["campus"] for site in registry["rooms"]}
    coverage = load("COVERAGE")
    equipment = load("EQUIPMENT")
    remaining = load("OPEN")
    require(len(coverage) == len(sites) and {r["room"] for r in coverage} == sites.keys(),
            "Expected one coverage row for each registered room")
    routes = {}
    pending = Counter(row["room"] for row in remaining)
    total = linked = 0
    for row in coverage:
        name = row["room"]
        mode = row["mode"]
        require(mode in {"study", "original", "preserved"}, f"{name} has an unknown viewing mode")
        prefix = "study" if mode == "study" else "room"
        routes[name] = f"#{prefix}/{quote(name, safe='')}"
        count = int(row["observations_total"])
        covered = int(row["observations_linked"])
        require(0 <= covered <= count and
                pending[name] == int(row["observations_pending"]) == count - covered,
                f"{name} counts disagree with open work")
        total += count
        linked += covered

    for row in coverage + equipment + remaining:
        room = row["room"]
        require(sites.get(room) == row["campus"] and row["viewer_route"] == routes[room],
                f"{room} has an incorrect campus or route")

    def unique(rows, field):
        keys = {(row["room"], row[field].strip().casefold()) for row in rows}
        require(len(keys) == len(rows) and all(label for _, label in keys),
                f"Repeated or empty {field} in a room")
        return keys

    require(unique(equipment, "equipment").isdisjoint(unique(remaining, "item")),
            "Reviewed equipment is also listed as open")
    results = Counter(row["f04_review"] for row in equipment)
    require(len(equipment) == 141 and len({row["room"] for row in equipment}) == 45
            and results.keys() <= {"placed", "existing geometry"}, "Incomplete F04 review")
    work = Counter(row["next_review"] for row in remaining)
    require(work.keys() <= {"supporting detail", "source evidence"}, "Unknown work category")
    require(total == 668, "The source observation total changed")
    print(f"{len(sites)} rooms, {linked}/{total} linked, {len(remaining)} open")
    print(f"F04 {dict(results)}")
    print(f"Open work {dict(work)}")


if __name__ == "__main__":
    check()

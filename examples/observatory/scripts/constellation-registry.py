#!/usr/bin/env python3
"""Join published source data for the Constellation. Run with --check to verify the checked-in JSON."""

import argparse
import csv
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DESTINATION = ROOT / "web/constellation/registry.json"
SOURCES = {
    "formation": "authoring/formation-f01/layout/formation.json",
    "shellPlacements": "authoring/shells-f01/placements.json",
    "tripo": "authoring/shells-f01/tripo-originals.csv",
    "atlas": "web/fixtures/bull-atlas.v1.json",
    "metadata": "web/fixtures/atlas-metadata.v1.json",
    "assetMap": "authoring/blueprint-assets.v1.json",
    "workflow": "authoring/world-checkpoint-v1/workflow/records.json",
}
SHA256 = re.compile(r"[a-f0-9]{64}")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def index(records, key):
    result = {}
    for record in records:
        identifier = record[key]
        require(identifier not in result, f"duplicate {key}: {identifier}")
        result[identifier] = record
    return result


def load(name):
    return json.loads((ROOT / SOURCES[name]).read_bytes())


def file_hash(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def same_ids(expected, actual, name):
    missing = sorted(expected - actual)
    extra = sorted(actual - expected)
    require(not missing and not extra, f"{name} identity mismatch: missing {missing}, extra {extra}")


def build_definitions(room_ids):
    atlas, metadata, asset_map = load("atlas"), load("metadata"), load("assetMap")
    atlas_rooms = index(atlas["rooms"], "id")
    details = index(metadata["blueprints"], "id")
    assets = index(asset_map["blueprints"], "blueprintId")
    native = index(atlas["native_targets"], "id")
    topics = index(metadata["topics"], "id")
    districts = index(metadata["districts"], "id")
    blueprints = set(atlas_rooms)
    same_ids(blueprints, set(details), "atlas metadata")
    same_ids(blueprints, set(assets), "blueprint asset map")
    require(len(blueprints) == 100 and len(native) == 8, "unexpected atlas cohort")
    require(blueprints.isdisjoint(native), "native target is also a blueprint")
    same_ids(room_ids, blueprints | set(native) | set(index(asset_map["additionalHeroProposals"], "label")),
             "atlas and original room roster")
    require(len(set(r["room_id"] for r in native.values())) == len(native), "duplicate native room identity")

    definitions, edges = {}, []
    incoming, outgoing = defaultdict(list), defaultdict(list)
    for n, (room, definition) in enumerate(atlas_rooms.items()):
        info, authored = details[room], assets[room]
        require(authored["id"] == f"blueprint:{room}" and authored["definitionHash"] == definition["definition_hash"],
                f"{room} blueprint identity")
        require(authored["sourcePointer"] == f"/rooms/{n}", f"{room} atlas source pointer")
        topic = topics[info["topicId"]]
        require(topic["districtId"] == info["districtId"], f"{room} topic/district")
        role_map = index(info["residents"], "id")
        flow = index(info["workflow"], "id")
        base_stages = index(definition["stages"], "id")
        same_ids(set(base_stages), set(flow), f"{room} workflow")
        stages = []
        for stage_id, stage in base_stages.items():
            step = flow[stage_id]
            role = role_map[step["roleId"]]
            require(role["kind"] == stage["contributor"], f"{room} {stage_id} contributor")
            require(all(src in base_stages for src in step.get("inputStepIds", [])), f"{room} unknown input step")
            stages.append({**stage, **step, "roleName": role["name"]})
        definitions[room] = {
            "id": room, "atlasId": authored["id"], "sourcePointer": authored["sourcePointer"],
            "definitionHash": definition["definition_hash"], "purpose": info["capability"],
            "method": info["method"], "input": definition["input"], "deliverable": definition["deliverable"],
            "acceptance": definition["acceptance"], "requirements": info["requirements"],
            "districtId": info["districtId"], "district": districts[info["districtId"]]["label"],
            "topicId": topic["id"], "topic": topic["label"], "tags": info["tags"],
            "workspaceKind": info["workspaceKind"], "declaredCapabilities": info["nativeCapabilities"],
            "stages": stages,
            "proposedFitout": {k: authored["interior"][k] for k in ("status", "workSurface", "requiredFeatures")},
        }
        asset_requests = index(authored["requests"], "id")
        require(len(asset_requests) == len(definition["exchanges"]), f"{room} request count")
        for i, exchange in enumerate(definition["exchanges"]):
            target = exchange["target"]
            require(target in blueprints or target in native, f"{room} unknown request target {target}")
            edge_id = f"request:{room}/{i + 1}"
            mapping = asset_requests[edge_id]
            typed_target = f"blueprint:{target}" if target in blueprints else f"native:{target}"
            require(mapping["sourceId"] == authored["id"] and mapping["targetId"] == typed_target
                    and mapping["request"] == exchange["request"], f"{room} request mapping differs from atlas")
            edges.append({"id": edge_id, "from": room, "to": target, "sourceId": authored["id"],
                          "targetId": typed_target, "request": exchange["request"],
                          "sourcePointer": f"/rooms/{n}/exchanges/{i}", "status": "declared-request-only"})
            outgoing[room].append(edge_id)
            incoming[target].append(edge_id)
    require(len(edges) == 101, "unexpected request count")
    return definitions, native, edges, incoming, outgoing


def collect_artifacts(room_ids, definitions, edges):
    records = index(load("workflow")["records"], "artifact_id")
    labels = {}
    for room, definition in definitions.items():
        labels[f"room/{room}/deliverable"] = (room, "deliverable", definition["deliverable"])
        for stage in definition["stages"]:
            labels[f"room/{room}/stage/{stage['id']}"] = (room, "stage-evidence", stage["action"])
    for edge in edges:
        labels[edge["id"]] = (edge["from"], "request", edge["request"])
    require(set(labels) <= set(records), "workflow is missing a declared deliverable, stage or request")
    artifacts = defaultdict(list)
    for artifact_id, record in records.items():
        owner = record["owner_room"]
        memberships = record["room_memberships"]
        require(owner in room_ids and owner in memberships and set(memberships) <= room_ids,
                f"{artifact_id} invalid membership")
        if artifact_id in labels:
            expected_owner, kind, label = labels[artifact_id]
            require(owner == expected_owner, f"{artifact_id} owner differs from atlas")
        else:
            require(owner not in definitions and artifact_id.startswith("native/") and artifact_id.endswith("/handoff-output"),
                    f"{artifact_id} unknown artifact class")
            kind = "native-handoff"
            name = record["blender_collection"]
            label = name.removeprefix(f"{owner} 01  ") if name else None
        artifacts[owner].append({
            "id": artifact_id, "kind": kind, "label": label, "carrierId": record["carrier_asset_id"],
            "geometryStatus": record["geometry_status"], "roomMemberships": memberships,
        })
    require(len(records) == 537 and set(artifacts) == room_ids, "incomplete workflow cohort")
    return artifacts



def generate():
    with (ROOT / SOURCES["tripo"]).open(newline="", encoding="utf-8") as source:
        originals = index(csv.DictReader(source), "room")
    formation = load("formation")
    layout = index([r for campus in formation["campuses"] for r in campus["rooms"]], "id")
    placements = index(load("shellPlacements")["replacements"], "id")
    rooms_by_id = set(originals)
    require(len(rooms_by_id) == 111 and len(formation["campuses"]) == 11, "unexpected formation size")
    same_ids(rooms_by_id, set(layout), "F01 sites")
    same_ids(rooms_by_id, set(placements), "installed shell placements")
    index(originals.values(), "site")
    definitions, native, edges, incoming, outgoing = build_definitions(rooms_by_id)
    artifacts = collect_artifacts(rooms_by_id, definitions, edges)
    campuses = []
    room_campus = {}
    for c in formation["campuses"]:
        campuses.append({k: c[k] for k in ("id", "name", "number", "center", "bounds", "entry", "front", "up", "right")})
        campuses[-1]["roomCount"] = len(c["rooms"])
        room_campus.update((r["id"], c) for r in c["rooms"])
    rooms = []
    for room, original in sorted(originals.items(), key=lambda item: item[1]["site"]):
        site, campus, installed = layout[room], room_campus[room], placements[room]
        require(original["site"] == site["site_id"] == installed["site_id"], f"{room} site mismatch")
        require(original["campus"] == campus["name"], f"{room} campus mismatch")
        require(SHA256.fullmatch(original["glb_sha256"]), f"{room} original digest")
        require(int(original["triangles"]) > 0 and int(original["glb_bytes"]) > 0, f"{room} original dimensions")
        blueprint = definitions.get(room)
        if blueprint:
            require(blueprint["districtId"] == campus["id"], f"{room} campus differs from atlas district")
        native_target = None if room not in native else {"id": room, "atlasId": f"native:{room}", "roomId": native[room]["room_id"]}
        rooms.append({
            "id": room, "site": site["site_id"], "campusId": campus["id"], "campus": campus["name"],
            "center": site["center"], "door": site["door"], "outward": site["outward"],
            "doorNormal": site["normal"], "slotMatrix": site["matrix"], "slotBounds": site["bounds"],
            "slotSizeM": {k: site[k] for k in ("width", "depth", "height")},
            "facet": site["facet"], "bay": site["bay"], "tier": site["tier"], "siteStatus": site["status"],
            "frontAxis": installed["front_axis"],
            "placement": {"worldFromCollection": installed["world_from_collection"],
                          "collectionOffset": installed["collection_offset"], "sillInCollection": installed["sill_in_collection"],
                          "boundsInSlot": installed["bounds_in_slot"], "librarySha256": installed["library_sha256"]},
            "tripo": {"sha256": original["glb_sha256"], "bytes": int(original["glb_bytes"]),
                      "triangles": int(original["triangles"])},
            "blueprint": blueprint, "nativeTarget": native_target, "artifacts": artifacts[room],
            "incoming": incoming[room], "outgoing": outgoing[room],
        })
    return {
        "format": "spawn-observatory.constellation-registry/v1", "revision": formation["revision"],
        "coordinateSystem": formation["units"], "matrixOrder": "Blender row-major, applied to column vectors",
        "geometryFields": {"center": "Registered F01 slot center in world metres",
                           "slotSizeM": "Published formation slot envelope in metres",
                           "placement": "Registration of the derived Blender shell collection in Blender coordinates. Use placements.json for the original GLB transform.",
                           "tripo": "Original delivered GLB bytes, source triangle count and SHA-256",
                           "frontAxis": "Registered local Blender shell front axis"},
        "evidence": {
            "formation": "Published F01 placement records identify proposed sites and their slot envelopes.",
            "originals": "Original GLB digests, byte sizes and source triangle counts come from the Tripo delivery register.",
            "blueprints": "The public atlas declares intended work, stage evidence, requests and native targets.",
            "requests": "A declared request describes what one room may ask of another. Fulfilment and live traffic are unobserved.",
            "artifacts": "These authored workflow records identify intended outputs and carrier designs. Their physical presence in the original GLB is unverified.",
        },
        "sources": {name: {"path": path, "sha256": file_hash(ROOT / path)} for name, path in SOURCES.items()},
        "counts": {"rooms": len(rooms), "campuses": len(campuses), "blueprints": len(definitions),
                   "nativeTargets": len(native), "otherRooms": len(rooms) - len(definitions) - len(native),
                   "requests": len(edges), "stages": sum(len(d["stages"]) for d in definitions.values()),
                   "artifacts": sum(len(items) for items in artifacts.values())},
        "campuses": campuses, "rooms": rooms, "edges": edges,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Return a nonzero status for stale or missing output")
    args = parser.parse_args()
    registry = generate()
    encoded = (json.dumps(registry, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")
    if args.check:
        if not DESTINATION.exists() or DESTINATION.read_bytes() != encoded:
            parser.exit(1, "Constellation registry is missing or stale. Regenerate it with this script.\n")
    else:
        DESTINATION.parent.mkdir(parents=True, exist_ok=True)
        DESTINATION.write_bytes(encoded)
    print(registry["counts"])


if __name__ == "__main__":
    main()

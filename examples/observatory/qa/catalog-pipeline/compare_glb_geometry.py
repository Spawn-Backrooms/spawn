#!/usr/bin/env python3
"""Explain byte differences between already-validated static catalog builds.

Evidence helper only: this is not a replacement for check-catalog-assets.mjs,
does not authorize promotion, and does not assess rendered or visual fidelity.
"""

from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import struct
import sys


FORMATS = {5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2),
           5123: ("H", 2), 5125: ("I", 4), 5126: ("f", 4)}
WIDTHS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
MEASUREMENTS = ("triangles", "triangleBudget", "bounds", "meshNodes", "meshCleanup")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def identity(data):
    return {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def local_read(directory, relative):
    path = Path(relative)
    require(not path.is_absolute() and path.parts and
            all(part not in (".", "..") for part in path.parts), "Unsafe catalog path")
    cursor = directory
    for part in path.parts:
        cursor /= part
        require(not cursor.is_symlink(), "Symlink comparison input")
    return cursor.read_bytes()


def parse_glb(data):
    require(len(data) >= 28 and struct.unpack_from("<III", data) ==
            (0x46546C67, 2, len(data)), "Invalid GLB header")
    size, kind = struct.unpack_from("<II", data, 12)
    require(kind == 0x4E4F534A and size % 4 == 0 and 28 + size <= len(data), "Invalid GLB JSON chunk")
    raw = data[20:20 + size]
    gltf = json.loads(raw)
    length, kind = struct.unpack_from("<II", data, 20 + size)
    require(kind == 0x004E4942 and 28 + size + length == len(data), "Invalid GLB BIN chunk")
    require(len(gltf["buffers"]) == 1 and "uri" not in gltf["buffers"][0], "Expected one embedded buffer")
    require(not gltf.get("animations") and not gltf.get("skins"), "Static geometry only")
    return gltf, data[28 + size:], raw


def accessor(gltf, binary, index):
    item = gltf["accessors"][index]
    require(not item.get("sparse") and not item.get("extensions"), "Unsupported accessor")
    view = gltf["bufferViews"][item["bufferView"]]
    require(view["buffer"] == 0 and not view.get("extensions"), "Unsupported buffer view")
    fmt, size = FORMATS[item["componentType"]]
    width = WIDTHS[item["type"]]
    offset = view.get("byteOffset", 0) + item.get("byteOffset", 0)
    stride = view.get("byteStride", size * width)
    count = item["count"]
    require(count > 0 and stride >= size * width and
            offset + (count - 1) * stride + size * width <= len(binary), "Accessor range")
    raw = [binary[offset + row * stride:offset + row * stride + size * width] for row in range(count)]
    values = [struct.unpack("<" + fmt * width, row) for row in raw]
    descriptor = {key: item.get(key) for key in ("componentType", "type", "count", "normalized")}
    return raw, values, descriptor


def oriented_triangles(values):
    require(len(values) % 3 == 0 and all(len(value) == 1 for value in values), "Triangle index shape")
    triangles = [tuple(value[0] for value in values[row:row + 3]) for row in range(0, len(values), 3)]
    # Only cyclic rotation is allowed. Sorting each triangle would discard winding.
    return Counter(min(triangle, triangle[1:] + triangle[:1], triangle[2:] + triangle[:2])
                   for triangle in triangles)


def compare_payloads(rebuilt, baseline):
    gltf, binary, raw_json = parse_glb(rebuilt)
    old, old_binary, old_json = parse_glb(baseline)
    require([mesh.get("name") for mesh in gltf["meshes"]] ==
            [mesh.get("name") for mesh in old["meshes"]], "Mesh identities are not directly comparable")
    changed = []
    attributes_equal = True
    primitive_metadata_equal = True
    triangle_sets_equal = True
    for mesh_index, (mesh, previous) in enumerate(zip(gltf["meshes"], old["meshes"])):
        require(len(mesh["primitives"]) == len(previous["primitives"]), "Primitive counts are not directly comparable")
        primitive_metadata_equal &= {k: v for k, v in mesh.items() if k != "primitives"} == {
            k: v for k, v in previous.items() if k != "primitives"}
        for primitive_index, (primitive, old_primitive) in enumerate(zip(mesh["primitives"], previous["primitives"])):
            require(primitive.get("mode", 4) == old_primitive.get("mode", 4) == 4, "Triangle primitives required")
            require(set(primitive["attributes"]) == set(old_primitive["attributes"]), "Attribute semantics differ")
            primitive_metadata_equal &= {k: v for k, v in primitive.items() if k not in ("attributes", "indices")} == {
                k: v for k, v in old_primitive.items() if k not in ("attributes", "indices")}
            for semantic, index in primitive["attributes"].items():
                data, _, descriptor = accessor(gltf, binary, index)
                old_data, _, old_descriptor = accessor(old, old_binary, old_primitive["attributes"][semantic])
                attributes_equal &= data == old_data and descriptor == old_descriptor
            data, values, descriptor = accessor(gltf, binary, primitive["indices"])
            old_data, old_values, old_descriptor = accessor(old, old_binary, old_primitive["indices"])
            require(descriptor["componentType"] in (5121, 5123, 5125) and
                    old_descriptor["componentType"] in (5121, 5123, 5125), "Unsigned indices required")
            triangles, old_triangles = oriented_triangles(values), oriented_triangles(old_values)
            triangle_sets_equal &= triangles == old_triangles
            if data != old_data or descriptor != old_descriptor:
                changed.append({
                    "mesh": mesh["name"], "primitive": primitive_index,
                    "nodes": [node.get("name") for node in gltf["nodes"] if node.get("mesh") == mesh_index],
                    "rebuiltIndexAccessor": primitive["indices"], "baselineIndexAccessor": old_primitive["indices"],
                    "rebuiltIndexCount": len(values), "baselineIndexCount": len(old_values),
                    "changedIndexValuesAtSameOffset": sum(a != b for a, b in zip(values, old_values)) + abs(len(values) - len(old_values)),
                    "orientedTriangleMultisetEqual": triangles == old_triangles,
                    "rebuiltOnlyTriangles": sum((triangles - old_triangles).values()),
                    "baselineOnlyTriangles": sum((old_triangles - triangles).values()),
                })
    layout_keys = {"buffers", "bufferViews", "accessors", "meshes"}
    metadata_equal = {k: v for k, v in gltf.items() if k not in layout_keys} == {
        k: v for k, v in old.items() if k not in layout_keys}
    return {
        "jsonBytesEqual": raw_json == old_json,
        "jsonBytes": {"rebuilt": len(raw_json), "baseline": len(old_json)},
        "binBytes": {"rebuilt": len(binary), "baseline": len(old_binary)},
        "accessorCounts": {"rebuilt": len(gltf["accessors"]), "baseline": len(old["accessors"])},
        "nodesAndTransformsEqual": gltf.get("nodes") == old.get("nodes"),
        "materialsAndOrderEqual": gltf.get("materials") == old.get("materials"),
        "scenesEqual": gltf.get("scenes") == old.get("scenes"),
        "nonBufferMetadataEqual": metadata_equal,
        "primitiveMetadataEqual": primitive_metadata_equal,
        "allVertexAttributeBytesAndDescriptorsEqual": attributes_equal,
        "allOrientedTriangleMultisetsEqual": triangle_sets_equal,
        "equivalentUnderIndexReordering": metadata_equal and primitive_metadata_equal and attributes_equal and triangle_sets_equal,
        "changedPrimitiveIndices": changed,
    }


def compare_catalogs(baseline_dir, rebuilt_dir):
    old_bytes = local_read(baseline_dir, "catalog.json")
    new_bytes = local_read(rebuilt_dir, "catalog.json")
    old_catalog, catalog = json.loads(old_bytes), json.loads(new_bytes)
    old_assets = {asset["sourceAssetId"]: asset for asset in old_catalog["assets"]}
    require(len(old_assets) == len(old_catalog["assets"]) == len(catalog["assets"]) == 40 and
            set(old_assets) == {asset["sourceAssetId"] for asset in catalog["assets"]}, "Exact 40-candidate scopes required")
    identical, different = [], []
    all_anchors_equal = True
    for asset in catalog["assets"]:
        previous = old_assets[asset["sourceAssetId"]]
        all_anchors_equal &= asset["anchors"] == previous["anchors"]
        require([lod["level"] for lod in asset["lods"]] ==
                [lod["level"] for lod in previous["lods"]] == [0, 1, 2], "Exact LOD sets required")
        for lod, old_lod in zip(asset["lods"], previous["lods"]):
            require(lod["path"] == old_lod["path"], "LOD paths differ")
            rebuilt = local_read(rebuilt_dir, lod["path"])
            baseline = local_read(baseline_dir, old_lod["path"])
            require(identity(rebuilt) == {k: lod[k] for k in ("bytes", "sha256")}, "Rebuilt file digest mismatch")
            require(identity(baseline) == {k: old_lod[k] for k in ("bytes", "sha256")}, "Baseline file digest mismatch")
            if rebuilt == baseline:
                identical.append({"path": lod["path"], **identity(rebuilt)})
                continue
            comparison = compare_payloads(rebuilt, baseline)
            different.append({
                "path": lod["path"], "rebuilt": identity(rebuilt), "baseline": identity(baseline),
                "anchorsEqual": asset["anchors"] == previous["anchors"],
                "manifestMeasuredFieldsEqual": all(lod[key] == old_lod[key] for key in MEASUREMENTS),
                "measurements": {key: lod[key] for key in MEASUREMENTS}, **comparison,
            })
    equivalent = all_anchors_equal and all(item["equivalentUnderIndexReordering"] and
                                         item["manifestMeasuredFieldsEqual"] for item in different)
    return {
        "format": "spawn-catalog-byte-difference-inspection/v1", "status": "COMPLETE",
        "scope": "Evidence comparison of already-validated exports; not a production validator, publication gate, render-parity test or visual acceptance.",
        "method": "Match mesh/primitive/semantic identities. Compare exact attribute payload bytes and descriptors. Compare indices separately; canonicalize each triangle by cyclic rotation only, preserving winding, and compare multisets with multiplicity. No tolerance or position rounding.",
        "toolchain": {"python": sys.version.split()[0]},
        "methodSource": {"path": "qa/catalog-pipeline/compare_glb_geometry.py", **identity(Path(__file__).read_bytes())},
        "baselineDirectory": str(baseline_dir), "rebuiltDirectory": str(rebuilt_dir),
        "catalogManifests": {"baseline": identity(old_bytes), "rebuilt": identity(new_bytes)},
        "byteIdenticalModels": len(identical), "differentModels": len(different),
        "allCatalogAnchorsEqual": all_anchors_equal,
        "equivalentUnderIndexReordering": equivalent,
        "byteIdenticalFiles": identical, "differentFiles": different,
        "limitations": [
            "Equivalent examined triangle geometry does not make the differing GLBs byte-identical.",
            "Triangle order can matter to rendering; no browser or visual parity is established.",
            "This comparison does not identify the implementation-level cause of exporter ordering differences.",
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--rebuilt", type=Path, required=True)
    args = parser.parse_args()
    try:
        report = compare_catalogs(args.baseline.resolve(), args.rebuilt.resolve())
        print(json.dumps(report, indent=2))
        return 0 if report["equivalentUnderIndexReordering"] else 1
    except (OSError, KeyError, ValueError, TypeError, struct.error) as error:
        print(json.dumps({"status": "FAIL", "error": str(error)}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())

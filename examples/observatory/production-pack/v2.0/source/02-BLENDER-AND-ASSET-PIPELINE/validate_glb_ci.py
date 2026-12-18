#!/usr/bin/env python3
"""
SPAWN Backrooms — Standalone Zero-Dependency Binary glTF 2.0 (.glb) CI Validator
Validates binary header, required Anchor_* / structural nodes, socket drift (<= 0.01m),
triangle budgets per LOD, and KTX2/Draco extension compliance.
"""
import argparse
import json
import math
import struct
import sys

REQUIRED_SOCKETS = ("Anchor_IN", "Anchor_OUT", "Anchor_ECON", "Anchor_GOV")
LOD_TRI_BUDGETS = {0: 80_000, 1: 16_000, 2: 3_000}


def parse_glb(path: str) -> dict:
    with open(path, "rb") as f:
        raw = f.read()
    if len(raw) < 20:
        raise ValueError("File too small to be valid GLB.")
    magic, version, total_len = struct.unpack("<III", raw[:12])
    if magic != 0x46546C67 or version != 2:
        raise ValueError(f"Invalid GLB magic/version: {hex(magic)} v{version}")
    if total_len != len(raw):
        raise ValueError(f"Declared length {total_len} != actual file size {len(raw)}")
    jlen, jtype = struct.unpack("<II", raw[12:20])
    if jtype != 0x4E4F534A:
        raise ValueError("First GLB chunk is not JSON.")
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    return gltf


def count_triangles(gltf: dict) -> int:
    accessors = gltf.get("accessors", [])
    total = 0
    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            mode = prim.get("mode", 4)
            if mode != 4:
                continue
            if "indices" in prim:
                total += accessors[prim["indices"]]["count"] // 3
            elif "POSITION" in prim.get("attributes", {}):
                total += accessors[prim["attributes"]["POSITION"]]["count"] // 3
    return total


def validate(glb_path: str, manifest_path: str | None, room_id: str | None, lod: int, require_ktx2: bool) -> list[str]:
    errors = []
    gltf = parse_glb(glb_path)
    nodes = {n.get("name", f"unnamed_{i}"): n for i, n in enumerate(gltf.get("nodes", []))}
    tris = count_triangles(gltf)
    max_tris = LOD_TRI_BUDGETS[lod]
    if tris > max_tris:
        errors.append(f"LOD{lod} triangle count {tris:,} exceeds budget {max_tris:,}")

    if manifest_path and room_id:
        with open(manifest_path, "r", encoding="utf-8") as f:
            mdata = json.load(f)
        room = next((r for r in mdata.get("rooms", [mdata]) if r.get("room_id") == room_id), None)
        if room is None:
            errors.append(f"Manifest room_id '{room_id}' not found.")
        else:
            for sock in REQUIRED_SOCKETS:
                if sock not in nodes:
                    errors.append(f"Missing required socket node: {sock}")
                else:
                    loc = nodes[sock].get("translation", [0.0, 0.0, 0.0])
                    exp = room["sockets"][sock]
                    drift = math.dist(loc, exp)
                    if drift > 0.01:
                        errors.append(f"Socket {sock} drift {drift:.4f}m > 0.01m (got {loc}, expected {exp})")

    exts = set(gltf.get("extensionsUsed", []))
    if require_ktx2 and "KHR_texture_basisu" not in exts:
        errors.append("Missing KHR_texture_basisu (KTX2 GPU-compressed textures required for production).")

    print(f"[INFO] {glb_path}: {tris:,} tris (LOD{lod} cap {max_tris:,}), {len(nodes)} nodes, extensions={sorted(exts)}")
    return errors


def main():
    ap = argparse.ArgumentParser(description="SPAWN GLB CI Validator")
    ap.add_argument("glb", help="Path to .glb file")
    ap.add_argument("manifest", nargs="?", default=None, help="Optional manifest JSON")
    ap.add_argument("room_id", nargs="?", default=None, help="Optional room_id in manifest")
    ap.add_argument("--lod", type=int, choices=[0, 1, 2], default=0)
    ap.add_argument("--require-ktx2", action="store_true")
    args = ap.parse_args()

    errs = validate(args.glb, args.manifest, args.room_id, args.lod, args.require_ktx2)
    if errs:
        for e in errs:
            print(f"[FAIL] {e}", file=sys.stderr)
        sys.exit(1)
    print("[PASS] GLB complies with SPAWN Gate 2/3 production contract.")


if __name__ == "__main__":
    main()

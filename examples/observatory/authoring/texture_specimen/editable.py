# Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
"""Blender 4.3.2 editable inspection copy, not a replacement geometry exporter."""
import argparse
import hashlib
import json
from pathlib import Path
import sys

import bpy

parser = argparse.ArgumentParser()
parser.add_argument("--payload", type=Path)
parser.add_argument("--out", type=Path, required=True)
parser.add_argument("--verify", action="store_true")
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
if bpy.app.version_string != "4.3.2":
    raise RuntimeError("Expected Blender 4.3.2")

if args.verify:
    manifest = json.loads(bpy.data.texts["specimen.json"].as_string())
    sources = {Path(texture["png"]["uri"]).name: texture for texture in manifest["textures"]}
    images = [{"name": im.name, "width": im.size[0], "height": im.size[1], "colorSpace": im.colorspace_settings.name,
               "packed": bool(im.packed_file), "packedBytes": len(im.packed_file.data) if im.packed_file else 0,
               "packedSha256": hashlib.sha256(im.packed_file.data).hexdigest() if im.packed_file else None}
              for im in bpy.data.images if im.source == "FILE"]
    materials = [{"name": m.name, "nodes": len(m.node_tree.nodes) if m.node_tree else 0,
                  "images": sorted(n.image.name for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image)}
                 for m in bpy.data.materials if m.node_tree]
    if len(images) != 14 or any(not i["packed"] or (i["width"], i["height"]) != (256, 256) for i in images):
        raise RuntimeError("The reopened editable source must retain all fourteen packed 256-square images")
    if {image["name"] for image in images} != set(sources):
        raise RuntimeError("The editable source must retain exactly the declared PNG identities")
    for image in images:
        source = sources[image["name"]]
        if image["colorSpace"] != ("sRGB" if source["colorSpace"] == "srgb" else "Non-Color"):
            raise RuntimeError(f"Incorrect editable image color space: {image['name']}")
        if image["packedBytes"] != source["png"]["bytes"] or image["packedSha256"] != source["png"]["sha256"]:
            raise RuntimeError(f"Packed image differs from exported PNG master: {image['name']}")
    if len([m for m in materials if m["images"]]) != 5:
        raise RuntimeError("The reopened editable source must contain five textured material bindings")
    args.out.write_text(json.dumps({"format": "observatory-texture-editable/v1", "status": "PASS", "blender": bpy.app.version_string,
                                    "method": "Separate Blender process reopened the saved .blend; packed images and material nodes inspected",
                                    "images": images, "materials": materials, "objects": len(bpy.data.objects)}, indent=2) + "\n")
else:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.gltf(filepath=str(args.payload / "png-lod0.glb"))
    # The imported material graph exposes the full-color, normal, packed ORM and
    # emissive images separately. Packing makes the editable copy self-contained.
    for image in bpy.data.images:
        if image.source == "FILE":
            image.pack()
    for text_path in ("recipe.json", "build.py"):
        bpy.data.texts.load(str(Path(__file__).parent / text_path))
    bpy.data.texts.load(str(args.payload / "specimen.json"))
    bpy.context.scene["qualification_status"] = "isolated candidate; productionApproved=false; installed=false"
    bpy.context.scene["source_asset_id"] = "backroom_01_workshop"
    bpy.context.scene["source_geometry_policy"] = "The shipped GLBs copy the original BIN exactly; this editable import is not used to re-export geometry"
    bpy.ops.wm.save_as_mainfile(filepath=str(args.out), compress=True)

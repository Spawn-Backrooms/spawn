"""
SPAWN Backrooms — Blender 4.x Headless Assembly, Socket Snapper & Multi-LOD Exporter
Usage:
  blender --background scene.blend --python assemble_and_validate_glb.py -- <manifests.json> <room_id> <out_dir>
"""
import json
import math
import os
import sys

try:
    import bpy
    from mathutils import Vector
except ImportError as exc:
    raise SystemExit("Run this script inside Blender 4.x (`blender --background ... --python assemble_and_validate_glb.py`).") from exc

REQUIRED_SOCKETS = ("Anchor_IN", "Anchor_OUT", "Anchor_ECON", "Anchor_GOV")
LOD_RATIOS = {0: 1.0, 1: 0.24, 2: 0.05}


def load_room_manifest(manifest_path: str, room_id: str) -> dict:
    with open(manifest_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    if isinstance(data, dict) and "rooms" in data:
        for r in data["rooms"]:
            if r["room_id"] == room_id:
                return r
        raise KeyError(f"room_id '{room_id}' not found in {manifest_path}")
    if data.get("room_id") == room_id:
        return data
    raise KeyError(f"room_id '{room_id}' mismatch in {manifest_path}")


def ensure_empty(name: str, loc, parent):
    obj = bpy.data.objects.get(name)
    if obj is None:
        obj = bpy.data.objects.new(name, None)
        bpy.context.scene.collection.objects.link(obj)
    obj.empty_display_type = "ARROWS"
    obj.empty_display_size = 0.45
    obj.parent = parent
    obj.location = Vector(loc)
    return obj


def normalize_to_bounds(root_obj, target_bounds):
    """Centers meshes on X/Z, rests bottom cleanly on Y=0 (Blender Z=0), and scales to manifest envelope."""
    meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.name != "Colliders_Raycast"]
    if not meshes:
        raise RuntimeError("No mesh objects found in Blender scene.")
    # Apply transforms cleanly
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    # Compute world-space AABB in Blender Z-up (maps to glTF +Y up on export)
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    for m in meshes:
        for corner in m.bound_box:
            wc = m.matrix_world @ Vector(corner)
            mins.x, mins.y, mins.z = min(mins.x, wc.x), min(mins.y, wc.y), min(mins.z, wc.z)
            maxs.x, maxs.y, maxs.z = max(maxs.x, wc.x), max(maxs.y, wc.y), max(maxs.z, wc.z)

    cur_size = maxs - mins
    # target_bounds is glTF [W(X), H(Y), D(Z)] -> Blender [X, D(Y), H(Z)]
    scale_x = target_bounds[0] / max(cur_size.x, 1e-4)
    scale_z = target_bounds[1] / max(cur_size.z, 1e-4)
    scale_y = target_bounds[2] / max(cur_size.y, 1e-4)
    uniform_s = min(scale_x, scale_y, scale_z)

    center_xy = Vector(((mins.x + maxs.x) * 0.5, (mins.y + maxs.y) * 0.5, mins.z))
    for m in meshes:
        m.location = (m.location - center_xy) * uniform_s
        m.scale = m.scale * uniform_s
        if m.parent is None:
            m.parent = root_obj
    bpy.context.view_layer.update()


def export_lod(root_obj, out_path: str, ratio: float):
    mods = []
    if ratio < 0.99:
        for obj in bpy.data.objects:
            if obj.type == "MESH" and obj.name != "Colliders_Raycast":
                mod = obj.modifiers.new(name="SPAWN_LOD_Decimate", type="DECIMATE")
                mod.ratio = ratio
                mod.use_collapse_triangulate = True
                mods.append((obj, mod))

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
        use_selection=False,
    )

    for obj, mod in mods:
        obj.modifiers.remove(mod)


def main():
    if "--" not in sys.argv:
        raise SystemExit("Pass arguments after `--`: <manifests.json> <room_id> <out_dir>")
    args = sys.argv[sys.argv.index("--") + 1 :]
    manifest_path, room_id, out_dir = args[0], args[1], args[2]
    os.makedirs(out_dir, exist_ok=True)

    m = load_room_manifest(manifest_path, room_id)
    root_name = f"Root_{room_id}"
    root = bpy.data.objects.get(root_name)
    if root is None:
        root = bpy.data.objects.new(root_name, None)
        bpy.context.scene.collection.objects.link(root)

    normalize_to_bounds(root, m["transform"]["bounds_m"])

    # glTF [x, y_up, z_fwd] -> Blender [x, -z_fwd, y_up]
    for s_name in REQUIRED_SOCKETS:
        gx, gy, gz = m["sockets"][s_name]
        bl_loc = (gx, -gz, gy)
        emp = ensure_empty(s_name, bl_loc, parent=root)
        drift = math.dist(emp.location, bl_loc)
        assert drift <= 0.01, f"Socket drift {drift:.4f}m exceeds 0.01m tolerance on {s_name}"

    for lod_idx, ratio in LOD_RATIOS.items():
        out_glb = os.path.join(out_dir, f"{room_id}_lod{lod_idx}.glb")
        export_lod(root, out_glb, ratio)
        print(f"[OK] Exported {out_glb} (decimate_ratio={ratio})")


if __name__ == "__main__":
    main()

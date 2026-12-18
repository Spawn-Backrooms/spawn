#!/usr/bin/env python3
"""Open an authored Blender file and measure its actual retained source port frames.

Example: blender -b family.blend --python-exit-code 1 --python inspect_editable.py -- source-bindings.json backroom_07_acoustic output.json
"""
import bpy
from mathutils import Matrix, Quaternion, Vector
import hashlib
import json
from pathlib import Path
import sys

source, family, output = sys.argv[sys.argv.index("--")+1:]
f = json.loads(Path(source).read_text())["families"][family]
# Convert from glTF right-handed Y-up to Blender right-handed Z-up.
coords = Matrix(((1,0,0), (0,0,-1), (0,1,0)))
root = bpy.data.objects.get(f["rootNode"])
if root is None:
    raise ValueError("Missing exact root: " + f["rootNode"])
root_m = root.matrix_world
if any(abs(root_m[i][j] - (1 if i == j else 0)) > 1e-6 for i in range(4) for j in range(4)):
    raise ValueError("Root must retain its origin, right-handed orientation and unit scale")
if abs(bpy.context.scene.unit_settings.scale_length - 1) > 1e-6:
    raise ValueError("Scene scale changes source metres")
result = {"family": family,"root":root.name,"blender":bpy.app.version_string,
          "sourceSHA256":hashlib.sha256(Path(source).read_bytes()).hexdigest(),
          "fileSHA256":hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest(),"ports":{}}
for frame in f["portFramesGltf"]:
    name = frame["name"]
    p = bpy.data.objects.get(name)
    if p is None:
        raise ValueError("Missing exact port " + name)
    t = root_m.inverted_safe() @ p.matrix_world
    position = coords @ Vector(frame["position"])
    x,y,z,w = frame["rotation"]
    rotation = coords @ Quaternion((w,x,y,z)).to_matrix() @ coords.transposed()
    position_error = (t.translation - position).length
    transform_error = max(abs(t[i][j]-rotation[i][j]) for i in range(3) for j in range(3))
    if max(position_error,transform_error)>1e-5:
        raise ValueError(f"{name}: source frame mismatch {position_error=}, {transform_error=}")
    result["ports"][name] = {"blenderMetres":list(t.translation),"maxTransformError":transform_error,"positionErrorMetres":position_error}
if len([o for o in bpy.context.scene.objects if o.type=="MESH"]) < 12:
    raise ValueError("Editable scene lacks architectural and work-surface geometry")
result["meshObjects"] = len([o for o in bpy.context.scene.objects if o.type=="MESH"])
Path(output).write_text(json.dumps(result,indent=2)+"\n")
print("VERIFIED_EDITABLE_PORTS",family,len(result["ports"]))

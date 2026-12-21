"""Render preview_front.png and preview_3q.png for a set of GLBs with Cycles.

usage: python preview.py OUT_DIR LAYOUT_JSON
LAYOUT_JSON: [{"glb": path, "at": [x, y, z], "yaw": deg, "wall": bool}, ...]
in glTF coordinates (Y up, +Z toward the camera). A wall is drawn at the
lowest z any wall-mounted prop touches.
"""
import sys, json, math, os
import bpy
from mathutils import Vector, Euler

out, layout = sys.argv[1], json.loads(open(sys.argv[2]).read())
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

def gl(x, y, z):  # glTF -> Blender
    return Vector((x, -z, y))

objs = []
for item in layout:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=item["glb"])
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.parent is None:
            o.location = gl(*item["at"])
            o.rotation_euler = Euler((0, 0, math.radians(item.get("yaw", 0))))
    objs += [o for o in new if o.type == "MESH"]

bpy.context.view_layer.update()
pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
lo = Vector([min(p[i] for p in pts) for i in range(3)])
hi = Vector([max(p[i] for p in pts) for i in range(3)])
ctr = (lo + hi) / 2
wall_y = hi.y  # back of the props (glTF -Z is Blender +Y)

def mat(name, col, rough):
    m = bpy.data.materials.new(name)
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*col, 1)
    p.inputs["Roughness"].default_value = rough
    return m

bpy.ops.mesh.primitive_plane_add(size=30, location=(ctr.x, ctr.y, 0))
bpy.context.active_object.data.materials.append(mat("floor", (0.035, 0.037, 0.036), 0.6))
bpy.ops.mesh.primitive_plane_add(size=30, location=(ctr.x, wall_y + 0.001, 0), rotation=(math.pi / 2, 0, 0))
bpy.context.active_object.data.materials.append(mat("wall", (0.03, 0.032, 0.031), 0.8))

world = bpy.data.worlds.new("w")
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.012, 0.013, 0.013, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
sc.world = world

def area(loc, energy, size, target):
    bpy.ops.object.light_add(type="AREA", location=loc)
    l = bpy.context.active_object
    l.data.energy = energy
    l.data.size = size
    l.rotation_euler = (target - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

span = max(hi.x - lo.x, hi.z - lo.z)
area((ctr.x - span, ctr.y - span * 1.4, hi.z + 1.2), 260 * span, span * 1.2, ctr)
area((ctr.x + span * 1.2, ctr.y - span * 0.6, hi.z + 0.4), 90 * span, span, ctr)

sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 64
sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = 1280, 800
sc.render.image_settings.file_format = "PNG"
sc.view_settings.view_transform = "AgX"

bpy.ops.object.camera_add()
cam = bpy.context.active_object
sc.camera = cam
cam.data.lens = 50

def shoot(name, yaw_deg, pitch_deg):
    fov = cam.data.angle_x
    aspect = sc.render.resolution_y / sc.render.resolution_x
    w = hi.x - lo.x
    h = hi.z - lo.z
    need = max(w, h / aspect) * 1.2
    dist = need / 2 / math.tan(fov / 2) + (hi.y - lo.y)
    yaw, pitch = math.radians(yaw_deg), math.radians(pitch_deg)
    d = Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
    cam.location = ctr + d * dist
    cam.rotation_euler = (ctr - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = os.path.join(out, name)
    bpy.ops.render.render(write_still=True)

shoot("preview_front.png", 0, 6)
shoot("preview_3q.png", 35, 18)
print("PREVIEWS", out)

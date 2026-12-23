"""Render preview_front.png and preview_3q.png for the NIGHTSHIFT-22 proposal.

Both previews are rendered from the exported GLB files in the proposal folder
(re-imported here), not from the source scene, with each model's +Z front
facing the camera in the front view.

  preview_front.png  straight-on view of the pack in a row on a studio floor:
                     ops desk, workbench, handoff shelf, with the pendant lamp
                     hung above the bench and the room shell standing behind.
  preview_3q.png     three-quarter cutaway of the room shell with the four
                     part models at their room positions (build/layout.json),
                     ceiling and the two camera-side walls removed.

usage (from the proposal folder):
  blender --background --python build/preview.py
"""
import bpy, bmesh, json, math, os
from mathutils import Vector, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
PROP = os.path.dirname(HERE)
layout = json.load(open(os.path.join(HERE, "layout.json")))

def gl(x, y, z):  # glTF -> Blender
    return Vector((x, -z, y))

def lin(hexcol):
    return tuple((int(hexcol[k:k + 2], 16) / 255.0) ** 2.2 for k in (1, 3, 5))

def setup(bg_col, bg_strength):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    world = bpy.data.worlds.new("w")
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*bg_col, 1)
    bg.inputs["Strength"].default_value = bg_strength
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 64
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 1280, 800
    sc.render.image_settings.file_format = "PNG"
    sc.view_settings.view_transform = "AgX"
    return sc

def place(glb, at, yaw):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(PROP, glb))
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.parent is None:
            o.location = gl(*at) + o.location
            o.rotation_euler = Euler((0, 0, math.radians(yaw)))
    return [o for o in new if o.type == "MESH"]

def bounds(objs):
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    lo = Vector([min(p[i] for p in pts) for i in range(3)])
    hi = Vector([max(p[i] for p in pts) for i in range(3)])
    return lo, hi

def area(name, loc, target, energy, size, color=(1, 1, 1)):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy = energy
    ld.size = size
    ld.color = color
    o = bpy.data.objects.new(name, ld)
    o.location = Vector(loc)
    o.rotation_euler = (Vector(target) - o.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(o)
    return o

def camera(loc, target, lens):
    sc = bpy.context.scene
    cd = bpy.data.cameras.new("cam")
    cd.lens = lens
    cd.clip_end = 300
    co = bpy.data.objects.new("cam", cd)
    sc.collection.objects.link(co)
    co.location = Vector(loc)
    co.rotation_euler = (Vector(target) - co.location).to_track_quat("-Z", "Y").to_euler()
    sc.camera = co

def render(name):
    bpy.context.scene.render.filepath = os.path.join(PROP, name)
    bpy.ops.render.render(write_still=True)

def plain(name, col, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*col, 1)
    p.inputs["Roughness"].default_value = rough
    return m

# ---------------------------------------------------------------- front
sc = setup((0.05, 0.052, 0.058), 1.0)
row = [  # glTF x positions, all fronts (+Z) toward the camera
    ("ns_ops_desk.glb", -4.3, 5.2),
    ("ns_workbench.glb", 0.0, 5.2),
    ("ns_handoff_shelf.glb", 4.2, 5.2),
]
objs = []
for glb, x, z in row:
    objs += place(glb, (x, 0, z), 0)
objs += place("ns_work_lamp.glb", (0.0, 2.75, 5.2), 0)
shell = place("ns_room_shell.glb", (0.0, 0.0, -4.0), 0)

bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, 0))
bpy.context.active_object.data.materials.append(plain("floor", (0.045, 0.046, 0.05), 0.55))

area("key", (-6, -9, 7), (0, 0, 1.2), 6000, 8, (1.0, 0.9, 0.78))
area("fill", (8, -7, 4), (0, 0, 1.2), 2500, 7, (0.85, 0.9, 1.0))
area("rim", (0, 6, 8), (0, 0, 2), 3000, 8, (1.0, 0.95, 0.9))
spot = bpy.data.lights.new("bench_spot", "SPOT")
spot.color = lin("#ffbf69")
spot.energy = 480
spot.spot_size = math.radians(95)
spot.spot_blend = 0.45
so = bpy.data.objects.new("bench_spot", spot)
so.location = gl(0.0, 2.7, 5.2)
sc.collection.objects.link(so)

sc.view_settings.exposure = 0.4
lo, hi = bounds(objs + shell)
ctr = (lo + hi) / 2
camera((ctr.x, lo.y - 15.0, ctr.z + 1.4), (ctr.x, ctr.y, ctr.z - 0.2), 36.0)
render("preview_front.png")

# ---------------------------------------------------------------- 3/4
sc = setup((0.035, 0.038, 0.045), 1.0)
shell = place("ns_room_shell.glb", (0, 0, 0), 0)
for item in layout["models"]:
    if item["role"] == "part":
        place(item["glb"], item["at"], item.get("yaw", 0))

for i, (kind, x, y, z, col, intensity, rng, cone) in enumerate(layout["lights"]):
    ld = bpy.data.lights.new(f"light_{i}", "SPOT" if kind == "spot" else "POINT")
    ld.color = lin(col)
    ld.energy = intensity * (48.0 if kind == "spot" else 22.0)
    if kind == "spot":
        ld.spot_size = math.radians(cone)
        ld.spot_blend = 0.45
    lo_ = bpy.data.objects.new(f"light_{i}", ld)
    lo_.location = gl(x, y, z)
    sc.collection.objects.link(lo_)

# Cutaway: drop the ceiling, the entrance wall (+Z = Blender -Y) and the
# camera-side wall.
cam_left = True
for o in shell:
    bm = bmesh.new()
    bm.from_mesh(o.data)
    kill = []
    for f in bm.faces:
        c = o.matrix_world @ f.calc_center_median()
        if c.z > 5.0:
            kill.append(f)
        elif c.y < -6.3:
            kill.append(f)
        elif cam_left and c.x < -8.4:
            kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    bm.to_mesh(o.data)
    bm.free()

area("fill", (0, 0, 9.5), (0, 0, 0), 900, 10, (1.0, 0.93, 0.85))
sc.view_settings.exposure = 0.85
camera((-10.5, -12.0, 12.0), (0.2, -0.2, 0.6), 32.0)
render("preview_3q.png")
print("PREVIEWS written to", PROP)

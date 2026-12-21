"""Build the studio lighting pack GLBs with Blender (bpy), headless.

Blender is Z-up with every prop's front facing -Y; the glTF exporter turns
that into Y-up with the front facing +Z. Each GLB is re-centred so its origin
sits at the bottom centre of its footprint.

usage: python build_lighting.py TEXTURE_DIR OUT_DIR
"""
import sys, os, math
import bpy, bmesh
from mathutils import Vector

TEX, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)


def srgb(h, a=1.0):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return (*c, a)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def image(name):
    img = bpy.data.images.get(name) or bpy.data.images.load(os.path.join(TEX, name))
    img.colorspace_settings.name = "sRGB"
    return img


def material(name, base="#808080", metal=0.0, rough=0.5, tex=None, glow_tex=None, glow=0.0, glow_col=None):
    """Plain PBR material. With glow_tex the same PNG drives Base Color (white
    factor) and Emission Color, which is what Spawn 7 needs to draw screens."""
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    p.inputs["Base Color"].default_value = srgb(base)
    src = glow_tex or tex
    if src:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = image(src)
        nt.links.new(t.outputs["Color"], p.inputs["Base Color"])
        if glow_tex:
            nt.links.new(t.outputs["Color"], p.inputs["Emission Color"])
    elif glow_col:
        p.inputs["Emission Color"].default_value = srgb(glow_col)
    p.inputs["Emission Strength"].default_value = glow
    return m


def assign(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def shade_smooth(obj, angle=40):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    try:
        bpy.ops.object.shade_auto_smooth(angle=math.radians(angle))
    except Exception:
        bpy.ops.object.shade_smooth()
    obj.select_set(False)


def cyl(r, depth, loc, verts=32, mat=None, fill="NGON", rot=(0, 0, 0), bevel=0.0, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc,
                                        rotation=rot, end_fill_type=fill)
    o = bpy.context.active_object
    if bevel:
        mod = o.modifiers.new("bev", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
    if mat:
        assign(o, mat)
    if smooth:
        shade_smooth(o)
    return o


def box(size, loc, mat=None, bevel=0.0, segs=2):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        mod = o.modifiers.new("bev", "BEVEL")
        mod.width = bevel
        mod.segments = segs
    if mat:
        assign(o, mat)
    shade_smooth(o, 30)
    return o


def sphere(r, loc, mat=None, segs=20, rings=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=r, location=loc)
    o = bpy.context.active_object
    if mat:
        assign(o, mat)
    shade_smooth(o, 80)
    return o


def tube(points, radius, mat, res=10, bevel_res=3, cyclic=False, name="tube"):
    """Bevelled poly-bezier through `points`, converted to a UV-mapped mesh."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.resolution_u = res
    cu.bevel_depth = radius
    cu.bevel_resolution = bevel_res
    cu.use_fill_caps = True
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(len(points) - 1)
    for bp, co in zip(sp.bezier_points, points):
        bp.co = co
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    sp.use_cyclic_u = cyclic
    o = bpy.data.objects.new(name, cu)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.convert(target="MESH")
    o = bpy.context.active_object
    o.select_set(False)
    assign(o, mat)
    shade_smooth(o, 70)
    return o


def ensure_uvs(objs):
    for o in objs:
        if o.type == "MESH" and not o.data.uv_layers:
            bpy.context.view_layer.objects.active = o
            o.select_set(True)
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.uv.smart_project(angle_limit=math.radians(66))
            bpy.ops.object.mode_set(mode="OBJECT")
            o.select_set(False)


def finish(name):
    """Apply modifiers, join into one object, put the origin at the bottom
    centre of the footprint, and export a GLB with embedded PNGs."""
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for o in objs:
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        for m in list(o.modifiers):
            bpy.ops.object.modifier_apply(modifier=m.name)
        o.select_set(False)
    ensure_uvs(objs)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    xs = [v.co.x for v in o.data.vertices]
    ys = [v.co.y for v in o.data.vertices]
    zs = [v.co.z for v in o.data.vertices]
    shift = Vector(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, min(zs)))
    for v in o.data.vertices:
        v.co -= shift
    o.data.update()
    # Triangulate so the exported count matches what the validator counts.
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    tris = len(bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    path = os.path.join(OUT, name + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_yup=True,
        export_apply=True, export_image_format="AUTO", export_texcoords=True,
        export_normals=True, export_materials="EXPORT", export_cameras=False,
        export_lights=False, export_extras=False,
    )
    dims = (max(xs) - min(xs), max(zs) - min(zs), max(ys) - min(ys))
    print(f"BUILT {name} tris={tris} size_m(x,y,z)={tuple(round(d, 3) for d in dims)}")


# ------------------------------------------------------------ arc floor lamp
def floor_lamp():
    reset()
    stone = material("terrazzo", tex="terrazzo_base.png", rough=0.55)
    steel = material("brushed_steel", base="#b9bcbf", metal=1.0, rough=0.32)
    shade = material("shade_black", base="#1d1e20", metal=0.0, rough=0.62)
    warm = material("diffuser_warm", glow_tex="diffuser_warm.png", rough=0.4, glow=3.0)
    bx, sx = -0.56, 0.56
    cyl(0.17, 0.05, (bx, 0, 0.025), verts=40, mat=stone, bevel=0.008)
    cyl(0.032, 0.07, (bx, 0, 0.085), verts=20, mat=steel, bevel=0.004)
    tube([(bx, 0, 0.11), (bx, 0, 1.2), (bx + 0.25, 0, 1.86), (sx - 0.12, 0, 2.0), (sx, 0, 1.84)],
         0.0125, steel, res=14, name="arc")
    cyl(0.028, 0.06, (sx, 0, 1.82), verts=16, mat=steel)
    # Drum shade: open tube given thickness, a top cap ring, warm diffuser below.
    s = cyl(0.23, 0.22, (sx, 0, 1.69), verts=40, mat=shade, fill="NOTHING")
    sol = s.modifiers.new("thick", "SOLIDIFY")
    sol.thickness = 0.008
    cyl(0.23, 0.012, (sx, 0, 1.795), verts=40, mat=shade, bevel=0.003)
    d = cyl(0.222, 0.004, (sx, 0, 1.585), verts=40, mat=warm, smooth=False)
    # Planar UVs on the diffuser so the radial gradient sits centred.
    me = d.data
    uv = me.uv_layers.active.data
    for poly in me.polygons:
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv[li].uv = (co.x / 0.444 + 0.5, co.y / 0.444 + 0.5)
    sphere(0.055, (sx, 0, 1.66), mat=warm, segs=16, rings=10)
    finish("sh_floor_lamp_arc")


# ------------------------------------------------------------ twin wall sconce
def wall_sconce():
    reset()
    brass = material("aged_brass", base="#c4a06a", metal=1.0, rough=0.34)
    plate = material("plate_charcoal", base="#2a2c2e", metal=0.6, rough=0.45)
    glass = material("sconce_glass", glow_tex="sconce_glass.png", rough=0.2, glow=2.6)
    # Backplate sits flat on the wall (+Y in Blender, which is -Z in glTF).
    box((0.12, 0.03, 0.30), (0, 0.095, 0.18), mat=plate, bevel=0.012, segs=3)
    cyl(0.03, 0.02, (0, 0.07, 0.18), verts=24, mat=brass, rot=(math.pi / 2, 0, 0), bevel=0.003)
    for side in (-1, 1):
        x = 0.17 * side
        tube([(0, 0.07, 0.18), (0.08 * side, -0.01, 0.15), (x, -0.03, 0.10)], 0.009, brass,
             res=10, name=f"arm{side}")
        cyl(0.05, 0.035, (x, -0.03, 0.10), verts=28, mat=brass, bevel=0.004)          # cup
        cyl(0.044, 0.17, (x, -0.03, 0.2025), verts=28, mat=glass, fill="NOTHING")     # glass
        cyl(0.047, 0.012, (x, -0.03, 0.293), verts=28, mat=brass, bevel=0.003)        # cap ring
        sphere(0.008, (x, -0.03, 0.305), mat=brass, segs=10, rings=6)                 # finial
    finish("sh_wall_sconce_twin")


# ------------------------------------------------------------ neon door sign
def neon_sign():
    reset()
    acrylic = material("smoked_acrylic", tex="smoked_acrylic.png", base="#ffffff", rough=0.18)
    chrome = material("chrome", base="#d6d8da", metal=1.0, rough=0.12)
    neon = material("neon_mint", glow_tex="neon_mint.png", rough=0.3, glow=4.0)
    W, H = 1.2, 0.72
    box((W, 0.018, H), (0, 0.03, H / 2), mat=acrylic, bevel=0.01, segs=3)
    for sx in (-1, 1):
        for sz in (0, 1):
            cyl(0.016, 0.05, (sx * (W / 2 - 0.06), 0.045, 0.06 + sz * (H - 0.12)), verts=16,
                mat=chrome, rot=(math.pi / 2, 0, 0), bevel=0.003)
    yf = 0.0  # tubes float 3 cm in front of the board
    r = 0.009
    # An open doorway: two posts and a round arch, the Backrooms door.
    cx, base_z, half, post = -0.2, 0.12, 0.17, 0.30
    arch = [(cx - half, yf, base_z), (cx - half, yf, base_z + post)]
    for i in range(1, 8):
        a = math.pi - math.pi * i / 8
        arch.append((cx + half * math.cos(a), yf, base_z + post + half * math.sin(a)))
    arch += [(cx + half, yf, base_z + post), (cx + half, yf, base_z)]
    tube(arch, r, neon, res=8, name="door")
    tube([(cx - 0.3, yf, 0.09), (cx + 0.3, yf, 0.09)], r, neon, res=2, name="floor")
    # Three stepped bars to the right: rooms leading on.
    for i, (z, ln) in enumerate(((0.46, 0.28), (0.34, 0.2), (0.22, 0.12))):
        tube([(0.18, yf, z), (0.18 + ln, yf, z)], r, neon, res=2, name=f"bar{i}")
    # The live dot.
    pts = [(0.43 + 0.04 * math.cos(a), yf, 0.58 + 0.04 * math.sin(a))
           for a in [i * math.pi / 4 for i in range(8)]]
    tube(pts, r, neon, res=4, cyclic=True, name="dot")
    finish("sh_neon_door_sign")


floor_lamp()
wall_sconce()
neon_sign()

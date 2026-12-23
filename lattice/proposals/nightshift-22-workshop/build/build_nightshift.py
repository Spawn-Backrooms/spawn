import bpy
import bmesh
import math
import os
import json
import struct
import hashlib
import random
from mathutils import Vector, Matrix

# Paths are relative to this file: build/ sits inside the proposal folder,
# GLBs are written to the proposal folder itself.
HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.dirname(HERE)
GLB_DIR = OUT_DIR
os.makedirs(GLB_DIR, exist_ok=True)

# ---------------------------------------------------------------------------
# Procedural Texture Generators (saved as PNG, exported as WebP in GLB)
# ---------------------------------------------------------------------------
def make_image_pixels(w, h, fn):
    buf = [0.0] * (w * h * 4)
    idx = 0
    for y in range(h):
        v = y / max(1, h - 1)
        for x in range(w):
            u = x / max(1, w - 1)
            r, g, b, a = fn(u, v, x, y)
            buf[idx] = r
            buf[idx + 1] = g
            buf[idx + 2] = b
            buf[idx + 3] = a
            idx += 4
    return buf

def create_tex_image(name, w, h, fn):
    if name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[name])
    img = bpy.data.images.new(name, width=w, height=h, alpha=True)
    img.pixels.foreach_set(make_image_pixels(w, h, fn))
    img.pack()
    return img

def generate_textures():
    rng = random.Random(22)
    # 1. Dark architectural concrete
    noise_grid = [[rng.uniform(-0.025, 0.025) for _ in range(64)] for _ in range(64)]
    def concrete_fn(u, v, x, y):
        gx, gy = x % 64, y % 64
        n = noise_grid[gy][gx] + 0.012 * math.sin(u * 18.0) * math.cos(v * 14.0)
        # subtle panel seam
        seam = 0.0
        if x in (0, 1, 127, 128) or y in (0, 1, 127, 128):
            seam = -0.04
        base = max(0.06, min(0.24, 0.14 + n + seam))
        return (base * 0.96, base * 0.99, base * 1.05, 1.0)

    # 2. Oiled walnut butcher-block
    def walnut_fn(u, v, x, y):
        plank = int(v * 8)
        grain = math.sin((u * 35.0 + plank * 1.7) + 0.8 * math.sin(v * 60.0)) * 0.03
        fine = math.sin(v * 180.0 + u * 6.0) * 0.015
        seam = -0.045 if (y % 32) == 0 else 0.0
        r = max(0.05, min(0.45, 0.24 + grain + fine + seam))
        g = max(0.03, min(0.32, 0.14 + grain * 0.65 + fine * 0.6 + seam * 0.7))
        b = max(0.02, min(0.22, 0.08 + grain * 0.4 + fine * 0.4 + seam * 0.5))
        return (r, g, b, 1.0)

    # 3. Brushed dark steel
    def steel_fn(u, v, x, y):
        streak = math.sin(v * 220.0) * 0.012 + math.sin(u * 14.0) * 0.008
        base = max(0.05, min(0.25, 0.11 + streak))
        return (base * 0.95, base * 0.99, base * 1.06, 1.0)

    # 4. Ops Desk Terminal Screen (dark slate with SPAWN mint #4cffa9 & amber bars)
    def screen_fn(u, v, x, y):
        r, g, b = 0.03, 0.05, 0.055
        # Header bar
        if 0.88 < v < 0.94 and 0.04 < u < 0.96:
            r, g, b = 0.18, 0.75, 0.52
        # Left code/log lines (mint & cool grey)
        elif 0.12 < v < 0.82 and 0.06 < u < 0.54:
            row = int(v * 32)
            if (int(v * 128) % 4) in (1, 2):
                line_len = 0.18 + ((row * 37) % 30) / 100.0
                if u < 0.06 + line_len:
                    if row % 5 == 0:
                        r, g, b = 0.30, 0.95, 0.66  # SPAWN mint
                    elif row % 7 == 0:
                        r, g, b = 0.95, 0.68, 0.28  # warm amber
                    else:
                        r, g, b = 0.35, 0.48, 0.46
        # Right status waveform / telemetry box
        elif 0.20 < v < 0.80 and 0.60 < u < 0.94:
            wave = 0.50 + 0.18 * math.sin(u * 42.0) * math.cos(u * 11.0)
            if abs(v - wave) < 0.018:
                r, g, b = 0.30, 1.0, 0.66
            elif abs(v - 0.30) < 0.015 and u < 0.84:
                r, g, b = 0.96, 0.65, 0.22
            else:
                r, g, b = 0.04, 0.07, 0.07
        return (r, g, b, 1.0)

    # 5. PCB / Blueprint mat texture for the workbench job in progress
    def pcb_fn(u, v, x, y):
        r, g, b = 0.04, 0.16, 0.12
        # Grid lines
        if (x % 16) == 0 or (y % 16) == 0:
            r, g, b = 0.08, 0.26, 0.20
        # Copper/gold traces
        if (abs(u - 0.3) < 0.012 and 0.15 < v < 0.85) or (abs(v - 0.55) < 0.012 and 0.2 < u < 0.8):
            r, g, b = 0.72, 0.54, 0.24
        if (abs(u - 0.68) < 0.015 and 0.25 < v < 0.75):
            r, g, b = 0.30, 0.95, 0.66
        return (r, g, b, 1.0)

    def flat(rgb):
        return lambda u, v, x, y: (rgb[0], rgb[1], rgb[2], 1.0)

    return {
        "amber_glow": create_tex_image("tex_amber_glow", 8, 8, flat((1.0, 0.70, 0.28))),
        "bulb_warm": create_tex_image("tex_bulb_warm", 8, 8, flat((1.0, 0.76, 0.42))),
        "mint_glow": create_tex_image("tex_mint_glow", 8, 8, flat((0.30, 1.0, 0.66))),
        "concrete": create_tex_image("tex_concrete", 256, 256, concrete_fn),
        "walnut": create_tex_image("tex_walnut", 256, 256, walnut_fn),
        "steel": create_tex_image("tex_steel", 128, 128, steel_fn),
        "screen": create_tex_image("tex_screen", 256, 128, screen_fn),
        "pcb": create_tex_image("tex_pcb", 128, 128, pcb_fn),
    }

# ---------------------------------------------------------------------------
# Material Factory
# ---------------------------------------------------------------------------
def make_mat(name, base_color=(0.2, 0.2, 0.2, 1.0), metallic=0.0, roughness=0.6,
             tex_img=None, tex_scale=(1.0, 1.0), emission_color=None, emission_strength=0.0,
             emission_tex=None):
    if name in bpy.data.materials:
        bpy.data.materials.remove(bpy.data.materials[name])
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness

    if tex_img is not None:
        ti = nt.nodes.new("ShaderNodeTexImage")
        ti.image = tex_img
        nt.links.new(ti.outputs["Color"], bsdf.inputs["Base Color"])

    if emission_tex is not None:
        ti_e = nt.nodes.new("ShaderNodeTexImage")
        ti_e.image = emission_tex
        nt.links.new(ti_e.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    elif emission_color is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = emission_color
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat

def build_materials(tex):
    return {
        "concrete_wall": make_mat("mat_concrete_wall", (0.09, 0.095, 0.105, 1), 0.0, 0.88, tex["concrete"], (3.0, 2.0)),
        "concrete_floor": make_mat("mat_concrete_floor", (0.075, 0.08, 0.09, 1), 0.0, 0.72, tex["concrete"], (5.0, 4.0)),
        "steel_dark": make_mat("mat_steel_dark", (0.10, 0.11, 0.13, 1), 0.78, 0.42, tex["steel"], (2.0, 2.0)),
        "steel_frame": make_mat("mat_steel_frame", (0.14, 0.15, 0.17, 1), 0.82, 0.36, tex["steel"], (1.0, 1.0)),
        "walnut": make_mat("mat_walnut", (0.24, 0.14, 0.08, 1), 0.0, 0.46, tex["walnut"], (2.0, 1.0)),
        "brass": make_mat("mat_brass", (0.76, 0.54, 0.24, 1), 0.88, 0.28),
        "ceramic_warm": make_mat("mat_ceramic_warm", (0.78, 0.72, 0.64, 1), 0.0, 0.32),
        "paper": make_mat("mat_paper", (0.82, 0.79, 0.73, 1), 0.0, 0.78),
        "folder_tan": make_mat("mat_folder_tan", (0.58, 0.46, 0.32, 1), 0.0, 0.68),
        "crate_charcoal": make_mat("mat_crate_charcoal", (0.16, 0.17, 0.19, 1), 0.1, 0.65),
        "pcb": make_mat("mat_pcb", (0.05, 0.18, 0.13, 1), 0.15, 0.40, tex["pcb"], (1.0, 1.0)),
        "screen_live": make_mat("mat_screen_live", (1.0, 1.0, 1.0, 1), 0.1, 0.18, tex["screen"], (1.0, 1.0), emission_tex=tex["screen"], emission_strength=2.2),
        "amber_glow": make_mat("mat_amber_glow", (1.0, 1.0, 1.0, 1), 0.0, 0.25, tex_img=tex["amber_glow"], emission_tex=tex["amber_glow"], emission_strength=3.5),
        "bulb_warm": make_mat("mat_bulb_warm", (1.0, 1.0, 1.0, 1), 0.0, 0.15, tex_img=tex["bulb_warm"], emission_tex=tex["bulb_warm"], emission_strength=5.0),
        "mint_glow": make_mat("mat_mint_glow", (1.0, 1.0, 1.0, 1), 0.0, 0.2, tex_img=tex["mint_glow"], emission_tex=tex["mint_glow"], emission_strength=3.0),
        "leather": make_mat("mat_leather", (0.11, 0.065, 0.045, 1), 0.0, 0.55),
        "rug_wool": make_mat("mat_rug_wool", (0.045, 0.040, 0.036, 1), 0.0, 0.92),
        "plant_leaf": make_mat("mat_plant_leaf", (0.14, 0.30, 0.17, 1), 0.0, 0.52),
        "pot_terracotta": make_mat("mat_pot", (0.22, 0.21, 0.20, 1), 0.0, 0.80),
        "accent_red": make_mat("mat_accent_red", (0.62, 0.18, 0.14, 1), 0.1, 0.45),
    }

# ---------------------------------------------------------------------------
# Geometry Helpers (box-UV projected so textures always map cleanly)
# ---------------------------------------------------------------------------
def add_box(bm, cx, cy, cz, sx, sy, sz, mat_idx=0, bevel=0.0):
    m = Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((sx, sy, sz, 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    verts = ret["verts"]
    faces = list({f for v in verts for f in v.link_faces})
    for f in faces:
        f.material_index = mat_idx
    if bevel > 0.0:
        edges = list({e for f in faces for e in f.edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect='EDGES', clamp_overlap=True)
    return verts

def add_cyl(bm, cx, cy, cz, r1, r2, depth, segs=16, mat_idx=0, rot_euler=(0, 0, 0)):
    m = Matrix.Translation((cx, cy, cz))
    if rot_euler != (0, 0, 0):
        from mathutils import Euler
        m = m @ Euler(rot_euler, 'XYZ').to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth, matrix=m)
    verts = ret["verts"]
    for f in {f for v in verts for f in v.link_faces}:
        f.material_index = mat_idx
    return verts

def finalize_mesh(name, bm, mat_list, collection):
    # Box-project UVs so every face has valid UV coordinates
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        m = mat_list[f.material_index] if f.material_index < len(mat_list) else None
        if m is not None and m.name == "mat_screen_live":
            # Map quad face cleanly to 0..1 UV so full terminal UI shows on each monitor
            verts_f = [loop.vert.co for loop in f.loops]
            xs = [v.x for v in verts_f]; ys = [v.y for v in verts_f]; zs = [v.z for v in verts_f]
            min_z, max_z = min(zs), max(zs)
            span_z = max(1e-4, max_z - min_z)
            # Horizontal axis along the face
            min_x, max_x = min(xs), max(xs)
            min_y, max_y = min(ys), max(ys)
            use_x = (max_x - min_x) >= (max_y - min_y)
            h_min = min_x if use_x else min_y
            h_span = max(1e-4, (max_x - min_x) if use_x else (max_y - min_y))
            for loop in f.loops:
                co = loop.vert.co
                u = ((co.x if use_x else co.y) - h_min) / h_span
                v = (co.z - min_z) / span_z
                loop[uv_layer].uv = (u, v)
            continue
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x * 0.5 + 0.5, co.y * 0.5 + 0.5)
            elif ax >= ay:
                loop[uv_layer].uv = (co.y * 0.5 + 0.5, co.z * 0.5 + 0.5)
            else:
                loop[uv_layer].uv = (co.x * 0.5 + 0.5, co.z * 0.5 + 0.5)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for mat in mat_list:
        mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)

# ---------------------------------------------------------------------------
# Asset 1: ns_room_shell (17.0 x 13.0 x 5.7 m, doorway at -Y in Blender = +Z in glTF)
# ---------------------------------------------------------------------------
def build_room_shell(mats, col):
    bm = bmesh.new()
    mlist = [mats["concrete_floor"], mats["concrete_wall"], mats["steel_dark"], mats["amber_glow"], mats["mint_glow"]]
    # Floor slab (top at Z = 0, thickness 0.14 below Z=0? Wait: keep bottom at Z=0 or top at Z=0?
    # For shell, origin is floor centre at Z=0, so floor slab sits at z=-0.06..0.0 (top=0))
    W, D, H = 17.28, 13.08, 5.70
    t = 0.22
    # Floor
    add_box(bm, 0, 0, -0.05, W + 2*t, D + 2*t, 0.10, mat_idx=0)
    # Ceiling
    add_box(bm, 0, 0, H + 0.08, W + 2*t, D + 2*t, 0.16, mat_idx=1)
    # North wall (+Y in Blender = -Z in glTF)
    add_box(bm, 0, D/2 + t/2, H/2, W + 2*t, t, H, mat_idx=1)
    # West wall (-X)
    add_box(bm, -W/2 - t/2, 0, H/2, t, D, H, mat_idx=1)
    # East wall (+X)
    add_box(bm, W/2 + t/2, 0, H/2, t, D, H, mat_idx=1)
    # South wall (-Y in Blender = +Z in glTF) with 3.2m wide x 3.5m tall doorway centered at X=0
    door_w, door_h = 3.20, 3.50
    side_w = (W - door_w) / 2.0
    add_box(bm, -(door_w/2 + side_w/2), -D/2 - t/2, H/2, side_w + t, t, H, mat_idx=1)
    add_box(bm, +(door_w/2 + side_w/2), -D/2 - t/2, H/2, side_w + t, t, H, mat_idx=1)
    add_box(bm, 0, -D/2 - t/2, door_h + (H - door_h)/2, door_w, t, H - door_h, mat_idx=1)

    # Doorway steel frame + warm amber threshold glow + subtle mint header bar
    add_box(bm, -door_w/2, -D/2, door_h/2, 0.14, 0.28, door_h, mat_idx=2)
    add_box(bm, +door_w/2, -D/2, door_h/2, 0.14, 0.28, door_h, mat_idx=2)
    add_box(bm, 0, -D/2, door_h + 0.07, door_w + 0.28, 0.30, 0.14, mat_idx=2)
    add_box(bm, 0, -D/2 + 0.06, 0.012, door_w - 0.1, 0.06, 0.024, mat_idx=3)
    add_box(bm, 0, -D/2 + 0.14, door_h + 0.22, 1.80, 0.04, 0.05, mat_idx=4)

    # Concrete pilasters along West, East, and North walls for architectural depth
    for y_pos in (-4.2, -1.4, 1.4, 4.2):
        add_box(bm, -W/2 + 0.09, y_pos, H/2, 0.18, 0.28, H, mat_idx=2)
        add_box(bm, +W/2 - 0.09, y_pos, H/2, 0.18, 0.28, H, mat_idx=2)
    for x_pos in (-5.6, -2.0, 2.0, 5.6):
        add_box(bm, x_pos, D/2 - 0.09, H/2, 0.28, 0.18, H, mat_idx=2)

    # Baseboards
    add_box(bm, 0, D/2 - 0.03, 0.07, W, 0.06, 0.14, mat_idx=2)
    add_box(bm, -W/2 + 0.03, 0, 0.07, 0.06, D, 0.14, mat_idx=2)
    add_box(bm, +W/2 - 0.03, 0, 0.07, 0.06, D, 0.14, mat_idx=2)

    # Ceiling steel I-beams & longitudinal conduit
    for y_pos in (-3.6, 0.0, 3.6):
        add_box(bm, 0, y_pos, H - 0.16, W, 0.12, 0.30, mat_idx=2)
        add_box(bm, 0, y_pos, H - 0.31, W, 0.28, 0.05, mat_idx=2)
    for x_pos in (-4.5, 4.5):
        add_cyl(bm, x_pos, 0, H - 0.36, 0.035, 0.035, D, segs=10, mat_idx=2, rot_euler=(math.pi/2, 0, 0))

    return finalize_mesh("ns_room_shell", bm, mlist, col)

# ---------------------------------------------------------------------------
# Asset 2: ns_workbench (4.60 x 0.92 x 1.25 m -> actually top at 0.92, props up to ~1.22m)
# Wait: fallback_shape "bench" in layout has w=4.6, h=0.92, d=1.25, or let's make total height <= 1.25
# Let's keep total height = 1.18m (tabletop at 0.90m + job-in-progress props on top up to 1.18m)
# ---------------------------------------------------------------------------
def build_workbench(mats, col):
    bm = bmesh.new()
    mlist = [
        mats["steel_frame"],   # 0
        mats["walnut"],        # 1
        mats["crate_charcoal"],# 2
        mats["pcb"],           # 3
        mats["mint_glow"],     # 4
        mats["amber_glow"],    # 5
        mats["ceramic_warm"],  # 6
        mats["paper"],         # 7
        mats["brass"],         # 8
        mats["accent_red"],    # 9
    ]
    W, D, H_top = 4.56, 1.22, 0.90
    thick = 0.065

    # Oiled walnut butcher-block tabletop
    add_box(bm, 0, 0, H_top - thick/2, W, D, thick, mat_idx=1, bevel=0.008)

    # Heavy dark steel legs (6 legs: left, mid, right)
    leg_h = H_top - thick
    for lx in (-W/2 + 0.12, 0.0, W/2 - 0.12):
        for ly in (-D/2 + 0.10, D/2 - 0.10):
            add_box(bm, lx, ly, leg_h/2, 0.075, 0.075, leg_h, mat_idx=0)
            # Foot pad
            add_box(bm, lx, ly, 0.015, 0.11, 0.11, 0.03, mat_idx=0)
        # Cross tie
        add_box(bm, lx, 0, 0.22, 0.055, D - 0.20, 0.055, mat_idx=0)
        add_box(bm, lx, 0, leg_h - 0.04, 0.055, D - 0.20, 0.065, mat_idx=0)

    # Longitudinal steel rails
    for ly in (-D/2 + 0.10, D/2 - 0.10):
        add_box(bm, 0, ly, leg_h - 0.04, W - 0.24, 0.05, 0.07, mat_idx=0)
        add_box(bm, 0, ly, 0.22, W - 0.24, 0.05, 0.05, mat_idx=0)

    # Lower slatted storage shelf + 3 work crates
    add_box(bm, 0, 0, 0.25, W - 0.30, D - 0.26, 0.03, mat_idx=1)
    for cx in (-1.45, -0.75, 1.35):
        add_box(bm, cx, 0.02, 0.42, 0.56, 0.68, 0.31, mat_idx=2, bevel=0.008)
        # Crate label strip
        add_box(bm, cx, -0.325, 0.45, 0.18, 0.012, 0.07, mat_idx=7)

    # Under-bench drawer unit on right side
    add_box(bm, 1.55, 0, 0.66, 0.92, D - 0.24, 0.34, mat_idx=2)
    add_box(bm, 1.55, -D/2 + 0.11, 0.74, 0.84, 0.02, 0.13, mat_idx=0)
    add_box(bm, 1.55, -D/2 + 0.11, 0.58, 0.84, 0.02, 0.13, mat_idx=0)
    add_box(bm, 1.55, -D/2 + 0.08, 0.74, 0.22, 0.025, 0.022, mat_idx=8)
    add_box(bm, 1.55, -D/2 + 0.08, 0.58, 0.22, 0.025, 0.022, mat_idx=8)

    # --- Job in progress on tabletop (Z = 0.90) ---
    # 1. Anti-static cutting/PCB mat + circuit board under test (center-left)
    add_box(bm, -0.85, -0.05, H_top + 0.006, 1.15, 0.72, 0.012, mat_idx=3)
    # Prototype PCB with glowing mint status LEDs & brass heat sink
    add_box(bm, -0.85, -0.05, H_top + 0.022, 0.52, 0.34, 0.018, mat_idx=3)
    add_box(bm, -0.98, -0.02, H_top + 0.055, 0.14, 0.14, 0.05, mat_idx=8)
    for i in range(4):
        add_box(bm, -0.72 + i * 0.05, -0.14, H_top + 0.036, 0.018, 0.018, 0.014, mat_idx=4)
    add_box(bm, -0.68, 0.04, H_top + 0.038, 0.024, 0.024, 0.016, mat_idx=5)

    # 2. Architectural maquette / model block under assembly (center-right)
    add_box(bm, 0.55, 0.02, H_top + 0.015, 0.68, 0.52, 0.03, mat_idx=2)
    add_box(bm, 0.45, 0.05, H_top + 0.11, 0.28, 0.22, 0.16, mat_idx=6, bevel=0.005)
    add_box(bm, 0.68, -0.04, H_top + 0.08, 0.18, 0.18, 0.10, mat_idx=8)
    add_box(bm, 0.55, 0.05, H_top + 0.20, 0.10, 0.10, 0.04, mat_idx=4)

    # 3. Open notebook & blueprint sheets
    add_box(bm, -1.78, -0.12, H_top + 0.009, 0.42, 0.30, 0.016, mat_idx=7)
    add_box(bm, -1.78, 0.22, H_top + 0.014, 0.36, 0.24, 0.024, mat_idx=9)

    # 4. Warm ceramic coffee mug (front-right)
    add_cyl(bm, 1.42, -0.26, H_top + 0.055, 0.044, 0.040, 0.11, segs=16, mat_idx=6)
    add_box(bm, 1.47, -0.26, H_top + 0.055, 0.035, 0.018, 0.06, mat_idx=6)

    # 5. Parts tray + small desk organizer at back edge (+Y)
    add_box(bm, 1.65, 0.28, H_top + 0.045, 0.62, 0.26, 0.09, mat_idx=0)
    add_box(bm, -0.15, 0.42, H_top + 0.12, 0.38, 0.18, 0.24, mat_idx=2)
    # Small oscilloscope / power supply screen with warm amber readout
    add_box(bm, -0.15, 0.325, H_top + 0.14, 0.24, 0.012, 0.12, mat_idx=5)

    # 6. Subtle brass tool bar along the back edge
    add_box(bm, 0.0, 0.56, H_top + 0.14, W - 0.3, 0.03, 0.03, mat_idx=8)
    add_box(bm, -W/2 + 0.16, 0.56, H_top + 0.07, 0.04, 0.04, 0.14, mat_idx=0)
    add_box(bm, +W/2 - 0.16, 0.56, H_top + 0.07, 0.04, 0.04, 0.14, mat_idx=0)

    return finalize_mesh("ns_workbench", bm, mlist, col)

# ---------------------------------------------------------------------------
# Asset 3: ns_ops_desk (2.40 x 1.38 x 1.05 m, front faces -Y in Blender = +Z in glTF)
# ---------------------------------------------------------------------------
def build_ops_desk(mats, col):
    bm = bmesh.new()
    mlist = [
        mats["steel_frame"],   # 0
        mats["walnut"],        # 1
        mats["crate_charcoal"],# 2
        mats["screen_live"],   # 3
        mats["mint_glow"],     # 4
        mats["amber_glow"],    # 5
        mats["brass"],         # 6
    ]
    W, D, H = 2.38, 1.02, 0.76
    # Desk slab
    add_box(bm, 0, 0, H - 0.025, W, D, 0.05, mat_idx=1, bevel=0.006)
    # A-frame / C-frame dark steel legs
    for lx in (-W/2 + 0.10, W/2 - 0.10):
        add_box(bm, lx, 0, 0.025, 0.06, D - 0.12, 0.05, mat_idx=0)
        add_box(bm, lx, -D/2 + 0.12, (H - 0.05)/2, 0.06, 0.06, H - 0.05, mat_idx=0)
        add_box(bm, lx, +D/2 - 0.12, (H - 0.05)/2, 0.06, 0.06, H - 0.05, mat_idx=0)
    # Modesty / cable tray under back edge (+Y)
    add_box(bm, 0, D/2 - 0.14, H - 0.18, W - 0.28, 0.14, 0.14, mat_idx=0)

    # Monitor stand bar (+Y side, facing -Y toward operator)
    add_box(bm, 0, 0.28, H + 0.015, 0.36, 0.22, 0.03, mat_idx=0)
    add_box(bm, 0, 0.32, H + 0.24, 0.06, 0.06, 0.44, mat_idx=0)
    add_box(bm, 0, 0.30, H + 0.34, 1.50, 0.04, 0.04, mat_idx=0)

    # Center ultrawide monitor (facing -Y)
    add_box(bm, 0, 0.24, H + 0.36, 0.92, 0.045, 0.46, mat_idx=2, bevel=0.005)
    add_box(bm, 0, 0.214, H + 0.36, 0.86, 0.012, 0.41, mat_idx=3)

    # Left & Right angled side monitors
    for side in (-1, 1):
        cx = side * 0.72
        cy = 0.16
        # Build monitor angled slightly inward
        ret = bmesh.ops.create_cube(bm, size=1.0)
        ang = -side * math.radians(20)
        rot_m = Matrix.Translation((cx, cy, H + 0.36)) @ Matrix.Rotation(ang, 4, 'Z') @ Matrix.Diagonal((0.54, 0.042, 0.42, 1.0))
        bmesh.ops.transform(bm, matrix=rot_m, verts=ret["verts"])
        for f in {f for v in ret["verts"] for f in v.link_faces}:
            f.material_index = 2
        # Emissive screen face
        ret_s = bmesh.ops.create_cube(bm, size=1.0)
        off_x = math.sin(ang) * 0.024
        off_y = -math.cos(ang) * 0.024
        rot_s = Matrix.Translation((cx + off_x, cy + off_y, H + 0.36)) @ Matrix.Rotation(ang, 4, 'Z') @ Matrix.Diagonal((0.49, 0.01, 0.37, 1.0))
        bmesh.ops.transform(bm, matrix=rot_s, verts=ret_s["verts"])
        for f in {f for v in ret_s["verts"] for f in v.link_faces}:
            f.material_index = 3

    # Mechanical keyboard + desk mat + mouse
    add_box(bm, -0.05, -0.18, H + 0.004, 0.88, 0.36, 0.008, mat_idx=2)
    add_box(bm, -0.12, -0.18, H + 0.018, 0.44, 0.15, 0.022, mat_idx=0)
    add_box(bm, -0.12, -0.18, H + 0.031, 0.40, 0.12, 0.008, mat_idx=4)  # subtle mint underglow strip
    add_box(bm, 0.25, -0.18, H + 0.016, 0.07, 0.12, 0.028, mat_idx=2)

    # Audio interface / control box (left side) with brass dial & amber LED
    add_box(bm, -0.78, -0.14, H + 0.032, 0.26, 0.18, 0.06, mat_idx=0)
    add_cyl(bm, -0.72, -0.14, H + 0.072, 0.024, 0.022, 0.025, segs=12, mat_idx=6)
    add_box(bm, -0.84, -0.232, H + 0.035, 0.06, 0.008, 0.014, mat_idx=5)

    # Small desktop tower / Mac-mini-style box on right
    add_box(bm, 0.86, 0.06, H + 0.12, 0.24, 0.38, 0.24, mat_idx=2)
    add_box(bm, 0.86, -0.132, H + 0.18, 0.12, 0.008, 0.012, mat_idx=4)

    return finalize_mesh("ns_ops_desk", bm, mlist, col)

# ---------------------------------------------------------------------------
# Asset 4: ns_handoff_shelf (2.20 x 2.10 x 0.65 m, front faces -Y in Blender = +Z in glTF)
# ---------------------------------------------------------------------------
def build_handoff_shelf(mats, col):
    bm = bmesh.new()
    mlist = [
        mats["steel_frame"],   # 0
        mats["walnut"],        # 1
        mats["crate_charcoal"],# 2
        mats["paper"],         # 3
        mats["folder_tan"],    # 4
        mats["mint_glow"],     # 5
        mats["amber_glow"],    # 6
        mats["brass"],         # 7
    ]
    W, D, H = 2.18, 0.62, 2.08
    # 4 vertical steel posts
    for lx in (-W/2 + 0.03, W/2 - 0.03):
        for ly in (-D/2 + 0.03, D/2 - 0.03):
            add_box(bm, lx, ly, H/2, 0.048, 0.048, H, mat_idx=0)
    # Back X-brace / perforated panel
    add_box(bm, 0, D/2 - 0.015, H/2, W - 0.08, 0.02, H - 0.12, mat_idx=0)

    # 5 Walnut shelves
    shelf_zs = (0.14, 0.64, 1.14, 1.62, 2.04)
    for sz in shelf_zs:
        add_box(bm, 0, 0, sz, W - 0.06, D - 0.04, 0.036, mat_idx=1, bevel=0.004)

    # Top rail SPAWN mint "READY FOR MORNING" indicator bar
    add_box(bm, 0, -D/2 + 0.02, 2.04, 1.25, 0.02, 0.024, mat_idx=5)

    # Shelf 1 (bottom, z=0.16): 3 neatly aligned delivery crates
    for cx in (-0.66, 0.0, 0.66):
        add_box(bm, cx, -0.02, 0.34, 0.54, 0.48, 0.32, mat_idx=2, bevel=0.006)
        add_box(bm, cx, -0.262, 0.38, 0.16, 0.01, 0.06, mat_idx=3)

    # Shelf 2 (z=0.66): stacked finished print/review trays & folders
    for cx in (-0.62, 0.05):
        add_box(bm, cx, -0.02, 0.69, 0.46, 0.38, 0.04, mat_idx=0)
        add_box(bm, cx, -0.02, 0.74, 0.40, 0.32, 0.06, mat_idx=3)
        add_box(bm, cx, -0.02, 0.80, 0.38, 0.30, 0.04, mat_idx=4)
    # Parcel box with brass tag on right
    add_box(bm, 0.68, 0.0, 0.82, 0.48, 0.42, 0.28, mat_idx=4, bevel=0.005)
    add_box(bm, 0.68, -0.212, 0.86, 0.14, 0.01, 0.06, mat_idx=7)

    # Shelf 3 (z=1.16): upright binders & warm amber "active handoff" tray
    for i in range(6):
        bx = -0.84 + i * 0.095
        add_box(bm, bx, 0.02, 1.33, 0.072, 0.32, 0.31, mat_idx=2 if i % 2 == 0 else 4)
    add_box(bm, 0.22, -0.02, 1.24, 0.58, 0.40, 0.12, mat_idx=0)
    add_box(bm, 0.22, -0.02, 1.31, 0.50, 0.34, 0.04, mat_idx=3)
    add_box(bm, 0.22, -0.222, 1.24, 0.18, 0.01, 0.02, mat_idx=6)

    # Shelf 4 (z=1.64): reference boxes & small brass lamp/lantern
    add_box(bm, -0.52, 0.0, 1.79, 0.64, 0.40, 0.26, mat_idx=2)
    add_box(bm, 0.45, 0.0, 1.76, 0.52, 0.38, 0.20, mat_idx=4)

    return finalize_mesh("ns_handoff_shelf", bm, mlist, col)

# ---------------------------------------------------------------------------
# Asset 5: ns_work_lamp (0.65 x 0.55 x 0.65 m, bottom at Z=0)
# ---------------------------------------------------------------------------
def build_work_lamp(mats, col):
    bm = bmesh.new()
    mlist = [
        mats["steel_dark"],  # 0
        mats["brass"],       # 1
        mats["bulb_warm"],   # 2
    ]
    # Spun charcoal dome shade (bottom rim at Z=0.04, top at Z=0.34)
    add_cyl(bm, 0, 0, 0.19, 0.31, 0.12, 0.28, segs=24, mat_idx=0)
    # Warm brass inner reflector collar
    add_cyl(bm, 0, 0, 0.15, 0.29, 0.11, 0.22, segs=24, mat_idx=1)
    # Brass top cap & socket housing
    add_cyl(bm, 0, 0, 0.36, 0.08, 0.055, 0.08, segs=18, mat_idx=1)
    # Braided suspension stem up to Z=0.55
    add_cyl(bm, 0, 0, 0.46, 0.014, 0.014, 0.18, segs=10, mat_idx=0)
    add_cyl(bm, 0, 0, 0.54, 0.055, 0.055, 0.02, segs=16, mat_idx=0)
    # Warm glowing filament bulb peeking under shade (bottom at Z=0.0)
    add_cyl(bm, 0, 0, 0.07, 0.065, 0.045, 0.14, segs=16, mat_idx=2)

    return finalize_mesh("ns_work_lamp", bm, mlist, col)

# ---------------------------------------------------------------------------
# Export + Verify Single GLB
# ---------------------------------------------------------------------------
def inspect_glb_metadata(glb_path):
    with open(glb_path, "rb") as f:
        data = f.read()
    sha = hashlib.sha256(data).hexdigest()
    magic, version, length = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67, "Not a valid GLB"
    chunk_len, chunk_type = struct.unpack_from("<II", data, 12)
    j = json.loads(data[20:20 + chunk_len].decode("utf-8"))
    exts_used = j.get("extensionsUsed", [])
    exts_req = j.get("extensionsRequired", [])
    mats = len(j.get("materials", []))
    # Count triangles from primitives
    accessors = j.get("accessors", [])
    tris = 0
    for mesh in j.get("meshes", []):
        for prim in mesh.get("primitives", []):
            if "indices" in prim:
                tris += accessors[prim["indices"]]["count"] // 3
            elif "POSITION" in prim.get("attributes", {}):
                tris += accessors[prim["attributes"]["POSITION"]]["count"] // 3
    return {
        "bytes": len(data),
        "sha256": sha,
        "tris": tris,
        "materials": mats,
        "extensions_used": exts_used,
        "extensions_required": exts_req,
    }

def export_single_asset(asset_id, builder_fn):
    clear_scene()
    tex = generate_textures()
    mats = build_materials(tex)
    obj = builder_fn(mats, bpy.context.scene.collection)

    glb_path = os.path.join(GLB_DIR, f"{asset_id}.glb")
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format='GLB',
        export_yup=True,
        export_image_format='AUTO',
        export_image_quality=85,
        export_materials='EXPORT',
        export_apply=True,
    )

    meta = inspect_glb_metadata(glb_path)

    # Re-import into a clean scene to verify geometry & bounding box in glTF axes
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=glb_path)
    min_x = min_y = min_z = 1e9
    max_x = max_y = max_z = -1e9
    for o in bpy.context.scene.objects:
        if o.type == 'MESH':
            for corner in o.bound_box:
                w = o.matrix_world @ Vector(corner)
                min_x, max_x = min(min_x, w.x), max(max_x, w.x)
                min_y, max_y = min(min_y, w.y), max(max_y, w.y)
                min_z, max_z = min(min_z, w.z), max(max_z, w.z)
    # In Blender: X = glTF X, Z = glTF Y (height), -Y = glTF Z (depth)
    size_m = [round(max_x - min_x, 2), round(max_z - min_z, 2), round(max_y - min_y, 2)]
    meta["size_m"] = size_m
    meta["gltf_y_min"] = round(min_z, 4)
    meta["gltf_x_center"] = round((min_x + max_x) / 2, 4)
    meta["gltf_z_center"] = round(-(min_y + max_y) / 2, 4)
    meta["path"] = glb_path
    return meta

# ---------------------------------------------------------------------------
# Full Room Preview Scene (Cycles CPU)
# ---------------------------------------------------------------------------
def build_and_render_preview_scene():
    with open(os.path.join(OUT_DIR, "layout.json"), "r") as f:
        layout = json.load(f)

    clear_scene()
    tex = generate_textures()
    mats = build_materials(tex)
    col = bpy.context.scene.collection

    # Helper to convert Lattice (x, y, z, yaw_deg) -> Blender loc & rot_z
    def lat_to_bl(x, y, z, yaw_deg=0):
        return Vector((x, -z, y)), math.radians(yaw_deg)

    # 1. Place custom shell
    shell_obj = build_room_shell(mats, col)

    # 2. Place custom hero assets at their exact layout positions
    hero_map = {
        0: build_workbench,
        1: build_ops_desk,
        2: build_handoff_shelf,
        3: build_work_lamp,
    }
    for idx, p in enumerate(layout["parts"]):
        shape, x, y, z, w, h, d, yaw, color_hex, action = p
        loc, rz = lat_to_bl(x, y, z, yaw)

        if idx in hero_map:
            obj = hero_map[idx](mats, col)
            obj.location = loc
            obj.rotation_euler = (0, 0, rz)
            continue

        # Stock-equivalent detailed proxy meshes for remaining parts
        bm = bmesh.new()
        r = (int(color_hex[1:3], 16) / 255.0) ** 2.2
        g = (int(color_hex[3:5], 16) / 255.0) ** 2.2
        b = (int(color_hex[5:7], 16) / 255.0) ** 2.2

        if shape == "sofa":
            ml = [mats["leather"], mats["steel_dark"]]
            add_box(bm, 0, 0, 0.24, w, d, 0.34, mat_idx=0, bevel=0.03)
            add_box(bm, 0, d/2 - 0.14, 0.56, w, 0.24, 0.54, mat_idx=0, bevel=0.03)
            add_box(bm, -w/2 + 0.10, 0, 0.44, 0.18, d, 0.36, mat_idx=0, bevel=0.02)
            add_box(bm, +w/2 - 0.10, 0, 0.44, 0.18, d, 0.36, mat_idx=0, bevel=0.02)
            for lx in (-w/2 + 0.12, w/2 - 0.12):
                for ly in (-d/2 + 0.12, d/2 - 0.12):
                    add_cyl(bm, lx, ly, 0.04, 0.025, 0.02, 0.08, segs=10, mat_idx=1)
        elif shape == "planter":
            ml = [mats["pot_terracotta"], mats["plant_leaf"]]
            pot_h = h * 0.34
            add_cyl(bm, 0, 0, pot_h/2, w * 0.26, w * 0.32, pot_h, segs=16, mat_idx=0)
            # Organic cluster of leaves
            for k in range(9):
                ang = k * (2 * math.pi / 9)
                rad = w * (0.14 + 0.14 * (k % 2))
                lz = pot_h + h * (0.22 + 0.12 * (k % 3))
                add_box(bm, math.cos(ang)*rad, math.sin(ang)*rad, lz, w*0.28, w*0.18, h*0.16, mat_idx=1, bevel=0.02)
        elif shape == "stool":
            ml = [mats["steel_frame"], mats["walnut"]]
            add_cyl(bm, 0, 0, h - 0.03, w*0.44, w*0.44, 0.05, segs=16, mat_idx=1)
            add_cyl(bm, 0, 0, (h - 0.05)/2, 0.03, 0.04, h - 0.05, segs=12, mat_idx=0)
            add_cyl(bm, 0, 0, 0.02, w*0.42, w*0.42, 0.03, segs=16, mat_idx=0)
        elif shape == "screen":
            ml = [mats["steel_dark"], mats["screen_live"]]
            add_box(bm, 0, 0, h/2, w, d, h, mat_idx=0)
            add_box(bm, 0, -d/2 - 0.005, h/2, w - 0.10, 0.01, h - 0.10, mat_idx=1)
        elif shape == "neon":
            em_mat = make_mat(f"mat_neon_{idx}", (r, g, b, 1), 0.0, 0.2, emission_color=(r, g, b, 1), emission_strength=3.5)
            ml = [em_mat]
            add_box(bm, 0, 0, h/2, w, d, h, mat_idx=0)
        elif shape == "lamp":
            obj = build_work_lamp(mats, col)
            obj.location = loc
            obj.rotation_euler = (0, 0, rz)
            obj.scale = (0.78, 0.78, 0.82)
            bm.free()
            continue
        elif shape == "rug":
            ml = [mats["rug_wool"]]
            add_box(bm, 0, 0, h/2, w, d, h, mat_idx=0, bevel=0.005)
        elif shape == "table":
            ml = [mats["walnut"], mats["steel_frame"]]
            add_box(bm, 0, 0, h - 0.025, w, d, 0.05, mat_idx=0, bevel=0.006)
            for lx in (-w/2 + 0.08, w/2 - 0.08):
                for ly in (-d/2 + 0.08, d/2 - 0.08):
                    add_box(bm, lx, ly, (h - 0.05)/2, 0.04, 0.04, h - 0.05, mat_idx=1)
        elif shape == "terminal":
            ml = [mats["steel_dark"], mats["mint_glow"], mats["amber_glow"]]
            add_box(bm, 0, 0, h/2, w, d, h, mat_idx=0, bevel=0.01)
            add_box(bm, 0, -d/2 - 0.005, h * 0.72, w * 0.68, 0.01, h * 0.18, mat_idx=1)
            add_box(bm, 0, -d/2 - 0.005, h * 0.54, w * 0.40, 0.01, 0.025, mat_idx=2)
        elif shape == "shelves":
            ml = [mats["steel_frame"], mats["walnut"], mats["crate_charcoal"]]
            for lx in (-w/2 + 0.03, w/2 - 0.03):
                for ly in (-d/2 + 0.03, d/2 - 0.03):
                    add_box(bm, lx, ly, h/2, 0.05, 0.05, h, mat_idx=0)
            for k in range(5):
                sz = 0.15 + k * ((h - 0.25) / 4.0)
                add_box(bm, 0, 0, sz, w - 0.06, d - 0.04, 0.035, mat_idx=1)
            add_box(bm, -0.5, 0, 0.90, 0.65, 0.45, 0.30, mat_idx=2)
            add_box(bm, 0.6, 0, 1.48, 0.70, 0.45, 0.32, mat_idx=2)
        else:
            pmat = make_mat(f"mat_part_{idx}", (r, g, b, 1), 0.3 if shape == "metal" else 0.05, 0.55)
            ml = [pmat]
            add_box(bm, 0, 0, h/2, w, d, h, mat_idx=0, bevel=0.008)

        obj = finalize_mesh(f"part_{idx}_{shape}", bm, ml, col)
        obj.location = loc
        obj.rotation_euler = (0, 0, rz)

    # 3. Lights from layout.json
    for i, lt in enumerate(layout["lights"]):
        kind, lx, ly, lz, color_hex, intensity, rng_m, cone = lt
        r = int(color_hex[1:3], 16) / 255.0
        g = int(color_hex[3:5], 16) / 255.0
        b = int(color_hex[5:7], 16) / 255.0
        ldata = bpy.data.lights.new(f"light_{i}", type='SPOT' if kind == "spot" else 'POINT')
        ldata.color = (r, g, b)
        ldata.energy = intensity * (48.0 if kind == "spot" else 22.0)
        if kind == "spot":
            ldata.spot_size = math.radians(cone)
            ldata.spot_blend = 0.45
            ldata.shadow_soft_size = 0.35
        else:
            ldata.shadow_soft_size = 0.45
        lobj = bpy.data.objects.new(f"light_{i}", ldata)
        lobj.location = (lx, -lz, ly)
        col.objects.link(lobj)

    # World: subtle dark ambient so corners stay legible
    world = bpy.data.worlds.new("NightshiftWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.035, 0.038, 0.045, 1.0)
        bg.inputs[1].default_value = 1.0

    # Cycles CPU settings
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 48
    sc.cycles.use_denoising = True
    sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    sc.cycles.max_bounces = 4
    sc.cycles.diffuse_bounces = 2
    sc.cycles.glossy_bounces = 2
    sc.render.resolution_x = 1280
    sc.render.resolution_y = 720
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'PNG'
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.exposure = 0.85

    def aim_camera(name, loc, target, lens=28.0):
        cdata = bpy.data.cameras.new(name)
        cdata.lens = lens
        cdata.clip_end = 100.0
        cobj = bpy.data.objects.new(name, cdata)
        col.objects.link(cobj)
        cobj.location = Vector(loc)
        direction = Vector(target) - cobj.location
        cobj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
        sc.camera = cobj
        return cobj

    # Render 1: Entrance View (from doorway looking across workbench, ops desk, lounge, handoff shelf)
    aim_camera("cam_entrance", (0.0, -6.15, 2.15), (0.0, 1.0, 1.10), lens=21.0)
    sc.render.filepath = os.path.join(RENDER_DIR, "01_entrance_view.png")
    bpy.ops.render.render(write_still=True)

    # Render 3: Hero Close-Up (long workbench job in progress, warm pendant lamp, ops desk screens)
    aim_camera("cam_hero", (1.35, -1.55, 1.78), (-2.3, 1.45, 0.98), lens=32.0)
    sc.render.filepath = os.path.join(RENDER_DIR, "03_hero_closeup.png")
    bpy.ops.render.render(write_still=True)

    # Render 2: Overhead Cutaway (hide shell ceiling & south wall faces? Easiest: temporarily move shell ceiling? Or hide shell and use floor/walls cutaway!)
    # Let's build a clean cutaway by hiding shell_obj and adding a clean floor + low walls so the overhead view shows every zone clearly!
    shell_obj.hide_render = True
    for o in bpy.context.scene.objects:
        if o.name.startswith("part_23_") or o.name.startswith("part_24_"):
            o.hide_render = True
    bm_cut = bmesh.new()
    add_box(bm_cut, 0, 0, -0.05, 17.28, 13.08, 0.10, mat_idx=0)
    add_box(bm_cut, 0, 6.65, 1.5, 17.6, 0.22, 3.0, mat_idx=1)
    add_box(bm_cut, -8.75, 0, 1.5, 0.22, 13.1, 3.0, mat_idx=1)
    add_box(bm_cut, +8.75, 0, 1.5, 0.22, 13.1, 3.0, mat_idx=1)
    # Low south wall stub with doorway gap so entrance lane is clearly visible
    add_box(bm_cut, -5.12, -6.65, 0.6, 7.04, 0.22, 1.2, mat_idx=1)
    add_box(bm_cut, +5.12, -6.65, 0.6, 7.04, 0.22, 1.2, mat_idx=1)
    cut_obj = finalize_mesh("cutaway_shell", bm_cut, [mats["concrete_floor"], mats["concrete_wall"]], col)
    # Add soft overhead fill light for cutaway readability
    top_l = bpy.data.lights.new("overhead_fill", type='AREA')
    top_l.energy = 800.0
    top_l.size = 10.0
    top_l.color = (1.0, 0.93, 0.85)
    top_obj = bpy.data.objects.new("overhead_fill", top_l)
    top_obj.location = (0, 0, 9.5)
    col.objects.link(top_obj)

    aim_camera("cam_overhead", (0.0, -11.5, 13.5), (0.0, 0.2, 0.4), lens=30.0)
    sc.render.filepath = os.path.join(RENDER_DIR, "02_overhead_view.png")
    bpy.ops.render.render(write_still=True)

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    assets_spec = [
        ("ns_room_shell", build_room_shell),
        ("ns_workbench", build_workbench),
        ("ns_ops_desk", build_ops_desk),
        ("ns_handoff_shelf", build_handoff_shelf),
        ("ns_work_lamp", build_work_lamp),
    ]
    manifest = {}
    for asset_id, fn in assets_spec:
        print(f"=== Exporting & verifying {asset_id} ===")
        meta = export_single_asset(asset_id, fn)
        manifest[asset_id] = meta
        print(json.dumps(meta))


    print("=== DONE (GLBs written to the proposal folder) ===")

if __name__ == "__main__":
    main()

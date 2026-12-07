"""SPAWN GRAIN + architectural cluster kit, revision 3.

Rebuild: blender --background --python build_assets.py -- --output <directory>
Proofs:  blender --background --python build_assets.py -- --output <directory> --proof

Authored from the two preserved owner-approved references. This is a new review
candidate, not a recovered earlier export and not a visual-acceptance claim.
Semantic/model axes: +X right, +Y up, +Z frontage. Blender uses (X,-Z,Y).
The glTF exporter converts that to canonical glTF Y-up without a wrapper scale.
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import random
import sys

import bpy
from mathutils import Vector
import numpy as np

def build_assets():
    VERSION = "spawn-grain-cluster-r3.1"
    SEED = 72634
    ROOT = Path(__file__).resolve().parent
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default=str(ROOT))
    parser.add_argument("--proof", action="store_true")
    args = parser.parse_args(argv)
    OUT = Path(args.output).resolve()
    OUT.mkdir(parents=True, exist_ok=True)
    random.seed(SEED)

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.materials, bpy.data.curves, bpy.data.images):
        for datum in list(datablocks):
            if datum.users == 0:
                datablocks.remove(datum)

    def xyz(p):
        return Vector((p[0], -p[2], p[1]))

    def srgb(v):
        return v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4

    def rgb(hex_value):
        value = hex_value.lstrip("#")
        return tuple(srgb(int(value[i:i+2], 16) / 255) for i in (0, 2, 4))

    def image_from_array(name, arr, filename, colorspace="sRGB"):
        height, width = arr.shape[:2]
        im = bpy.data.images.new(name, width=width, height=height, alpha=True)
        im.colorspace_settings.name = colorspace
        im.pixels.foreach_set(arr.astype(np.float32).ravel())
        im.filepath_raw = str(OUT / filename)
        im.file_format = "PNG"
        im.save()
        im.pack()
        return im

    N = 512
    rng = np.random.default_rng(SEED)
    # Correlated stochastic aggregate; avoid sinusoidal lattices that read as plaid.
    fy, fx = np.meshgrid(np.fft.fftfreq(N), np.fft.fftfreq(N), indexing="ij")
    coarse = np.zeros((N, N), dtype=np.float32)
    for blur, amplitude in [(28, .025), (10, .021), (3, .014), (1, .006)]:
        noise = rng.normal(0, 1, (N, N))
        kernel = np.exp(-2 * math.pi**2 * blur**2 * (fx*fx + fy*fy))
        field = np.fft.ifft2(np.fft.fft2(noise) * kernel).real
        field /= max(field.std(), .0001)
        coarse += amplitude * field
    coarse += rng.normal(0, .007, (N, N))
    grain = np.clip(.48 + coarse, .28, .69)
    # Fine pores and a restrained formwork seam; no orange tint or emissive texture.
    pores = rng.random((N, N)) < .012
    grain[pores] *= .64
    grain[250:253, :] *= .86
    base_rgba = np.ones((N, N, 4), dtype=np.float32)
    base_rgba[:, :, :3] = grain[:, :, None] * np.array([.98, 1.0, .99])
    concrete_image = image_from_array("Authored-neutral-concrete-seed-72634", base_rgba, "concrete-neutral-r3.png")
    dark_rgba = base_rgba.copy()
    dark_rgba[:, :, :3] *= .68
    concrete_dark_image = image_from_array("Authored-dark-concrete-seed-72634", dark_rgba, "concrete-dark-r3.png")
    gy, gx = np.gradient(grain)
    norm = np.stack((-gx * 2.2, -gy * 2.2, np.ones_like(gx)), axis=-1)
    norm /= np.linalg.norm(norm, axis=-1)[:, :, None]
    normal_rgba = np.ones((N, N, 4), dtype=np.float32)
    normal_rgba[:, :, :3] = norm * .5 + .5
    normal_image = image_from_array("Authored-concrete-normal", normal_rgba, "concrete-normal-r3.png", "Non-Color")

    def material(name, color, rough=.6, metallic=0, emission=0, alpha=1, texture=None):
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        mat.diffuse_color = (*rgb(color), alpha)
        bs = mat.node_tree.nodes.get("Principled BSDF")
        bs.inputs["Base Color"].default_value = (*rgb(color), 1)
        bs.inputs["Roughness"].default_value = rough
        bs.inputs["Metallic"].default_value = metallic
        bs.inputs["Alpha"].default_value = alpha
        if emission:
            bs.inputs["Emission Color"].default_value = (*rgb(color), 1)
            bs.inputs["Emission Strength"].default_value = emission
        if texture:
            tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
            tex.image = texture
            tex.extension = "REPEAT"
            mat.node_tree.links.new(tex.outputs["Color"], bs.inputs["Base Color"])
            normal_tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
            normal_tex.image = normal_image
            normal_tex.extension = "REPEAT"
            normal_node = mat.node_tree.nodes.new("ShaderNodeNormalMap")
            normal_node.inputs["Strength"].default_value = .28
            mat.node_tree.links.new(normal_tex.outputs["Color"], normal_node.inputs["Color"])
            mat.node_tree.links.new(normal_node.outputs["Normal"], bs.inputs["Normal"])
        if alpha < 1:
            mat.surface_render_method = "DITHERED"
            mat.use_transparent_shadow = True
        mat["source"] = "deterministic authored material; approved references unchanged"
        return mat

    CONCRETE = material("Concrete_neutral_formwork", "#777f7d", .86, texture=concrete_image)
    DARK_CONCRETE = material("Concrete_dark_service_recess", "#4b514e", .9, texture=concrete_dark_image)
    FLOOR = material("Floor_graphite_aggregate", "#3e4546", .78)
    METAL = material("Metal_anodized_charcoal", "#182328", .34, .72)
    STEEL = material("Steel_brushed_edge", "#627175", .4, .75)
    COPPER = material("Copper_natural_nonemissive", "#a9673e", .38, .8)
    WOOD = material("Desk_warm_birch", "#aa8b63", .66)
    PAPER = material("Archive_paper_ivory", "#c7c2ac", .85)
    ARCHIVE = material("Archive_case_oxide", "#6c7768", .62, .2)
    GREEN = material("SPAWN_green_4CFFA9_practical", "#4CFFA9", .3, emission=2.1)
    SCREEN = material("Screen_green_low_luminance", "#4CFFA9", .48, emission=.5)
    WARM = material("Practical_warm_amber", "#ffd29d", .5, emission=3)
    GLASS = material("Glass_thin_clear_slate_alpha", "#aac8c1", .18, .05, alpha=.115)
    BLACK = material("Equipment_dark_screen", "#091417", .35, .2)
    RED = material("Equipment_record_red", "#b84f43", .55, emission=.15)

    def group(name):
        ob = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(ob)
        ob["asset_version"] = VERSION
        ob["axes"] = "X-right Y-up Z-front after glTF export"
        return ob

    def parent_to(ob, parent):
        ob.parent = parent
        return ob

    def box(name, center, size, mat=CONCRETE, parent=None, bevel=.025):
        cx, cy, cz = center
        sx, sy, sz = (v / 2 for v in size)
        semantic = [(cx + i * sx, cy + j * sy, cz + k * sz)
                    for i, j, k in [(-1,-1,-1),(-1,-1,1),(-1,1,1),(-1,1,-1),(1,-1,-1),(1,-1,1),(1,1,1),(1,1,-1)]]
        faces = [(0,1,2,3),(4,7,6,5),(0,4,5,1),(3,2,6,7),(0,3,7,4),(1,5,6,2)]
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([xyz(v) for v in semantic], [], faces)
        mesh.update()
        uv = mesh.uv_layers.new(name="Architectural_meter_UV")
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                vx, vy, vz = semantic[mesh.loops[li].vertex_index]
                if poly.index in (0,1):
                    uv.data[li].uv = (vz / 2.6, vy / 2.6)
                elif poly.index in (2,3):
                    uv.data[li].uv = (vx / 2.6, vz / 2.6)
                else:
                    uv.data[li].uv = (vx / 2.6, vy / 2.6)
        ob = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(ob)
        ob.data.materials.append(mat)
        if bevel:
            mod = ob.modifiers.new("Small_real_edge_chamfer", "BEVEL")
            mod.width = min(bevel, min(size) * .22)
            mod.segments = 2
            mod.affect = "EDGES"
            mod2 = ob.modifiers.new("Weighted_architectural_normals", "WEIGHTED_NORMAL")
            mod2.keep_sharp = True
        if parent:
            parent_to(ob, parent)
        return ob

    def tube(name, points, radius, mat, parent, sides=8):
        verts, faces = [], []
        points = [xyz(p) for p in points]
        for i, p in enumerate(points):
            d = (points[min(i + 1, len(points) - 1)] - points[max(0, i - 1)]).normalized()
            reference = Vector((0, 0, 1)) if abs(d.z) < .9 else Vector((0, 1, 0))
            right = d.cross(reference).normalized()
            up = d.cross(right).normalized()
            for k in range(sides):
                a = k / sides * math.tau
                verts.append(p + radius * (math.cos(a) * right + math.sin(a) * up))
        for i in range(len(points) - 1):
            for k in range(sides):
                a, b = i * sides + k, i * sides + (k + 1) % sides
                faces.append((a,b,b+sides,a+sides))
        faces.extend([tuple(range(sides - 1, -1, -1)), tuple((len(points)-1)*sides+k for k in range(sides))])
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(verts, [], faces)
        mesh.update()
        ob = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(ob)
        mesh.materials.append(mat)
        for poly in mesh.polygons:
            poly.use_smooth = len(poly.vertices) == 4
        return parent_to(ob,parent)

    def cylinder(name, center, radius, depth, mat, parent, axis="Y", vertices=16):
        p1, p2 = list(center), list(center)
        dim = {"X":0,"Y":1,"Z":2}[axis]
        p1[dim] -= depth/2
        p2[dim] += depth/2
        return tube(name,[p1,p2],radius,mat,parent,sides=vertices)

    def text_label(name, body, position, size, mat, parent, rotation=None):
        curve = bpy.data.curves.new(name, "FONT")
        curve.body = body
        curve.size = size
        curve.extrude = .0018
        curve.space_character = 1.12
        curve.align_x = "LEFT"
        ob = bpy.data.objects.new(name,curve)
        bpy.context.collection.objects.link(ob)
        ob.location = xyz(position)
        ob.rotation_euler = (math.pi/2,0,0) if rotation is None else rotation
        curve.materials.append(mat)
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        bpy.ops.object.convert(target="MESH")
        ob.select_set(False)
        return parent_to(ob,parent)

    def pane(name, cx, cy, z, width, height, parent, mullion=True):
        box(name + "_clear_glazing", (cx,cy,z), (width,height,.017), GLASS,parent,0)
        for px in (cx-width/2,cx+width/2):
            box(name+"_vertical_frame",(px,cy,z+.02),(.055,height+.07,.095),METAL,parent,.008)
        for py in (cy-height/2,cy+height/2):
            box(name+"_horizontal_frame",(cx,py,z+.02),(width+.1,.055,.095),METAL,parent,.008)
        if mullion:
            box(name+"_offcenter_mullion",(cx+width*.12,cy,z+.035),(.045,height,.085),METAL,parent,.006)

    def chair(name, x, z, parent, yaw=0):
        # Familiar ergonomic proportions; solid open backs, visible arm rests and casters.
        box(name+"_seat",(x,.53,z),(.58,.11,.52),METAL,parent,.04)
        box(name+"_back",(x,.94,z-.24),(.54,.66,.09),METAL,parent,.04)
        cylinder(name+"_post",(x,.28,z),.055,.45,STEEL,parent)
        for dx,dz in [(-.3,-.23),(.3,-.23),(-.3,.23),(.3,.23)]:
            tube(name+"_base",[(x,.13,z),(x+dx,.10,z+dz)],.025,METAL,parent)
            cylinder(name+"_caster",(x+dx,.08,z+dz),.055,.06,METAL,parent,axis="X")
        for dx in (-.34,.34):
            box(name+"_arm",(x+dx,.77,z),(.06,.05,.42),METAL,parent,.015)
            box(name+"_arm_support",(x+dx,.65,z-.13),(.04,.23,.04),METAL,parent,.008)

    def monitor(name, x, y, z, parent, width=.9, height=.51):
        box(name+"_housing",(x,y,z),(width,height,.09),METAL,parent,.025)
        box(name+"_display",(x,y,z+.051),(width-.075,height-.075,.012),BLACK,parent,0)
        # Screen has content, not a single white luminous rectangle.
        box(name+"_timeline",(x,y-height*.25,z+.059),(width*.72,.017,.008),SCREEN,parent,0)
        for i in range(7):
            hh = .025 + .06 * (1 + math.sin(i * 1.7))
            box(name+"_waveform",(x-width*.32+i*width*.10,y+.03,z+.062),(.025,hh,.008),SCREEN,parent,0)
        box(name+"_stem",(x,y-height*.5-.12,z),(.055,.25,.06),METAL,parent,.008)
        box(name+"_base",(x,y-height*.5-.24,z+.025),(.33,.028,.22),METAL,parent,.01)

    def desk(name, x, z, width, depth, parent):
        box(name+"_top",(x,.98,z),(width,.09,depth),WOOD,parent,.025)
        box(name+"_front_lip",(x,.94,z+depth/2),(width,.10,.035),METAL,parent,.007)
        for dx in (-width/2+.16,width/2-.16):
            for dz in (-depth/2+.13,depth/2-.13):
                box(name+"_leg",(x+dx,.47,z+dz),(.055,.94,.055),METAL,parent,.008)

    def practical(name, x, y, z, width, parent, warm=False):
        box(name+"_recess",(x,y,z),(width+.16,.055,.22),METAL,parent,.008)
        box(name+"_diffuser",(x,y-.032,z),(width,.018,.055),WARM if warm else GREEN,parent,0)

    def facade_seams(name,xmin,xmax,ymin,ymax,z,parent,step=2.4):
        for yv in np.arange(ymin+step,ymax,.0+step):
            box(name+"_cast_joint",((xmin+xmax)/2,float(yv),z),(xmax-xmin,.018,.012),DARK_CONCRETE,parent,0)

    grain = group("GRAIN_R3_restoration_room")
    grain["purpose"] = "Restoration bench, archive storage, review station, accessible circulation"
    grain["origin"] = "Finished floor center; glTF floor Y=0; facade +Z"
    grain["visual_acceptance"] = "pending owner review"
    box("GRAIN_foundation_thick_slab",(0,-.23,0),(12,.46,8),CONCRETE,grain,.065)
    box("GRAIN_inset_finished_floor",(0,.018,-.12),(10.9,.035,7.1),FLOOR,grain,.003)
    box("GRAIN_deep_back_wall",(0,2.35,-3.76),(12,4.7,.48),CONCRETE,grain,.05)
    box("GRAIN_left_solid_return",(-5.73,2.35,-.15),(.54,4.7,7.65),CONCRETE,grain,.05)
    box("GRAIN_right_return_behind_review",(5.73,2.35,-1.35),(.54,4.7,5.25),CONCRETE,grain,.05)
    box("GRAIN_heavy_overhang_roof",(-.35,4.94,.05),(11.3,.58,8.25),CONCRETE,grain,.055)
    # Front window reveal is architectural volume: visible lintel, sill and jambs.
    box("GRAIN_front_deep_lintel",(-.62,4.45,3.48),(10.75,.55,1.06),CONCRETE,grain,.045)
    box("GRAIN_front_sill",(-.62,.34,3.48),(10.75,.66,1.06),CONCRETE,grain,.04)
    box("GRAIN_left_front_jamb",(-5.42,2.35,3.48),(.78,4.1,1.06),CONCRETE,grain,.045)
    box("GRAIN_offset_front_jamb",(1.9,2.35,3.48),(.58,4.1,1.06),CONCRETE,grain,.04)
    box("GRAIN_right_front_jamb",(4.8,2.35,3.48),(.56,4.1,1.06),CONCRETE,grain,.04)
    # Set glazing behind the outer reveal; a deliberate open center reveals depth.
    pane("GRAIN_left_recessed_glass",-3.84,2.36,3.01,2.38,3.52,grain,True)
    pane("GRAIN_review_recessed_glass",3.36,2.36,3.01,2.26,3.52,grain,False)
    box("GRAIN_center_opening_threshold",(-.58,.095,3.45),(3.8,.19,1.02),METAL,grain,.015)
    # Right-hand entry/service volume deliberately projects above and behind the bay.
    box("GRAIN_service_core",(4.85,3.0,-2.73),(2.15,6.0,2.6),DARK_CONCRETE,grain,.055)
    box("GRAIN_roof_service_head",(3.95,5.55,-.6),(3.3,.86,2.4),CONCRETE,grain,.045)
    box("GRAIN_side_entry_upper",(5.74,3.85,2.55),(.52,1.7,2.9),CONCRETE,grain,.04)
    box("GRAIN_side_entry_rear_pier",(5.74,1.5,1.28),(.52,3,.34),CONCRETE,grain,.04)
    box("GRAIN_side_entry_front_pier",(5.74,1.5,3.85),(.52,3,.34),CONCRETE,grain,.04)
    box("GRAIN_external_entry_step",(6.24,-.06,2.55),(1.0,.34,2.7),CONCRETE,grain,.03)
    box("GRAIN_external_entry_rail_top",(6.65,.96,2.55),(.045,.045,2.7),METAL,grain,.006)
    for zc in (1.26,3.84):
        box("GRAIN_external_entry_rail_post",(6.65,.47,zc),(.045,1.02,.045),METAL,grain,.006)
    # A real circulation opening between archive and service; no background card.
    box("GRAIN_archive_partition_pier",(.85,2.2,-2.25),(.22,4.4,2.35),DARK_CONCRETE,grain,.025)
    box("GRAIN_archive_partition_header",(.85,3.95,-.4),(.22,.9,1.4),DARK_CONCRETE,grain,.025)
    box("GRAIN_archive_partition_short_pier",(.85,1.7,.45),(.22,3.4,.24),DARK_CONCRETE,grain,.025)
    box("GRAIN_archive_mezzanine_lip",(-2.4,3.45,-2.1),(5.6,.16,2.7),METAL,grain,.02)
    # Rear left archive shelving with real depth, mixed boxes, open spaces and labels.
    for x0 in (-4.65,-2.95,-1.25):
        for dx in (-.74,.74):
            box("GRAIN_archive_upright",(x0+dx,1.65,-2.97),(.045,3.3,.64),METAL,grain,.006)
        for row in range(5):
            yy=.3+row*.62
            box("GRAIN_archive_shelf",(x0,yy,-2.97),(1.55,.045,.68),STEEL,grain,.007)
            for col in range(3):
                if (row+col+int(abs(x0)*10))%7==0:
                    continue
                xx=x0-.47+col*.46
                box("GRAIN_archive_box",(xx,yy+.225,-2.97),(.39,.39,.56),ARCHIVE if (row+col)%2 else PAPER,grain,.018)
                box("GRAIN_archive_box_label",(xx,yy+.25,-2.677),(.15,.065,.01),PAPER,grain,0)
    # Central restoration desk with reel inspection and dual waveform screens.
    desk("GRAIN_restoration_bench",-2.30,.45,3.75,1.22,grain)
    monitor("GRAIN_source_view",-3.20,1.52,.07,grain,1.03,.60)
    monitor("GRAIN_restoration_view",-1.95,1.52,.07,grain,1.03,.60)
    box("GRAIN_control_keyboard",(-2.42,1.045,.79),(.92,.038,.26),METAL,grain,.015)
    for idx in range(7):
        box("GRAIN_edit_control",(-2.78+idx*.105,1.071,.79),(.07,.009,.16),STEEL,grain,.002)
    box("GRAIN_lighttable_body",(-.96,1.06,.48),(.65,.14,.85),METAL,grain,.025)
    box("GRAIN_lighttable_diffuser",(-.96,1.135,.48),(.54,.01,.72),PAPER,grain,0)
    for xx in (-4.05,-3.65):
        cylinder("GRAIN_source_film_canister",(xx,1.09,.5),.15,.14,COPPER,grain)
        cylinder("GRAIN_source_film_reel",(xx,1.175,.5),.11,.02,STEEL,grain)
    chair("GRAIN_restoration_chair",-2.55,1.57,grain)
    # Review desk across the room, wall display and archive test sample tray.
    desk("GRAIN_review_desk",3.15,-.05,2.3,1.2,grain)
    monitor("GRAIN_review_monitor",3.15,1.53,-.35,grain,1.17,.64)
    box("GRAIN_review_evidence_tray",(3.85,1.06,.18),(.52,.12,.43),COPPER,grain,.025)
    box("GRAIN_review_document",(3.85,1.13,.18),(.43,.016,.34),PAPER,grain,0)
    chair("GRAIN_review_chair",3.05,1.13,grain)
    monitor("GRAIN_wall_reference",2.55,2.91,-3.475,grain,2.0,1.13)
    text_label("GRAIN_wall_type","GRAIN / RESTORATION",(-4.92,3.82,-3.50),.225,PAPER,grain)
    text_label("GRAIN_front_type","GRAIN  /  02",(-4.85,.27,4.019),.18,COPPER,grain)
    # Mechanical layers and high-level copper conduit stay natural copper, no glow.
    for offset in range(3):
        tube("GRAIN_copper_service_run",[(5.42,.3,-3.25),(5.42,4.30,-3.25),(5.42,4.30,2.15)],.032+offset*.002,COPPER,grain)
        # offset actual run separation, not coincident decoration
        ob=bpy.context.collection.objects.get("GRAIN_copper_service_run" if offset==0 else f"GRAIN_copper_service_run.{offset:03d}")
        if ob:
            ob.location.x-=offset*.12
    for off in (-.22,0,.22):
        tube("GRAIN_roof_pipe",[(-4.7,5.3,-2.8),(-4.7,5.3,1.9),(-4.7+off,5.60,2.3)],.045,COPPER,grain)
    for xx,zz,ww,war in [(-2.8,-.55,2.8,True),(2.65,-.75,1.5,True),(-4.4,2.5,1.1,False)]:
        practical("GRAIN_ceiling_practical",xx,4.62,zz,ww,grain,war)
    box("GRAIN_status_strip",(4.5,3.82,4.025),(.045,.45,.028),GREEN,grain,.006)
    box("GRAIN_entry_switch",(5.42,1.32,1.58),(.11,.23,.06),METAL,grain,.012)
    box("GRAIN_entry_status",(5.351,1.38,1.58),(.018,.04,.03),GREEN,grain,0)
    GRAIN_ANCHORS={
        "GRAIN_R3_IN":[-6.045,3.20,-2.55],
        "GRAIN_R3_OUT":[6.045,4.40,-2.85],
        "GRAIN_R3_ECON":[5.15,-.535,-1.60],
        "GRAIN_R3_GOV":[4.85,6.055,-2.55],
    }
    for anchor_name,p in GRAIN_ANCHORS.items():
        anchor=group(anchor_name)
        anchor.parent=grain
        anchor.location=xyz(p)
        anchor["attachment_role"]=anchor_name.rsplit("_",1)[1]
        anchor["surface_binding"]="modeled metal socket on concrete/service surface"
        if anchor_name.endswith(("IN","OUT")):
            sign=-1 if p[0]<0 else 1
            box(anchor_name+"_backplate",(p[0]-sign*.035,p[1],p[2]),(.07,.31,.31),METAL,grain,.02)
            cylinder(anchor_name+"_collar",(p[0],p[1],p[2]),.102,.07,COPPER,grain,axis="X")
            cylinder(anchor_name+"_pin",(p[0]+sign*.04,p[1],p[2]),.051,.014,GREEN,grain,axis="X")
        else:
            sign=-1 if p[1]<0 else 1
            box(anchor_name+"_backplate",(p[0],p[1]-sign*.035,p[2]),(.31,.07,.31),METAL,grain,.02)
            cylinder(anchor_name+"_collar",(p[0],p[1],p[2]),.102,.07,COPPER,grain)
    for i in range(6):
        box("GRAIN_underfloor_rib",(-4.75+i*1.72,-.53,-.2),(.14,.18,6.8),METAL,grain,.018)
    for yv in (1.25,2.5,3.75):
        box("GRAIN_jamb_cast_joint",(-5.42,yv,4.016),(.70,.012,.012),DARK_CONCRETE,grain,0)
        box("GRAIN_jamb_cast_joint",(4.8,yv,4.016),(.48,.012,.012),DARK_CONCRETE,grain,0)

    def shell(parent,name,w,h,d,facade="slot",glazing=True,shift=0):
        """Substantial hollow module with a deliberately deep front reveal."""
        t = .38
        box(name+"_floor",(0,-t/2,0),(w,t,d),CONCRETE,parent,.045)
        box(name+"_roof",(0,h+t/2,0),(w+.18,t,d+.18),CONCRETE,parent,.045)
        box(name+"_rear",(0,h/2,-d/2+t/2),(w,h,t),DARK_CONCRETE,parent,.045)
        box(name+"_left_return",(-w/2+t/2,h/2,0),(t,h,d),CONCRETE,parent,.045)
        box(name+"_right_return",(w/2-t/2,h/2,0),(t,h,d),CONCRETE,parent,.045)
        bottom=.5 if facade=="bay" else .9
        header=.48 if facade=="bay" else h*.35
        box(name+"_sill",(0,bottom/2,d/2-.25),(w,bottom,.8),CONCRETE,parent,.035)
        box(name+"_lintel",(0,h-header/2,d/2-.25),(w,header,.8),CONCRETE,parent,.035)
        for xx in (-w/2+.32,w/2-.32):
            box(name+"_jamb",(xx,h/2,d/2-.25),(.64,h,.8),CONCRETE,parent,.035)
        opening_h=h-header-bottom
        if glazing:
            pane(name+"_window",shift,bottom+opening_h/2,d/2-.66,w-1.27,opening_h,parent,facade=="bay")
        practical(name+"_practical",-.25,h-.10,-.3,min(w-1.8,2.2),parent,facade=="bay")
        box(name+"_interior_worktop",(-.35,.91,-d*.15),(w*.54,.09,.65),WOOD,parent,.02)
        box(name+"_internal_left_pier",(-w*.25,1.50,-d*.35),(.14,3.0,.4),METAL,parent,.02)
        if h > 3:
            monitor(name+"_display",-.4,1.47,-d*.22,parent,.74,.44)

    kit=[]

    # Six reusable roots each have their own local origin. Arrangement is root's job.
    g=group("CLUSTER_R3_cantilever_archive")
    shell(g,"Archive_base",7.2,3.9,5.5,"bay",True)
    box("Archive_offset_upper_mass",(-1.9,4.85,-1.35),(3.5,1.25,3.4),DARK_CONCRETE,g,.06)
    box("Archive_asymmetric_side_buttress",(-3.8,1.8,-1.4),(1.1,4.6,3.2),CONCRETE,g,.06)
    box("Archive_outboard_canopy",(.8,3.58,3.15),(6.5,.24,1.4),METAL,g,.03)
    for xx in (-2.2,-.8,.6):
        for yy in (1.5,2.25,3.0):
            box("Archive_rear_shelf",(xx,yy,-2.13),(1.1,.09,.44),STEEL,g,.01)
            box("Archive_rear_case",(xx,yy+.24,-2.13),(.75,.36,.37),ARCHIVE,g,.018)
    for xx in (-3.0,-2.83):
        tube("Archive_service_copper",[(xx,-.6,-2.6),(xx,4.4,-2.6),(xx+1.4,4.4,-2.6)],.045,COPPER,g)
    kit.append(g)

    g=group("CLUSTER_R3_service_spine")
    box("Spine_primary_mass",(-.7,4.1,-.3),(3.6,8.2,4.0),DARK_CONCRETE,g,.07)
    box("Spine_offset_head",(.0,7.55,-.4),(4.8,1.15,4.3),CONCRETE,g,.055)
    box("Spine_low_shoulder",(2.0,1.2,-.85),(2.3,2.8,3.3),CONCRETE,g,.055)
    for yv in (1.3,3.6,5.9):
        box("Spine_deep_window_shadow",(-.9,yv,1.715),(2.25,.72,.10),BLACK,g,.005)
        for xx in (-1.76,-1.05,-.34):
            box("Spine_small_warm_window",(xx,yv,1.774),(.43,.24,.028),WARM,g,.005)
        box("Spine_window_lintel",(-.9,yv+.44,1.95),(2.7,.22,.58),CONCRETE,g,.025)
    for xx in (1.14,1.33,1.52):
        tube("Spine_copper_trunk",[(xx,-.5,2.02),(xx,6.6,2.02),(xx,6.9,1.75),(xx,6.9,-1.7)],.055,COPPER,g)
    for yv in np.arange(.4,7.8,.35):
        box("Spine_side_ladder_rung",(-2.6,float(yv),-.2),(.045,.038,.8),METAL,g,.006)
    for zz in (-.6,.2):
        box("Spine_side_ladder_rail",(-2.6,3.8,zz),(.05,7.8,.045),METAL,g,.006)
    box("Spine_roof_vent",(-.8,8.36,-.6),(1.4,.25,1.55),METAL,g,.025)
    for zz in np.arange(-1.25,.15,.16):
        box("Spine_roof_louver",(-.8,8.51,float(zz)),(1.3,.035,.07),STEEL,g,.005)
    kit.append(g)

    g=group("CLUSTER_R3_offset_duplex")
    shell(g,"Duplex_lower",6.3,3.5,5.2,"slot",True)
    # Upper wing uses a deep hollow room, never a dark image plane behind glass.
    box("Duplex_upper_floor",(-1.5,3.70,-1.12),(3.3,.30,4.4),CONCRETE,g,.045)
    box("Duplex_upper_roof",(-1.5,6.50,-1.12),(3.3,.30,4.4),CONCRETE,g,.045)
    box("Duplex_upper_rear",(-1.5,5.1,-3.17),(3.3,2.8,.30),DARK_CONCRETE,g,.045)
    for xx in (-3.0,0):
        box("Duplex_upper_side",(xx,5.1,-1.12),(.3,2.8,4.4),CONCRETE,g,.045)
    box("Duplex_upper_front_lintel",(-1.5,6.12,.82),(3.3,.48,.74),CONCRETE,g,.035)
    box("Duplex_upper_front_sill",(-1.5,4.08,.82),(3.3,.48,.74),CONCRETE,g,.035)
    pane("Duplex_upper_window",-1.5,5.1,.48,2.66,1.55,g,False)
    box("Duplex_upper_desk",(-1.5,4.46,-1.1),(1.8,.09,.65),WOOD,g,.02)
    box("Duplex_upper_equipment",(-1.65,4.8,-1.32),(.76,.5,.13),METAL,g,.02)
    practical("Duplex_upper_practical",-1.5,6.32,-1.1,1.35,g,True)
    box("Duplex_high_flying_beam",(.75,6.73,-.9),(5.6,.27,4.7),METAL,g,.03)
    box("Duplex_right_storage_wing",(2.9,2.0,-1.95),(2.25,4.25,3.2),DARK_CONCRETE,g,.06)
    for x0 in (2.2,2.6,3.0):
        tube("Duplex_copper_high",[(x0,.3,-3.68),(x0,4.45,-3.68),(x0-2,4.45,-3.68)],.04,COPPER,g)
    kit.append(g)

    g=group("CLUSTER_R3_review_lantern")
    shell(g,"Lantern_shell",5.1,3.8,5.2,"bay",True)
    box("Lantern_heavy_top",(-.6,4.38,-.3),(6.0,.55,5.9),CONCRETE,g,.06)
    box("Lantern_offset_underbody",(.65,-1.05,-.8),(3.3,1.35,3.4),DARK_CONCRETE,g,.055)
    box("Lantern_side_vertical_blade",(2.75,1.35,-.8),(.45,5.5,3.5),CONCRETE,g,.045)
    chair("Lantern_review_chair",.2,1.2,g)
    for xx in (-1.5,1.2):
        box("Lantern_underbody_light",(xx,-.46,1.45),(.20,.07,.05),WARM,g,.008)
    kit.append(g)

    g=group("CLUSTER_R3_split_transfer_hall")
    shell(g,"Transfer_hall",9.4,3.6,4.7,"slot",False)
    box("Transfer_massive_center_pier",(.7,1.8,2.17),(.95,3.6,1.05),CONCRETE,g,.04)
    pane("Transfer_left_glass",-2.0,1.87,1.70,3.6,1.92,g,True)
    pane("Transfer_right_glass",2.95,1.87,1.70,2.55,1.92,g,False)
    box("Transfer_rear_tower",(-3.15,4.35,-1.75),(2.4,1.65,2.6),DARK_CONCRETE,g,.055)
    box("Transfer_suspended_service",(3.2,-1.0,-.9),(2.7,1.4,2.8),DARK_CONCRETE,g,.05)
    for xx in (-4.2,-4.0,-3.8):
        tube("Transfer_copper_feeder",[(xx,-.4,1.6),(xx,-1.1,1.6),(xx+1.5,-1.65,1.6)],.035,COPPER,g)
    kit.append(g)

    g=group("CLUSTER_R3_solid_utility_stack")
    box("Utility_primary",(0,2.8,0),(5.1,5.6,4.8),DARK_CONCRETE,g,.075)
    box("Utility_recessed_top",(-.35,5.83,-.3),(4.2,.46,4.0),CONCRETE,g,.05)
    box("Utility_side_lobe",(-2.8,1.45,-.8),(1.7,3.6,3.3),CONCRETE,g,.055)
    box("Utility_small_entry_recess",(1.1,1.6,2.41),(1.55,2.6,.07),BLACK,g,.01)
    box("Utility_entry_lintel",(1.1,3.05,2.65),(2.0,.25,.7),CONCRETE,g,.03)
    for yv in (3.9,4.28,4.66):
        box("Utility_vent_recess",(-.4,yv,2.41),(2.8,.15,.08),METAL,g,.01)
        for xx in (-1.55,-.4,.75):
            box("Utility_tiny_status",(xx,yv,2.455),(.075,.045,.01),WARM,g,0)
    for xx in (2.6,2.8):
        tube("Utility_exposed_copper",[(xx,-.4,-1.3),(xx,4.7,-1.3),(xx,5.05,-.95),(xx,5.05,1.0)],.065,COPPER,g)
    box("Utility_roof_square_vent",(-.4,6.18,-.5),(1.5,.25,1.5),METAL,g,.03)
    for yv in (1.3,2.4,3.5,4.6):
        box("Utility_horizontal_seam",(0,yv,2.409),(5.0,.025,.014),CONCRETE,g,0)
    kit.append(g)

    def descendants(root):
        return [root] + list(root.children_recursive)

    def apply_modifiers():
        bpy.ops.object.select_all(action="DESELECT")
        for ob in list(bpy.data.objects):
            if ob.type == "MESH":
                bpy.context.view_layer.objects.active=ob
                ob.select_set(True)
                for mod in list(ob.modifiers):
                    bpy.ops.object.modifier_apply(modifier=mod.name)
                ob.select_set(False)

    def consolidate(root):
        """One mesh per material and named architecture root; minimizes browser draw calls."""
        buckets={}
        for ob in root.children_recursive:
            if ob.type=="MESH":
                key=tuple(mat.name for mat in ob.data.materials)
                buckets.setdefault(key,[]).append(ob)
        for materials,objects in buckets.items():
            bpy.ops.object.select_all(action="DESELECT")
            for ob in objects:
                ob.select_set(True)
            bpy.context.view_layer.objects.active=objects[0]
            if len(objects)>1:
                bpy.ops.object.join()
            merged=bpy.context.view_layer.objects.active
            merged.name=root.name+"__"+materials[0]
            merged.parent=root
            merged["component_count"]=len(objects)
            merged.select_set(False)

    apply_modifiers()
    for root in [grain]+kit:
        consolidate(root)

    def bounds(root):
        pts=[ob.matrix_world @ Vector(c) for ob in root.children_recursive if ob.type=="MESH" for c in ob.bound_box]
        mn=[min(p[i] for p in pts) for i in range(3)]
        mx=[max(p[i] for p in pts) for i in range(3)]
        return {"min":[mn[0],mn[2],-mx[1]],"max":[mx[0],mx[2],-mn[1]],"size":[mx[0]-mn[0],mx[2]-mn[2],mx[1]-mn[1]]}

    def stats(root):
        meshes=[o for o in root.children_recursive if o.type=="MESH"]
        tris=0
        for ob in meshes:
            ob.data.calc_loop_triangles()
            tris+=len(ob.data.loop_triangles)
        return {"name":root.name,"bounds":bounds(root),"mesh_nodes":len(meshes),"triangles":tris,
                "materials":sorted({m.name for ob in meshes for m in ob.data.materials}),
                "origin":"local root (0,0,0), finished floor at Y=0, front +Z"}

    def export(name, roots):
        bpy.ops.object.select_all(action="DESELECT")
        for root in roots:
            for ob in descendants(root):
                ob.select_set(True)
        bpy.ops.export_scene.gltf(filepath=str(OUT/name),export_format="GLB",use_selection=True,
           export_yup=True,export_apply=True,export_texcoords=True,export_normals=True,
           export_materials="EXPORT",export_image_format="AUTO",export_extras=True,
           export_cameras=False,export_lights=False,export_animations=False)
        bpy.ops.object.select_all(action="DESELECT")

    export("grain-room-r3.glb",[grain])
    export("cluster-kit-r3.glb",kit)
    metadata={"schemaVersion":1,"version":VERSION,"seed":SEED,"blender":bpy.app.version_string,
        "reconstructionStatus":"new reconstruction from immutable approved references; owner visual review pending",
        "axes":{"up":"+Y","right":"+X","front":"+Z","units":"meters"},
        "sourceFile":"build_assets.py","grain":{**stats(grain),"anchors":GRAIN_ANCHORS},"clusterRoots":[stats(g) for g in kit],
        "referenceFiles":{"approved-room.webp":"external immutable baseline","approved-world.jpg":"external immutable baseline"},
        "materials":{"emissiveGreen":"#4CFFA9","copperEmission":0,"glazing":"thin alpha 0.115, roughness 0.18; no opaque backing card behind GRAIN windows"},
        "files":{}}
    for filename in ["build_assets.py","grain-room-r3.glb","cluster-kit-r3.glb","concrete-neutral-r3.png","concrete-dark-r3.png","concrete-normal-r3.png"]:
        fp=(ROOT if filename=="build_assets.py" else OUT)/filename
        metadata["files"][filename]={"bytes":fp.stat().st_size,"sha256":hashlib.sha256(fp.read_bytes()).hexdigest()}
    (OUT/"asset-metadata-r3.json").write_text(json.dumps(metadata,indent=2)+"\n")
    print("ASSET_METADATA",json.dumps(metadata))

    if args.proof:
        for g in kit:
            for ob in descendants(g):
                ob.hide_render=True
        scene=bpy.context.scene
        scene.render.engine="CYCLES"
        scene.cycles.device="CPU"
        scene.cycles.samples=32
        scene.cycles.use_denoising=False  # Debian Blender build has no OpenImageDenoise.
        scene.render.resolution_x=1200
        scene.render.resolution_y=800
        scene.render.resolution_percentage=80
        scene.view_settings.view_transform="AgX"
        scene.view_settings.look="AgX - Medium High Contrast"
        scene.world.use_nodes=True
        scene.world.node_tree.nodes["Background"].inputs["Color"].default_value=(.085,.12,.14,1)
        scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value=.32
        def light(name,position,target,power,color,size):
            data=bpy.data.lights.new(name,"AREA")
            data.energy=power
            data.color=rgb(color)
            data.shape="DISK"
            data.size=size
            ob=bpy.data.objects.new(name,data)
            bpy.context.collection.objects.link(ob)
            ob.location=xyz(position)
            ob.rotation_euler=(xyz(target)-ob.location).to_track_quat("-Z","Y").to_euler()
            return ob
        light("Proof_soft_sky",(2,12,8),(0,2,0),2100,"#c6d7df",10)
        light("Proof_side_fill",(-8,7,1),(-2,2,0),1100,"#a7c4c9",7)
        light("GRAIN_workbench_practical",(-2.8,4.35,-.55),(-2.5,.7,.5),220,"#ffd09a",3)
        light("GRAIN_review_practical",(2.65,4.35,-.75),(3,.8,0),135,"#ffd3a3",2)
        light("GRAIN_front_green_practical",(-4.4,4.35,2.5),(-4,2,1.3),35,"#4CFFA9",1.1)
        camdata=bpy.data.cameras.new("GRAIN_proof_camera")
        cam=bpy.data.objects.new("GRAIN_proof_camera",camdata)
        bpy.context.collection.objects.link(cam)
        cam.location=xyz((13.8,9.1,17.3))
        target=xyz((0,2.0,0))
        cam.rotation_euler=(target-cam.location).to_track_quat("-Z","Y").to_euler()
        camdata.type="PERSP"
        camdata.lens=48
        scene.camera=cam
        scene.render.image_settings.file_format="PNG"
        scene.render.filepath=str(OUT/"grain-front-oblique-proof-r3.png")
        bpy.ops.wm.save_as_mainfile(filepath=str(OUT/"grain-cluster-r3.blend"))
        bpy.ops.render.render(write_still=True)
        cam.location=xyz((2.9,3.0,11.7))
        cam.rotation_euler=(xyz((-1,2,-.8))-cam.location).to_track_quat("-Z","Y").to_euler()
        camdata.lens=38
        scene.render.filepath=str(OUT/"grain-interior-proof-r3.png")
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    build_assets()

"""SPAWN GRAIN + architectural cluster kit, fidelity revision 5.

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
    VERSION = "spawn-grain-cluster-r5.0"
    SEED = 72634
    ROOT = Path(__file__).resolve().parent
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default=str(ROOT))
    parser.add_argument("--proof", action="store_true")
    parser.add_argument("--save-blend", action="store_true",
                        help="Save the editable source without rendering diagnostic images")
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
    for blur, amplitude in [(34, .008), (12, .009), (3, .010), (1, .007)]:
        noise = rng.normal(0, 1, (N, N))
        kernel = np.exp(-2 * math.pi**2 * blur**2 * (fx*fx + fy*fy))
        field = np.fft.ifft2(np.fft.fft2(noise) * kernel).real
        field /= max(field.std(), .0001)
        coarse += amplitude * field
    coarse += rng.normal(0, .009, (N, N))
    # Fine, gravity-directed weathering and cast-board impressions. Large cloudy
    # albedo blobs made every wall read as the same plaster rectangle at R3.
    column_noise = rng.normal(0, 1, N)
    column_noise = np.convolve(np.pad(column_noise, 9, mode="wrap"), np.ones(19)/19, mode="valid")[:N]
    column_noise /= max(column_noise.std(), .0001)
    streaks = column_noise[None, :] * np.linspace(.002, .010, N)[:, None]
    grain = np.clip(.345 + coarse + streaks, .23, .46)
    pores = rng.random((N, N)) < .022
    grain[pores] *= .68
    for row in (126, 254, 382):
        grain[row:row+1, :] *= .83
        grain[row+1:row+2, :] *= 1.035
    base_rgba = np.ones((N, N, 4), dtype=np.float32)
    base_rgba[:, :, :3] = grain[:, :, None] * np.array([1.0, 1.0, 1.0])
    concrete_image = image_from_array("Authored-neutral-concrete-seed-72634", base_rgba, "concrete-neutral-r3.png")
    dark_rgba = base_rgba.copy()
    dark_rgba[:, :, :3] *= .59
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
            normal_node.inputs["Strength"].default_value = .38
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
    METAL = material("Metal_anodized_charcoal", "#182328", .46, .72)
    STEEL = material("Steel_brushed_edge", "#627175", .4, .75)
    COPPER = material("Copper_natural_nonemissive", "#a9673e", .38, .8)
    WOOD = material("Desk_warm_birch", "#aa8b63", .66)
    PAPER = material("Archive_paper_ivory", "#c7c2ac", .85)
    ARCHIVE = material("Archive_case_oxide", "#6c7768", .62, .2)
    GREEN = material("SPAWN_green_4CFFA9_practical", "#4CFFA9", .3, emission=2.1)
    SCREEN = material("Screen_green_low_luminance", "#4CFFA9", .48, emission=.5)
    WARM = material("Practical_warm_amber", "#ffbe7c", .5, emission=2.4)
    # Alpha blending almost erased the panes, including their reflections.
    # A thin dielectric transmits the room while retaining an angle-dependent
    # physical surface. Use a closed, single-sided sheet, not stacked alpha cards.
    GLASS = material("Glass_thin_transmission_slate", "#f6f8fa", .035, 0)
    glass_bs = GLASS.node_tree.nodes.get("Principled BSDF")
    glass_bs.inputs["Transmission Weight"].default_value = 1.0
    glass_bs.inputs["IOR"].default_value = 1.46
    glass_bs.inputs["Coat Weight"].default_value = .22
    glass_bs.inputs["Coat Roughness"].default_value = .08
    GLASS.use_backface_culling = True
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
        boundaries = [cx-width/2, cx+width/2]
        if mullion:
            boundaries.insert(1,cx+width*.12)
        for left,right in zip(boundaries,boundaries[1:]):
            # Independent panes terminate at each frame. Their edge gaskets and
            # actual sill/reveal depth remain readable from oblique views.
            box(name+"_clear_glazing",((left+right)/2,cy,z),(right-left-.055,height-.05,.017),GLASS,parent,0)
            for py in (cy-height/2+.034,cy+height/2-.034):
                box(name+"_glazing_gasket",((left+right)/2,py,z+.014),(right-left-.04,.018,.035),BLACK,parent,0)
        for px in boundaries:
            box(name+"_vertical_frame",(px,cy,z+.025),(.065,height+.07,.15),METAL,parent,.008)
            for dx in (-.041,.041):
                box(name+"_vertical_gasket",(px+dx,cy,z+.014),(.018,height-.04,.035),BLACK,parent,0)
        for py in (cy-height/2,cy+height/2):
            box(name+"_horizontal_frame",(cx,py,z+.025),(width+.1,.065,.15),METAL,parent,.008)
            box(name+"_horizontal_reveal_liner",(cx,py,z-.09),(width+.14,.028,.23),STEEL,parent,.004)
        for px in (cx-width/2-.018,cx+width/2+.018):
            box(name+"_reveal_liner",(px,cy,z-.09),(.035,height+.12,.23),STEEL,parent,.005)
        box(name+"_projecting_sill",(cx,cy-height/2-.045,z+.10),(width+.20,.045,.31),METAL,parent,.005)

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
    # Glazing is recessed behind the structural reveal. Keep the established
    # central window bay open across the full fixed Interior camera frustum;
    # added central sidelights were rejected after an actual camera comparison.
    # Circulation uses the established side entry, not this window bay.
    pane("GRAIN_left_recessed_glass",-3.84,2.36,3.01,2.38,3.52,grain,True)
    pane("GRAIN_review_recessed_glass",3.36,2.36,3.01,2.26,3.52,grain,False)
    box("GRAIN_open_bay_head_track",(-.50,4.16,2.98),(4.24,.10,.22),METAL,grain,.01)
    box("GRAIN_open_bay_sill_track",(-.50,.676,2.98),(4.24,.012,.15),METAL,grain,.003)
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
    # Fine construction layers bring the occupied bay into the reference's
    # industrial scale without replacing the modeled interior with decoration.
    box("GRAIN_roof_shadow_reveal",(-.35,4.65,3.98),(10.9,.065,.13),METAL,grain,.008)
    box("GRAIN_roof_drip_edge",(-.35,5.235,4.10),(11.25,.045,.10),STEEL,grain,.006)
    box("GRAIN_front_floor_drip",(-.35,-.44,3.95),(11.2,.055,.14),METAL,grain,.008)
    for xx in (-5.42,4.8):
        for yy in (.95,2.4,3.85):
            cylinder("GRAIN_cast_tie_recess",(xx,yy,4.018),.022,.009,METAL,grain,axis="Z",vertices=10)
    for xx in (-4.1,3.7):
        tube("GRAIN_underslung_diagonal",[(xx,-.47,3.4),(xx,-1.13,-2.6)],.055,METAL,grain,sides=6)
    box("GRAIN_side_equipment_recess",(-6.015,2.1,-1.3),(.045,1.15,2.3),METAL,grain,.012)
    for yy in np.arange(1.65,2.58,.13):
        box("GRAIN_side_equipment_louver",(-6.05,float(yy),-1.3),(.05,.035,2.1),STEEL,grain,.004)
    for zz in (-2.9,-1.6,-.3,1.0):
        box("GRAIN_side_formwork_joint",(-6.008,2.35,zz),(.012,4.55,.012),DARK_CONCRETE,grain,0)
    # A few distinct ceiling services are visible through the glazing.
    for xx in (-4.95,.15):
        box("GRAIN_ceiling_cable_tray",(xx,4.45,-.55),(.14,.09,5.3),METAL,grain,.008)
    for zz in (-2.3,-.65,1.0):
        box("GRAIN_ceiling_cross_service",(-2.4,4.44,zz),(5.2,.055,.10),STEEL,grain,.006)

    def shell(parent,name,w,h,d,facade="slot",glazing=True,shift=0,side_open=False):
        """Hollow architectural envelope; different bay and slit proportions.

        The slender, recessed metal window sits within structural returns,
        rather than a thick white frame repeated around every module.
        """
        t = .27
        box(name+"_floor",(0,-t/2,0),(w+.18,t,d+.15),CONCRETE,parent,.035)
        box(name+"_roof",(-.08,h+t/2,-.08),(w+.34,t,d+.34),CONCRETE,parent,.035)
        box(name+"_rear",(0,h/2,-d/2+t/2),(w,h,t),DARK_CONCRETE,parent,.03)
        box(name+"_left_return",(-w/2+t/2,h/2,0),(t,h,d),CONCRETE,parent,.035)
        if not side_open:
            box(name+"_right_return",(w/2-t/2,h/2,0),(t,h,d),DARK_CONCRETE,parent,.035)
        else:
            # A true glazed side, with floor/ceiling and deep rear still visible.
            for yy in (.22,h-.16):
                box(name+"_side_rail",(w/2-.08,yy,0),(.12,.12,d),METAL,parent,.01)
            box(name+"_side_glass",(w/2-.12,h/2,0),(.017,h-.5,d-.56),GLASS,parent,0)
            for zz in (-d/2+.2,0,d/2-.20):
                box(name+"_side_mullion",(w/2-.10,h/2,zz),(.07,h-.3,.055),METAL,parent,.006)
        bottom=.24 if facade=="bay" else h*.43
        header=.28 if facade=="bay" else h*.33
        box(name+"_sill",(0,bottom/2,d/2-.15),(w,bottom,.55),CONCRETE,parent,.025)
        box(name+"_lintel",(0,h-header/2,d/2-.15),(w,header,.55),DARK_CONCRETE if facade=="slot" else CONCRETE,parent,.025)
        for xx in (-w/2+.16,w/2-.16):
            box(name+"_jamb",(xx,h/2,d/2-.15),(.32,h,.55),CONCRETE,parent,.025)
        opening_h=h-header-bottom
        if glazing:
            pane(name+"_window",shift,bottom+opening_h/2,d/2-.43,w-.66,opening_h,parent,facade=="bay")
        box(name+"_floor_surface",(0,.012,-.08),(w-.6,.025,d-.56),FLOOR,parent,0)
        practical(name+"_practical",-.25,h-.08,-.3,min(w-1.0,2.5),parent,facade=="bay")
        box(name+"_interior_worktop",(-.35,.91,-d*.15),(w*.54,.09,.65),WOOD,parent,.02)
        for xx in (-w*.26,w*.18):
            box(name+"_desk_leg",(xx,.43,-d*.15),(.05,.86,.45),METAL,parent,.008)
        box(name+"_internal_left_pier",(-w*.25,1.50,-d*.35),(.12,3.0,.3),METAL,parent,.015)
        if h > 3:
            monitor(name+"_display",-.4,1.47,-d*.22,parent,.74,.44)

    def cast_details(name,parent,w,h,z,xcenter=0):
        """Millimetre joints and tie recesses break up slab scale, not color."""
        for yv in np.arange(1.15,h,1.25):
            box(name+"_horizontal_joint",(xcenter,float(yv),z),(w,.014,.010),METAL,parent,0)
        for xx in np.arange(-w/2+.43,w/2,.95):
            for yy in (.48,h-.48):
                cylinder(name+"_form_tie",(xcenter+float(xx),yy,z+.006),.018,.007,METAL,parent,axis="Z",vertices=8)

    def rooftop_plant(name,parent,x,y,z,w=1.2,d=1.3):
        box(name+"_curb",(x,y-.08,z),(w+.18,.18,d+.18),DARK_CONCRETE,parent,.025)
        box(name+"_equipment",(x,y+.18,z),(w,.35,d),METAL,parent,.035)
        for zz in np.arange(z-d*.4,z+d*.4+.05,.17):
            box(name+"_louver",(x,y+.37,float(zz)),(w*.88,.025,.065),STEEL,parent,.004)
        tube(name+"_feeder",[(x+w*.4,y-.07,z),(x+w*.4,y+.1,z+d*.65),(x+w*.7,y+.1,z+d*.65)],.035,COPPER,parent)

    def bracket(name,parent,a,b,r=.055):
        tube(name,[a,b],r,METAL,parent,sides=6)

    def landing(name,parent,x,y,z,w,d):
        box(name+"_deck",(x,y,z),(w,.12,d),METAL,parent,.015)
        for zz in (z-d*.44,z+d*.44):
            box(name+"_top_rail",(x,y+1.0,zz),(w,.04,.04),STEEL,parent,.006)
            for xx in (x-w*.45,x,x+w*.45):
                box(name+"_post",(xx,y+.5,zz),(.04,1.0,.04),METAL,parent,.005)
        for xx in (x-w*.38,x+w*.38):
            bracket(name+"_support",parent,(xx,y-.06,z+d*.42),(xx,y-1.1,z-d*.4))

    KIT_ANCHORS={}
    def sockets(parent,w,h,d):
        positions={"IN":[-w/2-.04,h*.45,-d*.24],"OUT":[w/2+.04,h*.70,-d*.24],"ECON":[w*.35,-.48,-d*.28]}
        KIT_ANCHORS[parent.name]=positions
        parent["attachment_sockets"]=json.dumps(positions,sort_keys=True)
        for role,p in positions.items():
            anchor=group(parent.name+"_"+role)
            anchor.parent=parent;anchor.location=xyz(p)
            anchor["attachment_role"]=role
            if role=="ECON":
                # The under-slung collar joins the real floor/body rather than
                # floating beneath it when a root has no conventional slab.
                box(parent.name+"_economy_bracket",(p[0],-.19,p[2]),(.4,.58,.35),METAL,parent,.02)
                cylinder(parent.name+"_economy_collar",p,.09,.06,COPPER,parent)
            else:
                direction=-1 if role=="IN" else 1
                if parent.name.endswith("service_spine") and role=="OUT":
                    box(parent.name+"_outboard_socket_support",(1.78,p[1],p[2]),(1.38,.16,.32),METAL,parent,.016)
                    tube(parent.name+"_outboard_socket_brace",[(2.35,p[1]-.12,p[2]),(1.02,p[1]-.85,p[2])],.045,STEEL,parent,sides=6)
                elif parent.name.endswith("review_lantern"):
                    # Glazed side gets a roof-to-floor structural service bar.
                    box(parent.name+"_side_socket_stile",(p[0]-direction*.12,h*.5,p[2]),(.09,h,.12),METAL,parent,.01)
                    box(parent.name+"_side_socket_standoff",(p[0]-direction*.06,p[1],p[2]),(.20,.13,.17),METAL,parent,.01)
                else:
                    box(parent.name+"_socket_standoff",(p[0]-direction*.13,p[1],p[2]),(.29,.13,.17),METAL,parent,.01)
                box(parent.name+"_work_mount",(p[0]-direction*.04,p[1],p[2]),(.08,.30,.34),METAL,parent,.02)
                cylinder(parent.name+"_work_socket",p,.09,.08,COPPER,parent,axis="X")
                cylinder(parent.name+"_work_terminal",(p[0]+direction*.05,p[1],p[2]),.047,.018,GREEN,parent,axis="X")

    kit=[]

    # The kit deliberately alternates solid masses, narrow apertures, and rare
    # panoramic studios. They are roots of different architectural silhouettes,
    # not six changes of decoration around the same rectangular window.
    g=group("CLUSTER_R3_cantilever_archive")
    shell(g,"Archive_base",7.2,3.65,5.5,"bay",True)
    # An offset heavy service core and blade balance the thin forward slab.
    box("Archive_tall_rear_core",(-2.35,3.0,-2.65),(2.7,6.0,1.3),DARK_CONCRETE,g,.045)
    box("Archive_rear_cap",(-2.35,6.16,-2.65),(3.05,.28,1.65),CONCRETE,g,.035)
    box("Archive_front_blade",(-3.58,1.75,2.52),(.33,4.3,1.0),CONCRETE,g,.035)
    box("Archive_flying_floor",(.70,-.31,.85),(8.8,.22,6.1),CONCRETE,g,.03)
    box("Archive_canopy",(.9,3.92,1.25),(8.1,.15,5.1),METAL,g,.018)
    for xx in (-2.5,2.6):
        bracket("Archive_cantilever_strut",g,(xx,-.42,3.70),(xx,-1.23,-1.8),.065)
    for col,xx in enumerate((-2.35,-.75,.85,2.40)):
        for row,yy in enumerate((.65,1.40,2.15,2.90)):
            box("Archive_rear_shelf",(xx,yy,-1.94),(1.35,.055,.55),STEEL,g,.008)
            for offset in (-.34,.28):
                box("Archive_rear_case",(xx+offset,yy+.25,-1.93),(.49,.43,.43),PAPER if (row+col)%2 else ARCHIVE,g,.015)
                box("Archive_case_label",(xx+offset,yy+.24,-1.709),(.19,.07,.011),PAPER,g,0)
        for dx in (-.68,.68):
            box("Archive_shelf_upright",(xx+dx,1.75,-1.94),(.035,3.5,.55),METAL,g,.005)
    # A side-return console makes parallax readable through the large pane.
    box("Archive_side_console",(-2.75,.88,.10),(1.0,.10,1.8),WOOD,g,.02)
    for zz in (-.6,.75):
        box("Archive_side_console_leg",(-2.75,.42,zz),(.72,.84,.04),METAL,g,.006)
    box("Archive_work_evidence",(-2.65,.965,.15),(.65,.055,.65),PAPER,g,.008)
    chair("Archive_work_chair",.1,.9,g)
    for xx in (-3.0,-2.83):
        tube("Archive_service_copper",[(xx,-.5,-2.9),(xx,5.5,-2.9),(xx+1.4,5.5,-2.9)],.04,COPPER,g)
    rooftop_plant("Archive_roof_plant",g,.8,4.03,-1.8,1.4,1.2)
    cast_details("Archive_cast",g,2.4,5.7,-1.99,-2.35)
    sockets(g,7.2,3.65,5.5);kit.append(g)

    g=group("CLUSTER_R3_service_spine")
    # A recessed service elevation: the rear body stops behind the openings,
    # and the segmented front forms actual 0.55 m deep bays.
    box("Spine_primary_rear_mass",(-.65,4.1,-.68),(2.85,8.2,3.04),DARK_CONCRETE,g,.05)
    box("Spine_left_face_pier",(-1.94,4.1,1.17),(.27,8.2,.66),CONCRETE,g,.025)
    box("Spine_right_face_pier",(.40,4.1,1.17),(.75,8.2,.66),DARK_CONCRETE,g,.025)
    window_rows=(1.2,2.0,3.5,4.3,5.8,6.6)
    face_bottom=0
    for yv in (*window_rows,8.38):
        face_top=yv-.18
        if face_top>face_bottom:
            box("Spine_front_spandrel",(-.89,(face_bottom+face_top)/2,1.17),(1.82,face_top-face_bottom,.66),DARK_CONCRETE,g,.018)
        face_bottom=yv+.18
    # Split vertical ribs create a stepped silhouette, not one monolithic bar.
    box("Spine_left_rib",(-2.25,3.25,-.9),(.48,6.9,3.8),CONCRETE,g,.035)
    box("Spine_right_high_rib",(.96,5.15,-.75),(.36,7.1,3.5),CONCRETE,g,.03)
    box("Spine_offset_head",(-.28,8.25,-.8),(4.4,.34,4.4),CONCRETE,g,.03)
    box("Spine_low_shoulder",(1.85,1.05,-1.05),(2.45,2.45,3.15),DARK_CONCRETE,g,.04)
    box("Spine_shoulder_cap",(1.85,2.39,-1.05),(2.70,.24,3.45),CONCRETE,g,.03)
    for row,yv in enumerate(window_rows):
        box("Spine_recessed_service_back",(-.89,yv,.861),(1.82,.36,.04),METAL,g,.005)
        for index,xx in enumerate((-1.42,-.84,-.26)):
            if (row+index)%5 != 0:
                box("Spine_recessed_warm_indicator",(xx,yv,.891),(.16,.075,.015),WARM,g,.003)
        for xx in (-1.56,-.99,-.42):
            box("Spine_service_bay_fin",(xx,yv,1.12),(.035,.32,.44),STEEL,g,.004)
        box("Spine_window_drip",(-.85,yv+.22,1.61),(2.13,.07,.40),METAL,g,.01)
    for xx in (1.22,1.39,1.56):
        tube("Spine_copper_trunk",[(xx,-.5,1.5),(xx,6.6,1.5),(xx,7.2,1.15),(xx,7.2,-1.7)],.042,COPPER,g)
    for yv in np.arange(.25,7.8,.35):
        box("Spine_ladder_rung",(-2.55,float(yv),-.2),(.04,.035,.72),METAL,g,.004)
    for zz in (-.56,.16):
        box("Spine_ladder_rail",(-2.55,3.8,zz),(.04,7.8,.04),STEEL,g,.004)
    landing("Spine_inspection_gantry",g,-.8,4.77,1.98,3.25,.75)
    rooftop_plant("Spine_roof_vent",g,-.8,8.51,-.6,1.4,1.55)
    cylinder("Spine_roof_antenna",(-1.65,9.0,-1.65),.022,1.0,STEEL,g,vertices=8)
    sockets(g,4.8,8.2,4.0);kit.append(g)

    g=group("CLUSTER_R3_offset_duplex")
    shell(g,"Duplex_lower",6.3,3.2,5.2,"slot",True)
    # Upper studio projects away from a solid lower wing: an intentional elbow.
    box("Duplex_upper_floor",(-1.75,3.43,-.05),(3.3,.27,5.3),CONCRETE,g,.035)
    box("Duplex_upper_roof",(-1.75,6.18,-.05),(3.6,.26,5.6),METAL,g,.025)
    box("Duplex_upper_rear",(-1.75,4.83,-2.55),(3.3,2.65,.30),DARK_CONCRETE,g,.035)
    for xx in (-3.25,-.25):
        box("Duplex_upper_side",(xx,4.83,-.05),(.30,2.65,5.3),CONCRETE,g,.035)
    box("Duplex_upper_lintel",(-1.75,5.91,2.35),(3.3,.32,.60),CONCRETE,g,.025)
    box("Duplex_upper_sill",(-1.75,3.73,2.35),(3.3,.32,.60),CONCRETE,g,.025)
    pane("Duplex_upper_window",-1.75,4.82,2.03,2.68,1.86,g,False)
    box("Duplex_upper_desk",(-1.75,4.25,.15),(1.8,.08,.65),WOOD,g,.02)
    box("Duplex_upper_equipment",(-1.85,4.59,-.07),(.76,.5,.13),METAL,g,.02)
    practical("Duplex_upper_practical",-1.75,6.00,-.1,1.6,g,True)
    box("Duplex_storage_wing",(2.63,2.2,-1.70),(2.25,4.4,3.5),DARK_CONCRETE,g,.045)
    box("Duplex_storage_overcap",(2.5,4.52,-1.7),(2.75,.23,3.85),CONCRETE,g,.03)
    for yy in np.arange(.7,3.9,.42):
        box("Duplex_side_louver",(3.79,float(yy),-1.7),(.08,.06,2.7),STEEL,g,.006)
    for x0 in (2.2,2.38,2.56):
        tube("Duplex_copper_high",[(x0,-.3,-3.5),(x0,4.65,-3.5),(x0-2,4.65,-3.5)],.038,COPPER,g)
    bracket("Duplex_under_cantilever",g,(-3.0,3.25,2.55),(-3.0,2.2,-1.0),.07)
    cast_details("Duplex_lower_cast",g,5.6,1.35,2.738)
    sockets(g,6.3,3.2,5.2);kit.append(g)

    g=group("CLUSTER_R3_review_lantern")
    shell(g,"Lantern_shell",5.1,3.8,5.2,"bay",True,side_open=True)
    # The warm studio is an occasional open counterpoint to closed service mass.
    box("Lantern_dark_floating_roof",(-.35,4.10,-.2),(5.9,.30,5.8),METAL,g,.035)
    box("Lantern_side_vertical_blade",(-2.83,1.90,-.65),(.34,5.2,3.85),CONCRETE,g,.035)
    box("Lantern_offset_underbody",(.65,-.9,-1.1),(2.9,1.05,2.9),DARK_CONCRETE,g,.035)
    for xx in (-1.75,1.75):
        bracket("Lantern_underslung_support",g,(xx,-.22,2.35),(xx,-1.27,-1.7),.06)
    chair("Lantern_review_chair",.2,1.15,g)
    desk("Lantern_side_desk",1.3,-.55,1.3,.7,g)
    box("Lantern_back_inset_panel",(.35,2.3,-2.445),(2.4,1.3,.03),WOOD,g,.008)
    # The left return is seen strongly from oblique cameras. Model a deep
    # stepped storage console there so it reads as a room, not a gray card.
    box("Lantern_side_console",(-1.88,.98,.15),(1.05,.10,2.6),WOOD,g,.018)
    box("Lantern_side_console_cabinet",(-2.04,.48,-.55),(.70,.92,1.05),DARK_CONCRETE,g,.02)
    for zz in (-.7,.1,.9):
        box("Lantern_return_shelf",(-2.18,2.25,zz),(.55,.05,.65),STEEL,g,.008)
        box("Lantern_return_sample_case",(-2.18,2.48,zz),(.45,.39,.47),PAPER,g,.012)
    box("Lantern_review_paper",(-1.90,1.045,.7),(.65,.025,.8),PAPER,g,.006)
    for xx in (-1.45,1.3):
        box("Lantern_underbody_light",(xx,-.22,2.13),(.14,.045,.035),WARM,g,.005)
    rooftop_plant("Lantern_roof_plant",g,-1.1,4.34,-1.4,1.0,1.1)
    sockets(g,5.1,3.8,5.2);kit.append(g)

    g=group("CLUSTER_R3_split_transfer_hall")
    # Low closed horizontal volume; narrow windows resist the repeated bay motif.
    shell(g,"Transfer_hall",10.0,2.75,4.7,"slot",False)
    box("Transfer_center_solid_pier",(1.1,1.4,2.19),(1.45,2.8,.66),DARK_CONCRETE,g,.03)
    pane("Transfer_left_slot",-2.05,1.50,1.92,3.95,.59,g,True)
    pane("Transfer_right_slot",3.25,1.50,1.92,2.4,.59,g,False)
    box("Transfer_offset_rear_head",(-3.65,3.5,-1.65),(2.7,1.25,2.7),DARK_CONCRETE,g,.04)
    box("Transfer_rear_head_cap",(-3.65,4.19,-1.65),(3.0,.16,3.0),CONCRETE,g,.03)
    box("Transfer_thin_long_canopy",(.15,2.90,.5),(10.7,.14,4.1),METAL,g,.02)
    box("Transfer_suspended_service",(3.2,-.78,-1.0),(2.2,1.0,2.7),DARK_CONCRETE,g,.035)
    for xx in (-3.8,-.8,2.2):
        bracket("Transfer_underbeam",g,(xx,-.25,2.1),(xx,-.78,-2.0),.075)
    for xx in (-4.45,-4.29,-4.13):
        tube("Transfer_copper_feeder",[(xx,-.2,1.6),(xx,-1.0,1.6),(xx+1.7,-1.45,1.6)],.035,COPPER,g)
    landing("Transfer_side_gantry",g,3.3,.15,-2.75,3.1,.7)
    cast_details("Transfer_front_cast",g,9.5,1.18,2.478)
    sockets(g,10.0,2.75,4.7);kit.append(g)

    g=group("CLUSTER_R3_solid_utility_stack")
    # Mostly solid utility enclosure with asymmetric blades and precise pin lights.
    # The utility face has a full-height access recess and a separate deep vent
    # bank. Concrete piers and lintels enclose real cavities instead of decals.
    box("Utility_rear_body",(.1,2.65,-.45),(4.6,5.3,3.8),DARK_CONCRETE,g,.05)
    box("Utility_left_front_pier",(-1.91,2.65,1.80),(.58,5.3,.70),CONCRETE,g,.03)
    box("Utility_right_front_pier",(2.12,2.65,1.80),(.56,5.3,.70),DARK_CONCRETE,g,.03)
    box("Utility_front_center_pier",(.40,2.65,1.80),(.30,5.3,.70),CONCRETE,g,.025)
    box("Utility_left_solid_base",(-.685,1.50,1.80),(1.87,3.0,.70),DARK_CONCRETE,g,.03)
    box("Utility_left_upper_lintel",(-.685,5.02,1.80),(1.87,.56,.70),CONCRETE,g,.025)
    box("Utility_entry_header",(1.195,4.04,1.80),(1.29,2.52,.70),DARK_CONCRETE,g,.03)
    box("Utility_entry_threshold",(1.195,.115,1.80),(1.29,.23,.70),CONCRETE,g,.018)
    box("Utility_left_vertical_blade",(-2.52,2.9,-.30),(.42,6.15,4.7),CONCRETE,g,.035)
    box("Utility_offset_upper_blade",(.2,5.52,-.45),(4.6,.25,4.75),CONCRETE,g,.03)
    box("Utility_side_lobe",(-2.8,.8,-.8),(1.65,1.9,3.2),DARK_CONCRETE,g,.035)
    box("Utility_lobe_cap",(-2.8,1.87,-.8),(1.9,.24,3.45),CONCRETE,g,.025)
    box("Utility_entry_recess",(1.195,1.50,1.49),(1.18,2.45,.055),METAL,g,.012)
    box("Utility_entry_lintel",(1.195,2.85,2.29),(1.50,.16,.43),METAL,g,.018)
    box("Utility_entry_leaf",(1.195,1.49,1.535),(1.02,2.30,.035),BLACK,g,.008)
    box("Utility_entry_handle",(1.55,1.42,1.63),(.035,.34,.065),STEEL,g,.005)
    box("Utility_entry_status",(.78,2.47,1.575),(.07,.08,.015),WARM,g,0)
    box("Utility_vent_back",(-.685,3.87,1.48),(1.87,1.74,.04),BLACK,g,.005)
    for yy in np.arange(3.13,4.70,.22):
        box("Utility_recessed_vent_blade",(-.685,float(yy),1.79),(1.78,.055,.46),METAL,g,.006)
    for row,yv in enumerate((3.45,3.94,4.43)):
        for col,xx in enumerate((-1.30,-.72,-.14)):
            if (row+col)%3 != 1:
                box("Utility_status",(xx,yv,1.515),(.085,.045,.01),WARM,g,0)
    for xx in (2.48,2.65):
        tube("Utility_exposed_copper",[(xx,-.4,-1.3),(xx,4.7,-1.3),(xx,5.06,-.95),(xx,5.06,1.0)],.052,COPPER,g)
    rooftop_plant("Utility_roof_vent",g,-.4,5.77,-.55,1.5,1.6)
    cylinder("Utility_roof_exhaust",(1.1,6.1,-1.2),.26,.65,METAL,g,vertices=20)
    cylinder("Utility_roof_exhaust_cap",(1.1,6.46,-1.2),.34,.08,STEEL,g,vertices=20)
    cast_details("Utility_base_cast",g,1.76,2.94,2.157,-.685)
    # Off-center roof plant and a tall rear service chimney distinguish this
    # compact volume from the thin, articulated service spine and long halls.
    box("Utility_rear_service_chimney",(1.50,5.62,-1.50),(.63,1.32,.82),DARK_CONCRETE,g,.035)
    box("Utility_chimney_cap",(1.50,6.32,-1.50),(.83,.12,1.02),STEEL,g,.018)
    for zz in (-1.4,.1,1.4):
        box("Utility_side_recess_fin",(2.43,2.65,zz),(.11,4.5,.07),METAL,g,.008)
    sockets(g,5.1,5.6,4.8);kit.append(g)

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
        "sourceFile":"build_assets.py","grain":{**stats(grain),"anchors":GRAIN_ANCHORS},"clusterRoots":[{**stats(g),"anchors":KIT_ANCHORS[g.name]} for g in kit],
        "referenceFiles":{"approved-room.webp":"external immutable baseline","approved-world.jpg":"external immutable baseline"},
        "materials":{"emissiveGreen":"#4CFFA9","copperEmission":0,"glazing":"thin-sheet single-sided dielectric; transmission 1.0, IOR 1.46, roughness 0.035, near-white #f6f8fa, clearcoat 0.22; opaque alpha with physical transmission, individually framed panes and modeled interiors; no volumetric thickness extension"},
        "files":{}}
    for filename in ["build_assets.py","grain-room-r3.glb","cluster-kit-r3.glb","concrete-neutral-r3.png","concrete-dark-r3.png","concrete-normal-r3.png"]:
        fp=(ROOT if filename=="build_assets.py" else OUT)/filename
        metadata["files"][filename]={"bytes":fp.stat().st_size,"sha256":hashlib.sha256(fp.read_bytes()).hexdigest()}
    (OUT/"asset-metadata-r3.json").write_text(json.dumps(metadata,indent=2)+"\n")
    print("ASSET_METADATA",json.dumps(metadata))

    if args.save_blend and not args.proof:
        # Retain the full visible asset library without coupling source saving
        # to optional diagnostic renders or their hidden-kit state.
        bpy.ops.wm.save_as_mainfile(filepath=str(OUT/"grain-cluster-r3.blend"))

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

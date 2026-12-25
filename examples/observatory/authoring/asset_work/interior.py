"""SPLICE-01: a furnished, physical shot-planning interior.

Blender coordinates: X right, Y towards the back wall, Z up.  Nothing in this
module saves, exports, lights, or otherwise resets the integrating scene.
Call ``build_interior(api)``; the returned empty owns every created object.
"""

import math
import random
from pathlib import Path

import bpy
from mathutils import Vector


def build_interior(api):
    rng = random.Random(1041)
    pi = math.pi
    mats = api.mat
    root = api.group("INT_SPLICE_01_INTERIOR")

    # One byte-identical source image supplies all printed/display artwork.
    # Cropping happens solely through per-face UVs; the source is never edited.
    reference_path = Path(__file__).resolve().parent / "reference" / "splice-reference.png"
    reference_material = None
    reference_image = None
    screen_region = (1347, 224, 1592, 328)  # excludes perforations and play button
    shot_regions = (
        (676, 560, 737, 587),
        (740, 559, 800, 586),
        (676, 596, 737, 623),
        (740, 595, 800, 623),
        (676, 632, 737, 657),
        # The concept's lower-right print is covered by the foreground director.
        # Use clean artwork from its larger preview instead of printing that
        # unrelated foreground torso onto the physical board.
        screen_region,
    )
    if reference_path.is_file():
        try:
            reference_image = bpy.data.images.load(str(reference_path), check_existing=True)
            reference_image.name = "INT_Source_Concept_Unmodified"
            reference_image.colorspace_settings.name = "sRGB"
            reference_image.pack()
            reference_material = bpy.data.materials.get("INT_MAT_ReferenceStill_NonEmissive")
            if reference_material is None:
                reference_material = bpy.data.materials.new("INT_MAT_ReferenceStill_NonEmissive")
            reference_material.use_nodes = True
            reference_material.diffuse_color = (.45, .45, .45, 1)
            nodes = reference_material.node_tree.nodes
            links = reference_material.node_tree.links
            nodes.clear()
            output = nodes.new("ShaderNodeOutputMaterial")
            surface = nodes.new("ShaderNodeBsdfPrincipled")
            surface.inputs["Metallic"].default_value = 0
            surface.inputs["Roughness"].default_value = .82
            surface.inputs["Specular IOR Level"].default_value = .15
            surface.inputs["Emission Color"].default_value = (0, 0, 0, 1)
            surface.inputs["Emission Strength"].default_value = 0
            texture = nodes.new("ShaderNodeTexImage")
            texture.image = reference_image
            texture.interpolation = "Linear"
            texture.extension = "CLIP"
            links.new(texture.outputs["Color"], surface.inputs["Base Color"])
            links.new(surface.outputs["BSDF"], output.inputs["Surface"])
            reference_material["reference_source"] = "Unmodified supplied SPLICE concept; regions selected with UV coordinates"
            reference_material["emission_strength"] = 0.0
            root["artwork_source"] = "reference/splice-reference.png"
        except (RuntimeError, OSError):
            # A relocated module remains buildable without the optional source.
            # Its physical frames survive and the original geometric studies
            # below provide a deliberate offline fallback.
            reference_material = None
            reference_image = None

    def group(name, parent=None):
        ob = api.group("INT_" + name)
        api.parent(ob, parent or root)
        return ob

    def box(name, loc, dims, mat="metal", bevel=.025, parent=None):
        ob = api.box("INT_" + name, loc, dims, mats[mat], bevel=bevel)
        api.parent(ob, parent or root)
        # Tiny paper edges, keys and book labels do not need a production shell's
        # corner tessellation. Keep the geometric detail, spend facets on silhouette.
        for modifier in ob.modifiers:
            if modifier.type == "BEVEL":
                modifier.segments = 1 if min(dims) < .045 else 2
        return ob

    def cyl(name, loc, radius, depth, mat="metal", axis="Z", vertices=24, parent=None):
        ob = api.cyl("INT_" + name, loc, radius, depth, mats[mat], axis=axis, vertices=vertices)
        api.parent(ob, parent or root)
        # Set these after parenting as well: some host APIs preserve a not-yet-
        # evaluated matrix_world and can otherwise discard a new rotation.
        ob.location = loc
        ob.rotation_euler = (0, pi / 2, 0) if axis.upper() == "X" else ((pi / 2, 0, 0) if axis.upper() == "Y" else (0, 0, 0))
        for modifier in ob.modifiers:
            if modifier.type == "BEVEL":
                modifier.segments = 1 if radius < .045 or depth < .032 else 2
        return ob

    def pipe(name, pts, radius=.018, mat="metal", parent=None):
        ob = api.pipe("INT_" + name, pts, radius, mats[mat])
        api.parent(ob, parent or root)
        ob.data.resolution_u = 1 if len(pts) == 2 else 4
        ob.data.bevel_resolution = 1 if radius < .020 else 2
        return ob

    def label(name, body, loc, size=.07, mat="paper", parent=None, rotation=(pi / 2, 0, 0)):
        ob = api.text("INT_" + name, body, loc, size, mats[mat], rotation=rotation)
        if hasattr(ob.data, "resolution_u"):
            ob.data.resolution_u = 1
        if hasattr(ob.data, "extrude"):
            ob.data.extrude = .0004
            ob.data.bevel_depth = 0
        api.parent(ob, parent or root)
        ob.location = loc
        ob.rotation_euler = rotation
        return ob

    def face(name, coords, mat="dark", parent=None):
        """A physical, non-emissive cut-paper/printed shape in the X/Z plane."""
        mesh = bpy.data.meshes.new("INT_" + name + "_MESH")
        mesh.from_pydata(coords, [], [list(range(len(coords)))])
        mesh.materials.append(mats[mat])
        ob = bpy.data.objects.new("INT_" + name, mesh)
        bpy.context.collection.objects.link(ob)
        api.parent(ob, parent or root)
        return ob

    def bolt(name, x, y, z, axis="Y", parent=None):
        return cyl(name, (x, y, z), .017, .014, "steel", axis, 8, parent)

    def ring(name, loc, outer, inner, depth, mat="steel", vertices=40, parent=None):
        """Open annulus with real holes, axis Y; useful for film-reel flanges."""
        x, y, z = loc
        verts = []
        for yy, rr in ((y - depth / 2, outer), (y - depth / 2, inner),
                       (y + depth / 2, outer), (y + depth / 2, inner)):
            verts.extend((x + rr * math.cos(2 * pi * k / vertices), yy,
                          z + rr * math.sin(2 * pi * k / vertices)) for k in range(vertices))
        fs = []
        for k in range(vertices):
            j = (k + 1) % vertices
            fs.extend(((k, j, vertices + j, vertices + k),
                       (2 * vertices + j, 2 * vertices + k, 3 * vertices + k, 3 * vertices + j),
                       (j, k, 2 * vertices + k, 2 * vertices + j),
                       (vertices + k, vertices + j, 3 * vertices + j, 3 * vertices + k)))
        mesh = bpy.data.meshes.new("INT_" + name + "_MESH")
        mesh.from_pydata(verts, [], fs)
        mesh.materials.append(mats[mat])
        ob = bpy.data.objects.new("INT_" + name, mesh)
        bpy.context.collection.objects.link(ob)
        api.parent(ob, parent or root)
        return ob

    def picture(name, x, y, z, w, h, variant=0, parent=None, frame=True):
        """Reference-mapped artwork with a geometric offline fallback.

        Front is negative Y.  These are visibly printed or screen-borne artwork,
        not floating UI, live images, or participant avatars.
        """
        par = group(name, parent)
        if frame:
            box(name + "_PRINT_MARGIN", (x, y, z), (w, .025, h), "paper", .004, par)
        iw, ih = w * .938, h * .868
        fy = y - .019
        if reference_material is not None and reference_image is not None:
            rect = shot_regions[variant % 6] if name.startswith("SHOT_") else screen_region
            px0, py0, px1, py1 = rect
            source_width, source_height = reference_image.size
            # Sample inside the source region so linear filtering does not pull
            # neighboring frame borders into the edge of this printed image.
            u0, u1 = (px0 + .5) / source_width, (px1 - .5) / source_width
            v0, v1 = 1 - (py1 - .5) / source_height, 1 - (py0 + .5) / source_height
            mesh = bpy.data.meshes.new("INT_" + name + "_REFERENCE_MESH")
            mesh.from_pydata([(x - iw / 2, fy - .004, z - ih / 2),
                              (x + iw / 2, fy - .004, z - ih / 2),
                              (x + iw / 2, fy - .004, z + ih / 2),
                              (x - iw / 2, fy - .004, z + ih / 2)], [], [(0, 1, 2, 3)])
            mesh.materials.append(reference_material)
            uv_layer = mesh.uv_layers.new(name="ReferenceUV")
            for loop, uv in zip(uv_layer.data, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop.uv = uv
            mesh.update()
            ob = bpy.data.objects.new("INT_" + name + "_REFERENCE_PRINT", mesh)
            bpy.context.collection.objects.link(ob)
            api.parent(ob, par)
            ob["source_rectangle_pixels"] = list(rect)
            ob["source_status"] = "Reference art, not an observed task or live screen"
            return par
        box(name + "_GRAY_FIELD", (x, fy, z), (iw, .008, ih), "concrete", 0, par)

        def poly(suffix, points, mat="dark", layer=1):
            return face(name + suffix, [(x + u * iw, fy - .006 - layer * .001,
                                         z + v * ih) for u, v in points], mat, par)

        # Each camera composition has a different silhouette and horizon.
        if variant % 6 == 0:                       # wide approach / canyon
            poly("_LEFT_RIDGE", [(-.5, -.5), (-.5, .35), (-.34, .34), (-.32, .08),
                                  (-.23, .11), (-.15, -.18), (-.08, -.5)])
            poly("_RIGHT_RIDGE", [(.5, -.5), (.5, .45), (.38, .41), (.35, .14),
                                   (.27, .12), (.24, -.19), (.15, -.5)])
            poly("_FLOOR", [(-.5, -.5), (-.2, -.2), (.04, -.18), (.19, -.24), (.5, -.5)])
            poly("_DISTANT_GATE", [(-.055, -.2), (-.055, .11), (.075, .11), (.075, -.2)])
            poly("_GATE_OPENING", [(-.025, -.2), (-.025, .065), (.045, .065), (.045, -.2)], "concrete", 2)
        elif variant % 6 == 1:                    # long colonnade
            poly("_CEILING", [(-.5, .5), (.5, .5), (.18, .17), (-.18, .17)])
            poly("_FLOOR", [(-.5, -.5), (.5, -.5), (.15, -.08), (-.15, -.08)])
            for j in range(4):
                a = .46 - j * .092
                th = .048 - j * .008
                hi = .43 - j * .073
                for sign in (-1, 1):
                    poly("_COLUMN_%d_%d" % (j, sign), [(sign * a - th, -hi),
                         (sign * a + th, -hi), (sign * a + th, hi), (sign * a - th, hi)])
        elif variant % 6 == 2:                    # tower and low annex
            poly("_PLINTH", [(-.5, -.5), (.5, -.5), (.5, -.32), (-.5, -.32)])
            poly("_TOWER", [(-.19, -.32), (-.19, .39), (.08, .44), (.08, -.32)])
            poly("_ANNEX", [(.12, -.32), (.12, -.02), (.4, .02), (.4, -.32)])
            for j in range(5):
                v = -.22 + j * .11
                poly("_SLOT_%d" % j, [(-.135, v), (-.135, v + .024), (.018, v + .024), (.018, v)], "concrete", 2)
        elif variant % 6 == 3:                    # rising stair, close framing
            poly("_LEFT_WALL", [(-.5, -.5), (-.5, .5), (-.3, .5), (-.3, -.5)])
            points = [(-.31, -.5), (.5, -.5), (.5, .36)]
            for j in range(6):
                xx = .5 - j * .135
                zz = .36 - j * .139
                points.extend(((xx - .135, zz), (xx - .135, zz - .139)))
            poly("_STAIR", points)
            poly("_LIGHT_SLOT", [(-.44, -.25), (-.44, .28), (-.39, .28), (-.39, -.25)], "concrete", 2)
        elif variant % 6 == 4:                    # courtyard and pavilion
            poly("_GROUND", [(-.5, -.5), (.5, -.5), (.5, -.18), (-.5, -.18)])
            poly("_PAVILION_ROOF", [(-.35, .11), (.3, .11), (.4, .22), (-.25, .22)])
            for xx in (-.26, -.06, .16, .29):
                poly("_PAVILION_POST_" + str(xx), [(xx, -.18), (xx + .025, -.18),
                                                   (xx + .025, .11), (xx, .11)])
            poly("_SIDE_WALL", [(-.5, -.18), (-.5, .39), (-.4, .39), (-.4, -.18)])
        else:                                    # layered skyline / exit
            poly("_RIDGE_NEAR", [(-.5, -.5), (.5, -.5), (.5, -.18), (.25, -.12),
                                  (.1, -.27), (-.15, -.21), (-.5, -.08)])
            poly("_CITY_A", [(-.34, -.12), (-.34, .18), (-.25, .18), (-.25, -.12)])
            poly("_CITY_B", [(-.18, -.2), (-.18, .33), (-.06, .33), (-.06, -.2)])
            poly("_CITY_C", [(.09, -.22), (.09, .07), (.26, .07), (.26, -.22)])
            poly("_CITY_D", [(.3, -.15), (.3, .25), (.42, .25), (.42, -.15)])
        return par

    # ------------------------------------------------------------------
    # A substantial archive wall. Three narrow bays, four populated shelf
    # levels, a low filing cabinet, closed storage and an access ladder.
    # ------------------------------------------------------------------
    archive = group("ARCHIVE_ASSEMBLY")
    archive_x = -3.49
    box("ARCHIVE_BACK", (archive_x, 2.24, 2.18), (2.53, .07, 3.55), "dark", .025, archive)
    for i, xx in enumerate((-4.77, -3.92, -3.07, -2.22)):
        box("ARCHIVE_UPRIGHT_%02d" % i, (xx, 1.94, 2.20), (.055, .64, 3.61), "metal", .014, archive)
        for zz in (.73, 1.35, 1.96, 2.58, 3.20, 3.83):
            bolt("ARCHIVE_UPRIGHT_FIX_%d_%.2f" % (i, zz), xx, 1.611, zz, parent=archive)
    for j, zz in enumerate((.44, 1.05, 1.68, 2.31, 2.94, 3.57, 4.02)):
        box("ARCHIVE_SHELF_%02d" % j, (archive_x, 1.94, zz), (2.6, .65, .055), "wood", .012, archive)
        box("ARCHIVE_SHELF_LIP_%02d" % j, (archive_x, 1.615, zz + .005), (2.62, .027, .070), "metal", .008, archive)
    for j in (1, 3, 5):
        # A housed task strip; only the emitter uses the green material.
        box("ARCHIVE_TASK_HOUSING_%d" % j, (archive_x, 1.657, (.44, 1.05, 1.68, 2.31, 2.94, 3.57)[j] - .032),
            (2.42, .045, .028), "dark", .006, archive)
        box("ARCHIVE_TASK_EMITTER_%d" % j, (archive_x, 1.635, (.44, 1.05, 1.68, 2.31, 2.94, 3.57)[j] - .045),
            (2.30, .019, .012), "green", .004, archive)

    # Binders vary in height, thickness, labels and small deliberate lean.
    binder_count = 0
    bay_lefts = (-4.715, -3.865, -3.015)
    shelf_tops = (1.078, 1.708, 2.338, 2.968)
    for level, base in enumerate(shelf_tops):
        for bay, left in enumerate(bay_lefts):
            xx = left + .035
            nbooks = 7 if (level + bay) % 3 else 6
            for b in range(nbooks):
                bw = rng.uniform(.074, .097)
                bh = rng.uniform(.425, .535)
                cx = xx + bw / 2
                par = group("ARCHIVE_BINDER_%03d" % binder_count, archive)
                material = ("dark", "wood", "metal", "ink")[(b + bay + level) % 4]
                box("BINDER_%03d_BODY" % binder_count, (cx, 1.942, base + bh / 2),
                    (bw, .435, bh), material, .008, par)
                box("BINDER_%03d_PAGE_EDGE" % binder_count, (cx, 1.945, base + bh - .012),
                    (bw - .019, .395, .012), "paper", 0, par)
                box("BINDER_%03d_SPINE_LABEL" % binder_count, (cx, 1.719, base + bh * .60),
                    (bw * .64, .009, .12), "paper", .002, par)
                box("BINDER_%03d_LABEL_LINE" % binder_count, (cx, 1.713, base + bh * .60 + .025),
                    (bw * .42, .003, .009), "ink", 0, par)
                cyl("BINDER_%03d_FINGER_RING" % binder_count, (cx, 1.709, base + .09),
                    .013, .007, "steel", "Y", 12, par)
                cyl("BINDER_%03d_FINGER_HOLE" % binder_count, (cx, 1.704, base + .09),
                    .008, .008, "dark", "Y", 12, par)
                xx += bw + rng.uniform(.009, .020)
                binder_count += 1
            # A flat folder or bookend keeps the populations intentionally uneven.
            if (bay + level) % 2 == 0:
                box("ARCHIVE_BOOKEND_%d_%d" % (level, bay), (min(xx + .015, left + .73), 1.94, base + .14),
                    (.025, .35, .28), "steel", .004, archive)

    # Lower closed filing boxes and upper document cases, with separate lids.
    for row, zz in ((0, .73), (1, 3.79)):
        for bay, left in enumerate(bay_lefts):
            for k in range(2):
                xx = left + .19 + k * .35
                name = "DOCUMENT_CASE_%d_%d_%d" % (row, bay, k)
                box(name, (xx, 1.96, zz), (.32, .44, .38 if row == 0 else .32), "wood", .014, archive)
                box(name + "_LID", (xx, 1.96, zz + (.193 if row == 0 else .163)), (.335, .46, .025), "paper", .004, archive)
                box(name + "_LABEL", (xx, 1.732, zz + .015), (.175, .008, .065), "paper", .002, archive)
                box(name + "_HANDLE", (xx, 1.714, zz - .075), (.095, .018, .018), "metal", .004, archive)
    label("ARCHIVE_HEADER", "REFERENCE / CUTS / METHODS", (-4.66, 1.599, 3.94), .078, "paper", archive)
    # The reference keeps the access ladder at the archive's right-hand bay.
    # Its feet sit clear of the desk, which is more than a metre farther forward.
    ladder = group("ARCHIVE_ACCESS_LADDER", archive)
    ladder_left, ladder_right = -2.70, -2.31
    for xx in (ladder_left, ladder_right):
        pipe("LADDER_RAIL_" + str(xx), [(xx, 1.18, .47), (xx, 1.49, 3.46)], .025, "steel", ladder)
    for k in range(8):
        zz = .69 + k * .34
        yy = 1.18 + (zz - .47) / 2.99 * .31
        pipe("LADDER_RUNG_%d" % k, [(ladder_left, yy, zz), (ladder_right, yy, zz)], .025, "metal", ladder)
    for xx in (ladder_left, ladder_right):
        cyl("LADDER_FOOT_" + str(xx), (xx, 1.17, .435), .05, .05, "dark", "X", 20, ladder)
    # The existing shelf lip was 2.62 m wide. Increase it modestly to 2.78 m,
    # anchoring its left edge at -4.80; the right edge becomes -2.02. This is
    # approximately 28% of the 9.94 m opening and preserves the work aisle.
    archive_scale_x = 2.78 / 2.62
    archive.scale.x = archive_scale_x
    archive.location.x = -4.80 * (1 - archive_scale_x)
    archive["nominal_width_m"] = 2.78
    archive["ladder_side"] = "right"

    # ------------------------------------------------------------------
    # Shot board. Six printed frames and physical annotation slips. No glow.
    # ------------------------------------------------------------------
    board = group("SHOTBOARD_ASSEMBLY")
    bx, by, bz = 1.35, 2.24, 2.48
    # One board with a deliberate 2-column x 3-row film-strip composition.
    # Narrowing and deepening the backing avoids turning two columns into an
    # unusually wide billboard, while retaining six landscape-format prints.
    box("SHOTBOARD_BACKING", (bx, by, bz), (3.90, .105, 2.75), "wood", .025, board)
    box("SHOTBOARD_INSET", (bx, by - .061, bz), (3.73, .018, 2.59), "dark", .008, board)
    for xx in (bx - 1.95, bx + 1.95):
        box("SHOTBOARD_VERTICAL_" + str(xx), (xx, by - .015, bz), (.055, .12, 2.82), "metal", .011, board)
    for zz in (bz - 1.395, bz + 1.395):
        box("SHOTBOARD_HORIZONTAL_" + str(zz), (bx, by - .015, zz), (3.95, .12, .055), "metal", .011, board)
    for xx in (-.53, 3.23):
        for zz in (1.18, 3.78):
            bolt("SHOTBOARD_CORNER_%.2f_%.2f" % (xx, zz), xx, 2.166, zz, parent=board)
    label("SHOTBOARD_HEADING", "SPLICE-01 / SHOT SEQUENCE", (-.43, 2.160, 3.72), .105, "paper", board)
    label("SHOTBOARD_SUBHEAD", "COMPOSITION / CONTINUITY / CUT", (-.43, 2.155, 3.58), .055, "steel", board)
    shot_names = ("01  ARRIVAL", "02  PASSAGE", "03  TOWER", "04  ASCENT", "05  COURTYARD", "06  EXIT")
    for row, zz in enumerate((3.20, 2.38, 1.56)):
        for col, xx in enumerate((.22, 1.78)):
            k = row * 2 + col
            picture("SHOT_%02d" % (k + 1), xx, 2.138, zz, 1.35, .64, k, board)
            label("SHOT_%02d_CAPTION" % (k + 1), shot_names[k], (xx - .63, 2.107, zz - .385), .061, "paper", board)
            for corner in (-1, 1):
                bolt("SHOT_%d_CLIP_%d" % (k, corner), xx + corner * .63, 2.102, zz + .287, parent=board)
    # Annotation slips stay in one side margin, leaving the 2 x 3 structure clear.
    note_locs = [(2.95, 3.35, .27, .24), (2.95, 2.97, .27, .24),
                 (2.95, 2.55, .27, .24), (2.95, 2.13, .27, .24),
                 (2.95, 1.71, .27, .24), (2.95, 1.32, .26, .22)]
    for j, (xx, zz, ww, hh) in enumerate(note_locs):
        box("SHOT_NOTE_%02d" % j, (xx, 2.109, zz), (ww, .012, hh), "paper", .003, board)
        cyl("SHOT_NOTE_PIN_%02d" % j, (xx, 2.093, zz + hh * .37), .011, .015, "copper", "Y", 12, board)
        for line in range(3):
            box("SHOT_NOTE_%02d_LINE_%d" % (j, line), (xx - ww * .025, 2.100, zz + hh * .13 - line * hh * .20),
                (ww * (.70 - .13 * (line == 2)), .004, .008), "ink", 0, board)
    box("SHOTBOARD_MARKER_LEDGE", (1.35, 2.020, 1.075), (3.74, .25, .055), "metal", .012, board)
    for k, xx in enumerate((2.15, 2.42, 2.68)):
        cyl("SHOTBOARD_MARKER_%d" % k, (xx, 1.99, 1.117), .014, .19, "paper" if k < 2 else "steel", "X", 16, board)
        cyl("SHOTBOARD_MARKER_CAP_%d" % k, (xx - .10, 1.99, 1.117), .016, .035, "ink", "X", 16, board)
    box("SHOTBOARD_ERASER", (3.00, 2.01, 1.13), (.22, .11, .07), "fabric", .014, board)
    board["frame_columns"] = 2
    board["frame_rows"] = 3

    # ------------------------------------------------------------------
    # Thin-legged edit desk with visible woodworking, drawers, workstation,
    # keyboard, open laptop, paperwork, mouse, task lamp and cable management.
    # ------------------------------------------------------------------
    desk = group("EDIT_DESK_ASSEMBLY")
    dx, dy = -1.0, -.80
    box("DESK_TOP", (dx, dy, 1.22), (3.18, 1.27, .085), "wood", .027, desk)
    box("DESK_UNDERSIDE_RAIL", (dx, dy, 1.145), (3.08, 1.13, .065), "metal", .012, desk)
    for k, (xx, yy) in enumerate(((-2.45, -1.33), (.45, -1.33), (-2.45, -.27), (.45, -.27))):
        box("DESK_LEG_%d" % k, (xx, yy, .775), (.047, .047, .74), "steel", .009, desk)
        box("DESK_FOOT_%d" % k, (xx, yy, .405), (.074, .074, .028), "dark", .004, desk)
    pipe("DESK_REAR_STRETCHER", [(-2.45, -.27, .63), (.45, -.27, .63)], .017, "metal", desk)
    box("DESK_DRAWER_CASE", (-2.05, -.79, .79), (.60, 1.0, .72), "dark", .016, desk)
    for j, zz in enumerate((.56, .79, 1.02)):
        box("DESK_DRAWER_%d" % j, (-2.05, -1.303, zz), (.57, .044, .207), "wood", .009, desk)
        pipe("DESK_DRAWER_PULL_%d" % j, [(-2.18, -1.34, zz + .035), (-2.18, -1.365, zz + .035),
                                              (-1.92, -1.365, zz + .035), (-1.92, -1.34, zz + .035)], .012, "steel", desk)
        bolt("DESK_DRAWER_LOCK_%d" % j, -2.28, -1.331, zz + .07, parent=desk)
    # Monitor, weighted stand and a physical image.
    box("MONITOR_BASE", (-1.15, -.43, 1.285), (.43, .31, .035), "metal", .012, desk)
    box("MONITOR_STEM", (-1.15, -.32, 1.46), (.065, .065, .34), "steel", .012, desk)
    box("MONITOR_BEZEL", (-1.15, -.34, 1.83), (1.10, .105, .66), "dark", .029, desk)
    picture("DESK_MONITOR_FRAME", -1.15, -.400, 1.865, 1.01, .50, 0, desk, frame=False)
    box("MONITOR_BOTTOM_BAR", (-1.15, -.402, 1.542), (1.02, .009, .037), "metal", .003, desk)
    cyl("MONITOR_POWER_SWITCH", (-.67, -.410, 1.544), .011, .008, "steel", "Y", 12, desk)
    # Main keyboard: an actual key field, not a texture rectangle.
    box("KEYBOARD_BASE", (-1.16, -1.045, 1.285), (.77, .258, .035), "dark", .013, desk)
    for row in range(5):
        for col in range(14):
            if row == 4 and 4 <= col <= 9:
                continue
            box("KEY_%d_%02d" % (row, col), (-1.493 + col * .051, -1.143 + row * .047, 1.310),
                (.041, .037, .018), "metal" if row else "steel", .003, desk)
    box("KEY_SPACE", (-1.16, -.955, 1.311), (.285, .037, .018), "metal", .003, desk)
    box("MOUSE_PAD", (-.58, -1.03, 1.269), (.28, .33, .007), "fabric", .015, desk)
    box("MOUSE", (-.58, -1.045, 1.31), (.105, .17, .065), "dark", .028, desk)
    cyl("MOUSE_WHEEL", (-.58, -1.09, 1.346), .009, .025, "steel", "X", 12, desk)
    pipe("MOUSE_CORD", [(-.58, -.958, 1.315), (-.55, -.80, 1.28), (-.45, -.54, 1.278),
                         (-.62, -.29, 1.28)], .005, "dark", desk)
    # Open laptop, with a real hinge and a slightly reclined lid.
    box("LAPTOP_BASE", (.10, -.78, 1.282), (.65, .43, .028), "steel", .012, desk)
    box("LAPTOP_KEYBED", (.10, -.755, 1.299), (.56, .245, .009), "dark", .003, desk)
    for row in range(4):
        for col in range(11):
            box("LAPTOP_KEY_%d_%d" % (row, col), (-.143 + col * .048, -.825 + row * .048, 1.306),
                (.035, .034, .008), "metal", 0, desk)
    box("LAPTOP_TRACKPAD", (.10, -.929, 1.300), (.19, .08, .004), "metal", .004, desk)
    cyl("LAPTOP_HINGE", (.10, -.574, 1.305), .016, .59, "metal", "X", 20, desk)
    lid = group("LAPTOP_LID", desk)
    box("LAPTOP_LID_SHELL", (0, 0, .189), (.65, .027, .378), "metal", .011, lid)
    picture("LAPTOP_FRAME", 0, -.019, .198, .60, .322, 4, lid, frame=False)
    lid.location = (.10, -.574, 1.306)
    lid.rotation_euler.x = -.16
    # Paper and useful small objects establish the work scale.
    for j in range(4):
        sheet = box("DESK_SCRIPT_SHEET_%d" % j, (-1.77 + j * .012, -1.07 - j * .013, 1.269 + j * .004),
                    (.30, .41, .003), "paper", 0, desk)
        sheet.rotation_euler.z = -.11 + j * .035
    for j in range(6):
        box("SCRIPT_LINE_%d" % j, (-1.755, -1.21 + j * .035, 1.286), (.20 - .03 * (j % 3 == 0), .005, .0015), "ink", 0, desk)
    box("DESK_NOTEBOOK_COVER", (.22, -1.245, 1.284), (.39, .26, .035), "dark", .008, desk)
    box("DESK_NOTEBOOK_PAGES", (.22, -1.245, 1.309), (.368, .239, .018), "paper", .002, desk)
    for j in range(7):
        cyl("NOTEBOOK_BIND_%d" % j, (.045, -1.33 + j * .027, 1.321), .009, .029, "steel", "Y", 10, desk)
    cyl("DESK_PENCIL", (-.06, -1.30, 1.281), .008, .21, "wood", "X", 8, desk)
    cyl("DESK_PENCIL_TIP", (-.17, -1.30, 1.281), .005, .022, "ink", "X", 8, desk)
    # Mug with a dark recessed opening, rolled rim and separate handle.
    cyl("DESK_MUG_OUTER", (-.39, -.45, 1.333), .062, .12, "metal", "Z", 32, desk)
    cyl("DESK_MUG_DARK_INTERIOR", (-.39, -.45, 1.395), .050, .003, "dark", "Z", 32, desk)
    cyl("DESK_MUG_RIM", (-.39, -.45, 1.395), .061, .008, "steel", "Z", 32, desk)
    cyl("DESK_MUG_SURFACE", (-.39, -.45, 1.400), .049, .003, "dark", "Z", 32, desk)
    handle = [(-.33 + .038 * math.sin(a), -.45, 1.338 + .045 * math.cos(a))
              for a in [pi * i / 12 for i in range(13)]]
    pipe("DESK_MUG_HANDLE", handle, .010, "steel", desk)
    # Desk task light, made from short articulated members.
    cyl("DESK_LAMP_BASE", (-2.29, -.38, 1.280), .115, .035, "metal", "Z", 32, desk)
    lamp_points = [(-2.29, -.38, 1.30), (-2.31, -.37, 1.58), (-2.12, -.37, 1.84)]
    pipe("DESK_LAMP_ARM", lamp_points, .014, "steel", desk)
    for k, p in enumerate(lamp_points[1:]):
        cyl("DESK_LAMP_JOINT_%d" % k, p, .035, .045, "metal", "Y", 20, desk)
    box("DESK_LAMP_HEAD", (-2.00, -.38, 1.85), (.34, .105, .055), "dark", .015, desk)
    box("DESK_LAMP_GREEN_EMITTER", (-2.00, -.38, 1.818), (.292, .069, .012), "green", .004, desk)
    # Cable tray has perforation strips and is visibly below the back edge.
    box("DESK_CABLE_TRAY", (-1.05, -.26, 1.045), (1.80, .20, .060), "dark", .009, desk)
    for k in range(16):
        box("DESK_CABLE_TRAY_SLOT_%02d" % k, (-1.85 + k * .105, -.369, 1.049), (.060, .006, .025), "ink", .002, desk)
    pipe("DESK_MONITOR_CABLE", [(-1.15, -.29, 1.66), (-1.15, -.22, 1.36), (-1.24, -.22, 1.03),
                                 (-1.95, -.22, 1.03), (-2.31, -.19, .50), (-2.31, .43, .43)], .009, "dark", desk)

    # ------------------------------------------------------------------
    # Two genuinely different chair silhouettes: an ergonomic edit chair and
    # a director's folding canvas chair. Both face into the desk/work area.
    # ------------------------------------------------------------------
    chair = group("EDITOR_CHAIR")
    for k in range(5):
        a = 2 * pi * k / 5 + .25
        xx, yy = .32 * math.cos(a), .32 * math.sin(a)
        pipe("CHAIR_STAR_%d" % k, [(0, 0, .59), (xx * .55, yy * .55, .51), (xx, yy, .465)], .022, "metal", chair)
        cyl("CHAIR_CASTER_%d" % k, (xx, yy, .425), .044, .055, "dark", "X", 20, chair)
    cyl("CHAIR_GAS_COLUMN", (0, 0, .69), .036, .28, "steel", "Z", 24, chair)
    box("CHAIR_SEAT_SHELL", (0, .005, .872), (.62, .59, .095), "dark", .055, chair)
    box("CHAIR_SEAT_CUSHION", (0, .025, .929), (.575, .56, .077), "fabric", .060, chair)
    pipe("CHAIR_BACK_SUPPORT", [(0, -.19, .79), (0, -.33, 1.00), (0, -.36, 1.40)], .022, "steel", chair)
    back = box("CHAIR_BACK_SHELL", (0, -.30, 1.30), (.57, .09, .67), "dark", .065, chair)
    back.rotation_euler.x = -.09
    cushion = box("CHAIR_BACK_CUSHION", (0, -.245, 1.31), (.515, .055, .58), "fabric", .060, chair)
    cushion.rotation_euler.x = -.09
    for side in (-1, 1):
        pipe("CHAIR_ARM_%d" % side, [(side * .25, -.12, .86), (side * .335, -.13, 1.12),
                                       (side * .335, .18, 1.12)], .018, "metal", chair)
        box("CHAIR_ARM_PAD_%d" % side, (side * .335, .025, 1.132), (.095, .34, .045), "fabric", .025, chair)
    cyl("CHAIR_ADJUSTMENT_KNOB", (.25, -.10, .81), .035, .065, "dark", "X", 16, chair)
    chair.location = (-1.25, -1.94, 0)
    chair.rotation_euler.z = -.13

    director = group("DIRECTOR_CHAIR")
    for side in (-1, 1):
        xx = side * .29
        pipe("DIRECTOR_CROSS_A_%d" % side, [(xx, -.27, .42), (xx, .25, .91)], .021, "steel", director)
        pipe("DIRECTOR_CROSS_B_%d" % side, [(xx, .27, .42), (xx, -.25, .91)], .021, "steel", director)
        cyl("DIRECTOR_PIVOT_%d" % side, (xx, 0, .67), .035, .035, "metal", "X", 20, director)
        pipe("DIRECTOR_BACK_POST_%d" % side, [(xx, -.25, .89), (xx, -.26, 1.53)], .022, "wood", director)
        pipe("DIRECTOR_ARM_RISER_%d" % side, [(xx, .20, .87), (xx, .20, 1.12), (xx, -.26, 1.12)], .018, "steel", director)
        box("DIRECTOR_ARM_%d" % side, (xx, -.005, 1.14), (.085, .50, .042), "wood", .018, director)
        for yy in (-.27, .27):
            box("DIRECTOR_FOOT_%d_%.1f" % (side, yy), (xx, yy, .404), (.07, .07, .03), "dark", .008, director)
    box("DIRECTOR_CANVAS_SEAT", (0, .0, .915), (.56, .48, .035), "fabric", .018, director)
    box("DIRECTOR_CANVAS_BACK", (0, -.25, 1.365), (.57, .035, .30), "fabric", .015, director)
    label("DIRECTOR_BACK_LABEL", "SPLICE", (-.18, -.272, 1.35), .075, "paper", director)
    pipe("DIRECTOR_FRONT_STRETCHER", [(-.29, .23, .56), (.29, .23, .56)], .018, "steel", director)
    director.location = (.42, -1.98, 0)
    director.rotation_euler.z = .22

    # ------------------------------------------------------------------
    # Wheeled editing cart: open film reels, a display, camera and control deck.
    # ------------------------------------------------------------------
    rig = group("ROLLING_FILM_EDITOR")
    rx, ry = 3.54, -.36
    box("RIG_BASE", (rx, ry, .56), (1.31, .81, .095), "metal", .020, rig)
    box("RIG_LOWER_DECK", (rx, ry, .79), (1.20, .70, .055), "wood", .013, rig)
    box("RIG_CONTROL_DECK", (rx, ry, 1.24), (1.33, .78, .12), "dark", .023, rig)
    for k, (xx, yy) in enumerate(((2.97, -.69), (4.11, -.69), (2.97, -.03), (4.11, -.03))):
        box("RIG_UPRIGHT_%d" % k, (xx, yy, .91), (.045, .045, .70), "steel", .010, rig)
        cyl("RIG_CASTER_%d" % k, (xx, yy, .445), .065, .065, "dark", "X", 24, rig)
        box("RIG_CASTER_FORK_%d" % k, (xx, yy, .495), (.10, .055, .09), "metal", .010, rig)
    # Real open reel flanges and spokes, two film spools seen from the front.
    for r, xx in enumerate((3.20, 3.86)):
        zz = .91
        for yy in (-.786, -.711):
            ring("REEL_%d_FLANGE_%.3f" % (r, yy), (xx, yy, zz), .235, .203, .015, "steel", 40, rig)
            cyl("REEL_%d_HUB_%.3f" % (r, yy), (xx, yy, zz), .067, .021, "steel", "Y", 24, rig)
            for j in range(6):
                a = j * pi / 3 + .12 * r
                spoke = box("REEL_%d_SPOKE_%.3f_%d" % (r, yy, j),
                            (xx + .130 * math.cos(a), yy, zz + .130 * math.sin(a)),
                            (.15, .013, .032), "steel", .006, rig)
                spoke.rotation_euler.y = -a
        ring("REEL_%d_FILM" % r, (xx, -.748, zz), .203, .102, .052, "dark", 40, rig)
        cyl("REEL_%d_AXLE" % r, (xx, -.805, zz), .029, .10, "metal", "Y", 24, rig)
        bolt("REEL_%d_AXLE_CAP" % r, xx, -.863, zz, parent=rig)
    pipe("RIG_TAPE_PATH", [(3.20, -.821, .708), (3.40, -.821, .69), (3.61, -.821, .69),
                            (3.86, -.821, .708)], .006, "ink", rig)
    # Shallow mechanical controls, not an emissive fantasy interface.
    for k, xx in enumerate((3.00, 3.12, 3.24, 3.36)):
        cyl("RIG_CONTROL_KNOB_%d" % k, (xx, -.65, 1.322), .026, .033, "steel", "Z", 20, rig)
        box("RIG_KNOB_TICK_%d" % k, (xx, -.662, 1.340), (.005, .018, .004), "ink", 0, rig)
    for k, xx in enumerate((3.58, 3.72, 3.86)):
        box("RIG_FADER_SLOT_%d" % k, (xx, -.53, 1.305), (.018, .26, .009), "ink", .004, rig)
        box("RIG_FADER_CAP_%d" % k, (xx, -.55 + k * .035, 1.322), (.065, .045, .025), "steel", .006, rig)
    label("RIG_DECK_LABEL", "FRAME / SYNC", (2.98, -.761, 1.235), .058, "paper", rig)
    # A larger, forward, camera-facing NLE monitor is a key reference silhouette.
    # The entire display, image and three-lane timeline share the same transform.
    display = group("RIG_NLE_DISPLAY", rig)
    box("RIG_MONITOR_BODY", (0, 0, 0), (1.03, .11, .68), "dark", .028, display)
    picture("RIG_MONITOR_FRAME", 0, -.061, .070, .947, .423, 2, display, frame=False)
    box("RIG_TIMELINE_PANEL", (0, -.066, -.242), (.94, .008, .12), "metal", .003, display)
    for lane in range(3):
        for k in range(6):
            box("RIG_TIMELINE_%d_%d" % (lane, k), (-.39 + k * .147, -.073, -.276 + lane * .034),
                (.116 - .02 * ((lane + k) % 3), .003, .020), "steel" if (lane + k) % 2 else "ink", 0, display)
    display.scale = (1.4, 1.4, 1.4)
    display.location = (3.39, -.82, 2.08)  # 0.70 m forward from the former display.
    display.rotation_euler = (math.radians(-8), 0, math.radians(14))
    display["scale_from_prior"] = 1.4
    display["forward_shift_m"] = .70
    display["facing"] = "front-right; +14 degree yaw, -8 degree tilt"
    # A physical articulated arm bridges the cart to the forward-mounted screen.
    support_points = ((3.39, -.10, 1.30), (3.39, -.10, 1.78),
                      (3.43, -.54, 1.90), (3.43, -.66, 2.02))
    for j in range(len(support_points) - 1):
        pipe("RIG_MONITOR_SUPPORT_%d" % j, support_points[j:j + 2], .030, "steel", rig)
    for j, p in enumerate(support_points[1:]):
        cyl("RIG_MONITOR_ARM_JOINT_%d" % j, p, .047, .065, "metal", "X", 20, rig)
    # Compact motion-picture camera on the right shelf, with stepped lens,
    # handle, side controls, shoe and a visible lens face.
    box("RIG_CAMERA_BODY", (4.015, -.31, 1.53), (.36, .36, .32), "metal", .035, rig)
    box("RIG_CAMERA_SHOULDER", (4.015, -.29, 1.357), (.40, .40, .045), "dark", .012, rig)
    for j, (yy, rr, dep) in enumerate(((-.53, .103, .12), (-.61, .112, .060), (-.655, .118, .030))):
        cyl("RIG_CAMERA_LENS_%d" % j, (4.015, yy, 1.535), rr, dep, "dark" if j != 1 else "steel", "Y", 32, rig)
    cyl("RIG_CAMERA_GLASS", (4.015, -.674, 1.535), .091, .008, "glass", "Y", 40, rig)
    pipe("RIG_CAMERA_HANDLE", [(3.89, -.27, 1.68), (3.89, -.27, 1.78), (4.14, -.27, 1.78),
                                (4.14, -.27, 1.68)], .018, "dark", rig)
    box("RIG_CAMERA_SIDE_SCREEN", (4.206, -.31, 1.54), (.014, .205, .14), "dark", .006, rig)
    for j in range(3):
        cyl("RIG_CAMERA_SIDE_BUTTON_%d" % j, (4.21, -.40 + j * .08, 1.45), .014, .012, "steel", "X", 12, rig)
    pipe("RIG_PUSH_HANDLE", [(2.91, -.02, 1.12), (2.87, .18, 1.27), (4.13, .18, 1.27), (4.17, -.02, 1.12)], .023, "steel", rig)
    pipe("RIG_POWER_CABLE", [(3.43, -.65, 2.05), (3.43, -.49, 1.80), (3.39, .02, 1.48), (3.64, .04, .83), (3.79, .12, .48),
                             (3.97, .56, .425), (4.20, .93, .425), (4.20, 1.55, .425)], .010, "dark", rig)
    # A coiled service lead hanging from the cart, with a proper plug.
    for k in range(3):
        pts = [(2.91 + .108 * math.cos(2 * pi * j / 24), -.30 - k * .014,
                .95 + .17 * math.sin(2 * pi * j / 24)) for j in range(25)]
        pipe("RIG_SERVICE_COIL_%d" % k, pts, .009, "dark", rig)
    box("RIG_SERVICE_PLUG", (2.91, -.33, .74), (.06, .045, .10), "metal", .010, rig)

    # ------------------------------------------------------------------
    # Service routes, inspectable floor plates and suspended practical lights.
    # ------------------------------------------------------------------
    services = group("INTERIOR_SERVICES")
    box("REAR_SERVICE_TRAY", (0, 2.22, .53), (9.0, .19, .09), "dark", .014, services)
    for j in range(30):
        box("REAR_TRAY_SLOT_%02d" % j, (-4.34 + j * .30, 2.119, .535), (.15, .009, .033), "ink", .002, services)
    for yoff, zoff in ((0, 0), (.05, .032)):
        pipe("COPPER_SERVICE_%.2f" % yoff, [(-4.43, 2.15 - yoff, .61 + zoff), (-2.63, 2.15 - yoff, .61 + zoff),
             (-2.48, 1.96 - yoff, .61 + zoff), (-2.48, .53, .61 + zoff), (-2.35, .36, .49 + zoff)], .018, "copper", services)
    for j, (xx, yy, ww, hh) in enumerate(((-3.60, -2.08, .74, .51), (1.82, -2.15, .80, .48), (2.54, .85, .60, .46))):
        box("FLOOR_SERVICE_RECESS_%d" % j, (xx, yy, .393), (ww + .04, hh + .04, .018), "dark", .016, services)
        box("FLOOR_SERVICE_PLATE_%d" % j, (xx, yy, .405), (ww, hh, .018), "metal", .010, services)
        for sx in (-1, 1):
            for sy in (-1, 1):
                cyl("FLOOR_PLATE_%d_SCREW_%d_%d" % (j, sx, sy), (xx + sx * (ww / 2 - .055), yy + sy * (hh / 2 - .055), .419),
                    .012, .008, "steel", "Z", 8, services)
        box("FLOOR_PLATE_%d_LIFT_SLOT" % j, (xx, yy - .05, .417), (.14, .022, .004), "ink", .004, services)
    # Five short pendants reproduce the reference's horizontal ceiling rhythm.
    # They sit forward and below the beam so the hero view sees each fixture.
    # Emitters are all the same canonical green; housings stay metal.
    lamps = group("PRACTICAL_LIGHT_FIXTURES")
    pendant_positions = ((-3.35, -.82, 3.66), (-1.75, -.82, 3.72),
                         (-.15, -.82, 3.69), (1.45, -.82, 3.74), (3.05, -.82, 3.68))
    for j, (xx, yy, zz) in enumerate(pendant_positions):
        for side in (-1, 1):
            xh = xx + side * .36
            pipe("PENDANT_%d_SUSPENSION_%d" % (j, side), [(xh, yy, 4.17), (xh, yy, zz + .035)], .008, "dark", lamps)
            cyl("PENDANT_%d_CEILING_MOUNT_%d" % (j, side), (xh, yy, 4.17), .04, .025, "metal", "Z", 20, lamps)
        box("PENDANT_%d_HOUSING" % j, (xx, yy, zz), (1.09, .115, .072), "metal", .018, lamps)
        box("PENDANT_%d_GREEN_EMITTER" % j, (xx, yy, zz - .044), (1.01, .074, .018), "green", .006, lamps)
        box("PENDANT_%d_GREEN_FRONT_DIFFUSER" % j, (xx, yy - .064, zz - .027), (1.01, .014, .023), "green", .003, lamps)
        for side in (-1, 1):
            box("PENDANT_%d_ENDCAP_%d" % (j, side), (xx + side * .556, yy, zz), (.038, .14, .088), "dark", .010, lamps)
    lamps["pendant_bar_count"] = 5

    root["asset_role"] = "SPLICE-01 shot-planning interior"
    root["coordinates"] = "X right; Y back; Z up; floor top 0.38 m"
    root["reference_status"] = "Modeled interpretation of supplied concept; no operating-state claim"
    root["practical_emitter_color"] = "#4CFFA9"
    root["archive_binder_count"] = binder_count
    return root

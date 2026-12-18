"""Detailed four-port hardware for the SPLICE-01 room asset.

Blender coordinates: X right, Y back, Z up.  Geometry is authored in world
coordinates and parented to four identity-transform empties.  Importing this
module does not create objects.  Call ``build_ports(api)`` from the room builder.

The supplied api owns materials and the usual primitive factories.  This module
adds bounded-resolution swept pipes and genuinely open chamfered frames so the
hardware remains useful in an exported close-up model, not only in a render.
"""

import math
import bpy
from mathutils import Vector


def build_ports(api):
    """Return IN, OUT, ECON, GOV parent objects and a world-space anchors dict."""
    m = api.mat
    parents = {
        "IN": api.group("PORT_IN_assembly"),
        "OUT": api.group("PORT_OUT_assembly"),
        "ECON": api.group("ECON_assembly"),
        "GOV": api.group("GOV_assembly"),
    }
    bolt_meshes = {}

    def own(obj, parent):
        api.parent(obj, parent)
        return obj

    def box(name, loc, dims, material, parent, bevel=0.025):
        return own(api.box(name, loc, dims, m[material], bevel=bevel), parent)

    def cyl(name, loc, radius, depth, material, parent, axis="Z", vertices=24):
        return own(api.cyl(name, loc, radius, depth, m[material],
                           axis=axis, vertices=vertices), parent)

    def mesh(name, verts, faces, material, parent, smooth=False):
        data = bpy.data.meshes.new(name + "_mesh")
        data.from_pydata(verts, [], faces)
        data.update()
        obj = bpy.data.objects.new(name, data)
        bpy.context.scene.collection.objects.link(obj)
        data.materials.append(m[material])
        if hasattr(api, "uv"):
            api.uv(obj)
        if smooth:
            for polygon in data.polygons:
                polygon.use_smooth = True
        return own(obj, parent)

    def label(name, body, loc, size, parent, material="green"):
        obj = api.text(name, body, loc, size, m[material],
                       rotation=(math.pi / 2.0, 0.0, 0.0))
        if hasattr(obj.data, "align_x"):
            obj.data.align_x = "CENTER"
            obj.data.align_y = "CENTER"
            # Millimetre-scale lettering does not need the host font factory's
            # high-resolution bevel; retaining it would dominate the port mesh.
            obj.data.resolution_u = 4
            obj.data.bevel_resolution = 0
            obj.data.bevel_depth = 0.0
            obj.data.extrude = min(size * 0.008, 0.0015)
        return own(obj, parent)

    def rod(name, start, end, radius, material, parent, vertices=12):
        a, b = Vector(start), Vector(end)
        direction = b - a
        obj = cyl(name, (a + b) * 0.5, radius, direction.length,
                  material, parent, vertices=vertices)
        obj.rotation_mode = "QUATERNION"
        obj.rotation_quaternion = direction.to_track_quat("Z", "Y")
        return obj

    def sweep(name, points, radius, material, parent, sides=10):
        """Circular pipe with an explicit, export-bounded polygon budget."""
        pts = []
        for point in points:
            v = Vector(point)
            if not pts or (v - pts[-1]).length > 0.00001:
                pts.append(v)
        if len(pts) < 2:
            raise ValueError("A swept pipe needs at least two distinct points")
        verts, faces, previous_normal = [], [], None
        for index, point in enumerate(pts):
            if index == 0:
                tangent = (pts[1] - point).normalized()
            elif index == len(pts) - 1:
                tangent = (point - pts[index - 1]).normalized()
            else:
                tangent = (pts[index + 1] - pts[index - 1]).normalized()
            if previous_normal is not None:
                normal = previous_normal - tangent * previous_normal.dot(tangent)
            else:
                ref = Vector((0, 0, 1)) if abs(tangent.z) < 0.88 else Vector((0, 1, 0))
                normal = ref - tangent * ref.dot(tangent)
            if normal.length < 0.0001:
                normal = tangent.cross(Vector((1, 0, 0)))
                if normal.length < 0.0001:
                    normal = tangent.cross(Vector((0, 1, 0)))
            normal.normalize()
            binormal = tangent.cross(normal).normalized()
            previous_normal = normal
            for side in range(sides):
                angle = 2.0 * math.pi * side / sides
                verts.append(tuple(point + radius * (
                    math.cos(angle) * normal + math.sin(angle) * binormal)))
        for ring in range(len(pts) - 1):
            for side in range(sides):
                j = (side + 1) % sides
                faces.append((ring * sides + side, ring * sides + j,
                              (ring + 1) * sides + j, (ring + 1) * sides + side))
        faces.append(tuple(reversed(range(sides))))
        faces.append(tuple((len(pts) - 1) * sides + k for k in range(sides)))
        obj = mesh(name, verts, faces, material, parent, smooth=True)
        obj.data.polygons[-1].use_smooth = False
        obj.data.polygons[-2].use_smooth = False
        return obj

    def oct_profile(width, height, chamfer):
        x, z = width / 2.0, height / 2.0
        c = min(chamfer, x * 0.4, z * 0.4)
        return [(-x + c, -z), (x - c, -z), (x, -z + c), (x, z - c),
                (x - c, z), (-x + c, z), (-x, z - c), (-x, -z + c)]

    def frame(name, center, width, height, depth, border, material, parent,
              chamfer=0.18, bevel=0.008):
        """Open eight-sided rectangular flange in the XZ plane, depth along Y."""
        cx, cy, cz = center
        outer = oct_profile(width, height, chamfer)
        inner = oct_profile(width - 2 * border, height - 2 * border,
                            max(0.04, chamfer - border * 0.35))
        verts = []
        for y, profile in ((cy - depth / 2, outer), (cy - depth / 2, inner),
                           (cy + depth / 2, outer), (cy + depth / 2, inner)):
            verts.extend((cx + x, y, cz + z) for x, z in profile)
        faces = []
        for k in range(8):
            j = (k + 1) % 8
            faces.extend(((k, j, 8 + j, 8 + k),
                          (16 + j, 16 + k, 24 + k, 24 + j),
                          (k, 16 + k, 16 + j, j),
                          (8 + j, 24 + j, 24 + k, 8 + k)))
        obj = mesh(name, verts, faces, material, parent)
        if bevel:
            mod = obj.modifiers.new("Machined edge breaks", "BEVEL")
            mod.width = bevel
            mod.segments = 1
        return obj

    def collar(name, center, outer, inner, depth, material, parent,
               axis="X", segments=20):
        """Hollow coupling ring; real bore stays visible around the pipe."""
        c = Vector(center)
        if axis == "X":
            axial, u, v = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
        elif axis == "Y":
            axial, u, v = Vector((0, 1, 0)), Vector((0, 0, 1)), Vector((1, 0, 0))
        else:
            axial, u, v = Vector((0, 0, 1)), Vector((1, 0, 0)), Vector((0, 1, 0))
        verts = []
        for axial_offset, r in ((-depth / 2, outer), (-depth / 2, inner),
                                (depth / 2, outer), (depth / 2, inner)):
            for k in range(segments):
                a = 2 * math.pi * k / segments
                verts.append(tuple(c + axial * axial_offset +
                                   r * (u * math.cos(a) + v * math.sin(a))))
        faces = []
        for k in range(segments):
            j = (k + 1) % segments
            faces.extend(((k, segments + k, segments + j, j),
                          (2 * segments + j, 3 * segments + j,
                           3 * segments + k, 2 * segments + k),
                          (k, j, 2 * segments + j, 2 * segments + k),
                          (segments + j, segments + k,
                           3 * segments + k, 3 * segments + j)))
        obj = mesh(name, verts, faces, material, parent)
        for polygon in obj.data.polygons:
            polygon.use_smooth = polygon.index % 4 in (2, 3)
        return obj

    def bolt(name, loc, parent, axis="Y", radius=0.030):
        # Copy the object, share its geometry/material.  Separate prototypes for
        # each axis preserve whatever primitive orientation the host API uses.
        key = (axis, round(radius, 4))
        vector = {"X": Vector((1, 0, 0)), "Y": Vector((0, 1, 0)),
                  "Z": Vector((0, 0, 1))}[axis]
        if key not in bolt_meshes:
            head = cyl(name + "_hex", loc, radius, radius * 1.2,
                       "steel", parent, axis=axis, vertices=6)
            washer = cyl(name + "_washer", Vector(loc) + vector * radius * 0.6,
                         radius * 1.55, radius * 0.35, "metal", parent,
                         axis=axis, vertices=12)
            bolt_meshes[key] = (head, washer)
            return head
        template, washer_template = bolt_meshes[key]
        head = template.copy()
        head.name = name + "_hex"
        head.data = template.data
        bpy.context.scene.collection.objects.link(head)
        head.location = loc
        own(head, parent)
        washer = washer_template.copy()
        washer.name = name + "_washer"
        washer.data = washer_template.data
        bpy.context.scene.collection.objects.link(washer)
        washer.location = Vector(loc) + vector * radius * 0.6
        own(washer, parent)
        return head

    # ------------------------------------------------------------------ IN --
    p = parents["IN"]
    ix, iy, iz = -6.25, -2.23, 1.72
    # Concrete shell, distinct armored throat, and a projecting threshold.
    box("PORT_IN_left_shell", (ix - 0.91, iy, iz), (0.18, 1.96, 2.60),
        "concrete", p, 0.055)
    box("PORT_IN_right_mount", (ix + 0.91, iy, iz), (0.18, 1.96, 2.60),
        "concrete", p, 0.055)
    box("PORT_IN_roof_shell", (ix, iy, 3.10), (2.02, 1.96, 0.25),
        "concrete", p, 0.045)
    box("PORT_IN_threshold_casting", (ix, -2.37, 0.31), (2.06, 2.36, 0.26),
        "concrete", p, 0.045)
    frame("PORT_IN_front_cast_flange", (ix, -3.23, iz), 2.06, 2.91, 0.25,
          0.20, "concrete", p, chamfer=0.25, bevel=0.018)
    frame("PORT_IN_front_armor_flange", (ix, -3.265, iz), 1.80, 2.66, 0.19,
          0.11, "metal", p, chamfer=0.23)
    frame("PORT_IN_rubber_throat_seal", (ix, -3.16, iz), 1.63, 2.47, 0.09,
          0.045, "dark", p, chamfer=0.20, bevel=0.0)
    # A sequence of actual open ribs makes the chamber legible at oblique views.
    for n, y in enumerate((-3.02, -2.69, -2.36, -2.03, -1.70, -1.39)):
        frame("PORT_IN_inner_rib_%02d" % n, (ix, y, iz),
              1.62, 2.43, 0.065, 0.085, "steel" if n % 2 == 0 else "metal",
              p, chamfer=0.22, bevel=0.006)
        for side in (-1, 1):
            box("PORT_IN_rib_foot_%02d_%s" % (n, side),
                (ix + side * 0.69, y, 0.58), (0.13, 0.15, 0.16),
                "metal", p, 0.014)
    box("PORT_IN_rear_shadow_panel", (ix, -1.265, iz), (1.56, 0.055, 2.31),
        "dark", p, 0.035)
    # Recessed threshold slats and side rails, no separate world floor.
    for n in range(8):
        box("PORT_IN_floor_grate_%02d" % n, (ix, -3.38 + n * 0.27, 0.475),
            (1.47, 0.045, 0.045), "steel", p, 0.006)
    for side in (-1, 1):
        box("PORT_IN_threshold_edge_%s" % side, (ix + side * 0.78, -2.42, 0.46),
            (0.075, 2.14, 0.08), "metal", p, 0.012)
        for n, y in enumerate((-3.09, -2.43, -1.77)):
            sweep("PORT_IN_guidelight_%s_%02d" % (side, n),
                  [(ix + side * 0.69, y, 0.75),
                   (ix + side * 0.69, y, 2.64),
                   (ix + side * 0.53, y, 2.80)],
                  0.014, "green", p, sides=8)
    for x in (ix - 0.46, ix + 0.46):
        box("PORT_IN_ceiling_light_carrier", (x, -2.28, 2.87),
            (0.075, 1.65, 0.075), "metal", p, 0.009)
        box("PORT_IN_ceiling_practical", (x, -2.28, 2.825),
            (0.027, 1.52, 0.018), "green", p, 0.005)
    for n, (dx, dz) in enumerate(((-0.88, -1.15), (-0.88, -0.42),
                                   (-0.88, 0.42), (-0.88, 1.15),
                                   (0.88, -1.15), (0.88, -0.42),
                                   (0.88, 0.42), (0.88, 1.15))):
        bolt("PORT_IN_flange_bolt_%02d" % n, (ix + dx, -3.378, iz + dz), p)
    for side in (-1, 1):
        box("PORT_IN_latch_body_%s" % side, (ix + side * 0.875, -3.385, 2.15),
            (0.13, 0.10, 0.35), "metal", p, 0.022)
        cyl("PORT_IN_latch_pivot_%s" % side,
            (ix + side * 0.875, -3.454, 2.19), 0.052, 0.055,
            "steel", p, axis="Y", vertices=12)
    # West-face socket provides the unambiguous directional IN anchor.
    cyl("PORT_IN_side_gland_body", (-7.225, -2.00, iz), 0.23, 0.27,
        "metal", p, axis="X")
    collar("PORT_IN_side_socket_collar", (-7.385, -2.00, iz),
           0.265, 0.155, 0.095, "steel", p, axis="X", segments=24)
    cyl("PORT_IN_side_socket_recess", (-7.40, -2.00, iz), 0.15, 0.025,
        "dark", p, axis="X")
    collar("PORT_IN_side_socket_signal_ring", (-7.425, -2.00, iz),
           0.148, 0.121, 0.016, "green", p, axis="X", segments=24)
    box("PORT_IN_service_box", (-7.205, -1.56, 2.61), (0.24, 0.43, 0.57),
        "metal", p, 0.035)
    for n in range(4):
        box("PORT_IN_service_vent_%02d" % n, (-7.336, -1.56, 2.45 + n * 0.09),
            (0.018, 0.28, 0.025), "dark", p, 0.003)
    sweep("PORT_IN_service_harness", [(-7.22, -1.56, 2.91),
          (-7.16, -1.56, 3.22), (-6.95, -1.72, 3.27),
          (-6.72, -2.05, 3.27)], 0.027, "dark", p)
    box("PORT_IN_sign_bracket", (-7.045, -3.39, 1.65), (0.73, 0.13, 0.48),
        "metal", p, 0.024)
    box("PORT_IN_sign_face", (-7.045, -3.463, 1.65), (0.65, 0.022, 0.40),
        "dark", p, 0.014)
    label("PORT_IN_sign_text", "IN", (-7.045, -3.483, 1.65), 0.20, p)
    for n, (dx, dz) in enumerate(((-0.285, -0.155), (0.285, -0.155),
                                   (-0.285, 0.155), (0.285, 0.155))):
        bolt("PORT_IN_sign_screw_%02d" % n,
             (-7.045 + dx, -3.485, 1.65 + dz), p, radius=0.018)

    # ----------------------------------------------------------------- OUT --
    p = parents["OUT"]
    ox, oy, oz = 5.92, -1.60, 2.00
    box("PORT_OUT_wall_mount", (5.36, oy, oz), (0.20, 1.48, 1.54),
        "concrete", p, 0.05)
    box("PORT_OUT_mount_backplate", (5.485, oy, oz), (0.075, 1.30, 1.34),
        "metal", p, 0.025)
    box("PORT_OUT_dispatch_casting", (ox, oy, oz), (1.27, 1.14, 1.07),
        "metal", p, 0.105)
    box("PORT_OUT_upper_cassette", (ox - 0.03, oy + 0.01, 2.60),
        (1.22, 0.96, 0.19), "steel", p, 0.035)
    box("PORT_OUT_lower_cassette", (ox, oy, 1.40), (1.29, 1.05, 0.17),
        "metal", p, 0.035)
    # Replace a featureless cube with stepped panels, cooling ribs and a socket.
    for n in range(8):
        box("PORT_OUT_upper_fin_%02d" % n, (5.43 + n * 0.14, oy, 2.735),
            (0.028, 0.85, 0.12), "metal", p, 0.007)
    for y in (oy - 0.53, oy + 0.53):
        rod("PORT_OUT_dispatch_guide", (5.30, y, 2.58), (6.59, y, 2.58),
            0.035, "steel", p)
        for x in (5.35, 6.52):
            box("PORT_OUT_guide_clamp", (x, y, 2.56), (0.13, 0.12, 0.21),
                "metal", p, 0.018)
    # Front inset plaque mirrors the reference OUT service cassette.
    box("PORT_OUT_front_bezel", (ox, -2.194, oz), (1.07, 0.075, 0.69),
        "steel", p, 0.045)
    box("PORT_OUT_front_inset", (ox, -2.239, oz), (0.94, 0.025, 0.55),
        "dark", p, 0.024)
    label("PORT_OUT_label", "OUT", (ox, -2.259, 2.025), 0.235, p)
    box("PORT_OUT_front_signal", (ox, -2.267, 1.761), (0.86, 0.018, 0.035),
        "green", p, 0.007)
    for n, (dx, dz) in enumerate(((-0.46, -0.255), (0.46, -0.255),
                                   (-0.46, 0.255), (0.46, 0.255))):
        bolt("PORT_OUT_front_screw_%02d" % n, (ox + dx, -2.267, oz + dz),
             p, radius=0.021)
    # Right-facing optical mouth and bolted outer collar.
    cyl("PORT_OUT_socket_body", (6.545, oy, oz), 0.34, 0.13,
        "metal", p, axis="X", vertices=24)
    collar("PORT_OUT_socket_flange", (6.625, oy, oz),
           0.345, 0.218, 0.075, "steel", p, axis="X", segments=24)
    cyl("PORT_OUT_optical_dark_recess", (6.645, oy, oz), 0.212, 0.018,
        "dark", p, axis="X", vertices=24)
    collar("PORT_OUT_optical_signal", (6.664, oy, oz),
           0.196, 0.174, 0.012, "green", p, axis="X", segments=24)
    for n in range(6):
        a = n * math.pi / 3
        bolt("PORT_OUT_outer_collar_bolt_%02d" % n,
             (6.679, oy + 0.278 * math.cos(a), oz + 0.278 * math.sin(a)),
             p, axis="X", radius=0.021)
    # Two articulated under-supports with real pivot blocks and piston sleeves.
    for side, y in enumerate((-2.00, -1.20)):
        start, end = (5.38, y, 0.92), (6.36, y, 1.39)
        rod("PORT_OUT_support_strut_%02d" % side, start, end,
            0.047, "steel", p)
        rod("PORT_OUT_support_sleeve_%02d" % side, start,
            tuple(Vector(start).lerp(Vector(end), 0.58)), 0.072, "metal", p)
        for n, loc in enumerate((start, end)):
            box("PORT_OUT_support_pivot_block_%02d_%02d" % (side, n), loc,
                (0.19, 0.17, 0.17), "metal", p, 0.025)
            cyl("PORT_OUT_support_pivot_%02d_%02d" % (side, n),
                (loc[0], y - 0.105, loc[2]), 0.071, 0.045,
                "steel", p, axis="Y", vertices=12)
    box("PORT_OUT_service_junction", (5.62, -0.84, 2.17), (0.48, 0.34, 0.68),
        "metal", p, 0.045)
    for n in range(3):
        cyl("PORT_OUT_service_gland_%02d" % n, (5.58 + 0.13 * n, -0.84, 2.55),
            0.050, 0.14, "dark", p, vertices=12)
    sweep("PORT_OUT_control_cable", [(5.57, -0.84, 2.63), (5.57, -0.84, 2.85),
          (5.33, -0.72, 2.90), (5.15, -0.65, 2.78)], 0.027, "dark", p)

    # ---------------------------------------------------------------- ECON --
    p = parents["ECON"]
    # Underfloor meter/distribution housing: pipes enter its actual side bores.
    ex, ey, ez = 0.48, -2.35, -0.79
    box("ECON_distribution_casting", (ex, ey, ez), (1.42, 0.88, 1.52),
        "metal", p, 0.105)
    box("ECON_distribution_front", (ex, ey - 0.45, ez), (1.20, 0.09, 1.32),
        "steel", p, 0.036)
    box("ECON_inset_status_panel", (ex - 0.29, ey - 0.507, ez + 0.02),
        (0.26, 0.025, 0.83), "dark", p, 0.015)
    for n in range(5):
        box("ECON_status_lamp_%02d" % n,
            (ex - 0.29, ey - 0.528, ez + 0.31 - n * 0.145),
            (0.075, 0.018, 0.046), "green", p, 0.007)
    box("ECON_front_service_cover", (ex + 0.20, ey - 0.515, ez + 0.04),
        (0.43, 0.055, 0.78), "metal", p, 0.024)
    for n in range(5):
        box("ECON_service_louver_%02d" % n,
            (ex + 0.20, ey - 0.551, ez + 0.29 - n * 0.10),
            (0.30, 0.018, 0.028), "dark", p, 0.004)
    label("ECON_meter_label", "ECON", (ex, ey - 0.558, ez - 0.50), 0.11, p)
    for n, (dx, dz) in enumerate(((-0.52, -0.56), (0.52, -0.56),
                                   (-0.52, 0.56), (0.52, 0.56))):
        bolt("ECON_face_bolt_%02d" % n, (ex + dx, ey - 0.559, ez + dz),
             p, radius=0.026)
    for x in (ex - 0.40, ex + 0.40):
        box("ECON_suspension_leg", (x, ey + 0.14, -0.15),
            (0.16, 0.27, 0.45), "metal", p, 0.018)
        box("ECON_suspension_foot", (x, ey + 0.14, 0.045),
            (0.31, 0.39, 0.09), "steel", p, 0.014)
    for strand in range(3):
        y0 = ey + (strand - 1) * 0.12
        z0 = -0.55 - strand * 0.20
        x0 = 4.93 + strand * 0.13
        bend = 0.43 + strand * 0.06
        pts = [(x0, y0, 1.08), (x0, y0, z0 + bend)]
        # Right riser: a true radius bend into the underfloor horizontal run.
        for n in range(1, 10):
            t = (math.pi / 2) * n / 9
            pts.append((x0 - bend + bend * math.cos(t), y0,
                        z0 + bend - bend * math.sin(t)))
        pts.extend(((3.45, y0, z0), (2.10, y0, z0),
                    (1.25, y0, z0), (-0.30, y0, z0)))
        # Three deliberately parallel hanging loops, matching the reference.
        # The old braided crossing is replaced by identical eased silhouettes
        # translated in Y/Z.  The larger drop leaves visible air below the hull.
        left_z = -1.15 - strand * 0.20
        b0 = Vector((-0.30, y0, z0))
        b1 = Vector((-1.05, y0, z0))
        b2 = Vector((-1.55, y0, left_z))
        b3 = Vector((-2.45, y0, left_z))
        for n in range(1, 17):
            t = n / 16
            u = 1 - t
            pts.append(tuple(u**3 * b0 + 3 * u*u*t * b1 +
                             3 * u*t*t * b2 + t**3 * b3))
        # Broad nested bends turn the lower parallel runs into vertical risers.
        left_x = -4.18 - strand * 0.12
        bend2 = 0.58 + strand * 0.055
        bend_center_x = left_x + bend2
        pts.append((bend_center_x, y0, left_z))
        for n in range(1, 10):
            t = (math.pi / 2) * n / 9
            pts.append((bend_center_x - bend2 * math.sin(t), y0,
                        left_z + bend2 - bend2 * math.cos(t)))
        pts.append((left_x, y0, 0.12))
        sweep("ECON_copper_parallel_loop_%02d" % strand, pts, 0.052,
              "copper", p, sides=12)
        for n, x in enumerate((-0.29, 1.25)):
            collar("ECON_meter_collar_%02d_%02d" % (strand, n),
                   (x, y0, z0), 0.110, 0.059, 0.15, "metal", p)
            collar("ECON_collar_steel_band_%02d_%02d" % (strand, n),
                   (x + (-0.075 if n == 0 else 0.075), y0, z0),
                   0.101, 0.059, 0.045, "steel", p)
        for n, z in enumerate((0.92, 0.64)):
            collar("ECON_right_riser_union_%02d_%02d" % (strand, n),
                   (x0, y0, z), 0.093, 0.059, 0.10, "metal", p, axis="Z")
        collar("ECON_left_ceiling_gland_%02d" % strand,
               (left_x, y0, 0.105), 0.104, 0.059, 0.16,
               "metal", p, axis="Z")
        for x in (2.10, 3.45):
            collar("ECON_run_clamp_%02d_%s" % (strand, str(x)),
                   (x, y0, z0), 0.087, 0.059, 0.065, "steel", p,
                   segments=16)
            saddle_front, saddle_back = y0 + 0.071, ey + 0.205
            box("ECON_clamp_saddle_%02d_%s" % (strand, str(x)),
                (x, (saddle_front + saddle_back) * 0.5, z0),
                (0.10, saddle_back - saddle_front, 0.09), "metal", p, 0.009)
    # The small brackets belong to the conduit assembly, not to a global floor.
    for n, x in enumerate((2.10, 3.45)):
        box("ECON_run_support_%02d" % n, (x, ey + 0.29, -0.66),
            (0.15, 0.22, 0.86), "metal", p, 0.023)
        box("ECON_run_support_top_%02d" % n, (x, ey + 0.29, -0.19),
            (0.32, 0.40, 0.11), "steel", p, 0.014)
        for z in (-0.98, -0.38):
            bolt("ECON_support_bolt_%02d_%s" % (n, str(z)),
                 (x, ey + 0.165, z), p, radius=0.024)
    box("ECON_right_riser_shield", (5.08, ey + 0.22, 0.58),
        (0.60, 0.18, 1.10), "metal", p, 0.045)
    for n in range(3):
        box("ECON_riser_shield_rib_%02d" % n, (5.08, ey + 0.11, 0.22 + n * 0.30),
            (0.64, 0.08, 0.07), "steel", p, 0.012)

    # ------------------------------------------------------------------ GOV --
    p = parents["GOV"]
    gx, gy = 0.30, 0.50
    cyl("GOV_roof_plinth", (gx, gy, 4.695), 0.56, 0.17,
        "concrete", p, vertices=8)
    cyl("GOV_octagonal_mount", (gx, gy, 4.835), 0.445, 0.14,
        "metal", p, vertices=8)
    collar("GOV_base_seal", (gx, gy, 4.94), 0.35, 0.22, 0.075,
           "dark", p, axis="Z", segments=24)
    cyl("GOV_beacon_base", (gx, gy, 5.025), 0.285, 0.11,
        "steel", p, vertices=8)
    # An octagonal guard and four articulated feet around a segmented beacon.
    guard = [(gx + 0.61 * math.cos(k * math.pi / 4),
              gy + 0.61 * math.sin(k * math.pi / 4), 5.005) for k in range(9)]
    sweep("GOV_octagonal_guard_rail", guard, 0.020, "steel", p, sides=8)
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        foot = (gx + 0.48 * math.cos(a), gy + 0.48 * math.sin(a), 4.77)
        upper = (gx + 0.25 * math.cos(a), gy + 0.25 * math.sin(a), 5.12)
        rod("GOV_articulated_support_%02d" % k, foot, upper, 0.027, "metal", p)
        box("GOV_foot_%02d" % k, (foot[0], foot[1], 4.73),
            (0.19, 0.19, 0.065), "steel", p, 0.014)
        bolt("GOV_foot_bolt_%02d" % k, (foot[0], foot[1], 4.784),
             p, axis="Z", radius=0.023)
        rod("GOV_guard_stanchion_%02d" % k,
            (gx + 0.59 * math.cos(a), gy + 0.59 * math.sin(a), 4.78),
            (gx + 0.59 * math.cos(a), gy + 0.59 * math.sin(a), 5.005),
            0.018, "steel", p, vertices=10)
    cyl("GOV_beacon_inner_core", (gx, gy, 5.465), 0.166, 0.72,
        "green", p, vertices=16)
    cyl("GOV_beacon_protective_lens", (gx, gy, 5.465), 0.223, 0.72,
        "glass", p, vertices=16)
    for n, z in enumerate((5.13, 5.31, 5.49, 5.67, 5.83)):
        collar("GOV_beacon_structural_band_%02d" % n,
               (gx, gy, z), 0.254, 0.225, 0.047, "metal", p,
               axis="Z", segments=16)
        if n < 4:
            collar("GOV_beacon_signal_band_%02d" % n,
                   (gx, gy, z + 0.064), 0.235, 0.221, 0.046, "green", p,
                   axis="Z", segments=16)
    for k in range(8):
        a = math.pi / 8 + k * math.pi / 4
        rod("GOV_vertical_guard_%02d" % k,
            (gx + 0.263 * math.cos(a), gy + 0.263 * math.sin(a), 5.10),
            (gx + 0.263 * math.cos(a), gy + 0.263 * math.sin(a), 5.86),
            0.014, "steel", p, vertices=8)
    cyl("GOV_top_octagonal_cap", (gx, gy, 5.884), 0.305, 0.075,
        "metal", p, vertices=8)
    cyl("GOV_sensor_stem", (gx, gy, 6.005), 0.025, 0.19,
        "steel", p, vertices=12)
    cyl("GOV_sensor_tip", (gx, gy, 6.11), 0.034, 0.027,
        "green", p, vertices=12)
    box("GOV_control_junction", (gx + 0.68, gy + 0.08, 4.83),
        (0.30, 0.35, 0.29), "metal", p, 0.035)
    sweep("GOV_control_cable", [(gx + 0.54, gy + 0.08, 4.81),
          (gx + 0.45, gy + 0.08, 4.80), (gx + 0.38, gy, 4.88),
          (gx + 0.30, gy, 5.02)], 0.022, "dark", p, sides=8)
    box("GOV_identification_plate", (gx, gy - 0.46, 4.865),
        (0.38, 0.025, 0.12), "dark", p, 0.009)
    label("GOV_identification_text", "GOV", (gx, gy - 0.478, 4.868),
          0.072, p)

    anchors = {
        "IN": (-7.44, -2.00, 1.72),
        "OUT": (6.68, -1.60, 2.00),
        "ECON": (0.48, -2.91, -0.79),
        "GOV": (0.30, 0.50, 6.11),
    }
    return {**parents, "anchors": anchors}

"""DOME-01: furnished geodesic collaboration chamber.

Built with direct Blender data creation through the shared master-asset API.
Meters; Z up; entry faces -Y; the primary stone slab starts at Z=0.
Importing this file has no scene side effects.
"""

import math

import bpy
from mathutils import Matrix, Vector


def build_dome(api):
    root = api.root if api.root is not None else api.group("SPAWN_DOME_01")
    root.name = "SPAWN_DOME_01"
    api.root = root
    root["asset_id"] = "spawn.dome-01.master.v1"
    root["origin_description"] = "center of underside of primary floor slab"
    root["canopy_construction"] = "subdivision-2 icosahedron, clipped hemisphere; solid triangular glass"
    root["emission_srgb"] = "#4CFFA9"
    root["practical_fixture_count"] = 5

    m = api.mat
    glass = bpy.data.materials.new("MAT_DOME_ClearNeutralGlass_NonEmissive")
    glass.use_nodes = True
    shader = glass.node_tree.nodes.get("Principled BSDF")
    # Inspection glazing retains the solid pane geometry while allowing the
    # furnished chamber to read through two faces of each pane in a GLB viewer.
    # Reduced Fresnel response prevents studio softboxes becoming white facets.
    shader.inputs["Base Color"].default_value = (0.94, 0.97, 0.96, 0.16)
    shader.inputs["Metallic"].default_value = 0.0
    shader.inputs["Roughness"].default_value = 0.12
    shader.inputs["Transmission Weight"].default_value = 0.88
    shader.inputs["IOR"].default_value = 1.12
    shader.inputs["Specular IOR Level"].default_value = 0.18
    shader.inputs["Alpha"].default_value = 0.16
    shader.inputs["Emission Strength"].default_value = 0.0
    glass.diffuse_color = (0.94, 0.97, 0.96, 0.16)
    glass.surface_render_method = "DITHERED"
    glass["non_emissive"] = True
    glass["glazing_presentation"] = "clear inspection glazing; portable Principled alpha blend and transmission"

    groups = {name: api.group("DOME_" + name) for name in (
        "01_STONE_AND_FLOOR", "02_GEODESIC_CANOPY", "03_ENTRANCE",
        "04_COLLABORATION", "05_STORAGE", "06_PRACTICALS",
        "07_UNDERSIDE_STRUCTURE", "08_SERVICE_MANIFOLD", "09_PORTS")}

    def own(obj, group):
        api.parent(obj, groups[group] if isinstance(group, str) else group)
        return obj

    def material(value):
        return m[value] if isinstance(value, str) else value

    def box(name, loc, dims, mat, group, bevel=0.02, angle=0.0):
        obj = api.box("DOME_" + name, loc, dims, material(mat), bevel)
        obj.rotation_euler.z = angle
        return own(obj, group)

    def cyl(name, loc, radius, depth, mat, group, axis="Z", vertices=32):
        return own(api.cyl("DOME_" + name, loc, radius, depth,
                           material(mat), axis, vertices), group)

    def mesh(name, verts, faces, mat, group, bevel=0.0, smooth=False):
        obj = api.mesh("DOME_" + name, verts, faces, material(mat), bevel)
        if smooth:
            for polygon in obj.data.polygons:
                polygon.use_smooth = len(polygon.vertices) == 4
        return own(obj, group)

    def label(name, body, loc, size, group, mat="paper", rotation=(math.pi / 2, 0, 0)):
        obj = api.text("DOME_" + name, body, loc, size, material(mat), rotation)
        obj.data.align_x = "CENTER"
        obj.data.resolution_u = 4
        obj.data.bevel_depth = 0.0
        obj.data.bevel_resolution = 0
        obj.data.extrude = 0.001
        return own(obj, group)

    def ring(name, outer, inner, bottom, top, mat, group, start=0.0,
             end=2 * math.pi, steps=96, bevel=0.0):
        verts = []
        for z, radius in ((bottom, outer), (bottom, inner), (top, outer), (top, inner)):
            for i in range(steps + 1):
                a = start + (end - start) * i / steps
                verts.append((radius * math.cos(a), radius * math.sin(a), z))
        n = steps + 1
        faces = []
        for i in range(steps):
            j = i + 1
            faces.extend(((i, j, 2 * n + j, 2 * n + i),
                          (n + j, n + i, 3 * n + i, 3 * n + j),
                          (2 * n + i, 2 * n + j, 3 * n + j, 3 * n + i),
                          (j, i, n + i, n + j)))
        faces.extend(((0, 2 * n, 3 * n, n),
                      (steps, n + steps, 3 * n + steps, 2 * n + steps)))
        return mesh(name, verts, faces, mat, group, bevel)

    def add_rod(verts, faces, start, end, radius, sides=10):
        a, b = Vector(start), Vector(end)
        tangent = b - a
        if tangent.length < 0.0001:
            return
        tangent.normalize()
        reference = Vector((0, 0, 1)) if abs(tangent.z) < 0.9 else Vector((0, 1, 0))
        u = tangent.cross(reference).normalized()
        v = tangent.cross(u).normalized()
        offset = len(verts)
        for point in (a, b):
            for i in range(sides):
                angle = 2 * math.pi * i / sides
                verts.append(tuple(point + radius * (u * math.cos(angle) + v * math.sin(angle))))
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((offset + i, offset + j, offset + sides + j, offset + sides + i))
        faces.append(tuple(offset + i for i in reversed(range(sides))))
        faces.append(tuple(offset + sides + i for i in range(sides)))

    def rod(name, start, end, radius, mat, group, sides=10):
        verts, faces = [], []
        add_rod(verts, faces, start, end, radius, sides)
        return mesh(name, verts, faces, mat, group, smooth=True)

    def tube(name, points, radius, mat, group, sides=10):
        points = [Vector(p) for p in points]
        verts, faces, old_u = [], [], None
        for i, point in enumerate(points):
            tangent = (points[min(i + 1, len(points) - 1)] -
                       points[max(i - 1, 0)]).normalized()
            if old_u is None:
                reference = Vector((0, 0, 1)) if abs(tangent.z) < 0.9 else Vector((0, 1, 0))
                u = tangent.cross(reference).normalized()
            else:
                u = old_u - tangent * old_u.dot(tangent)
                if u.length < 0.00001:
                    u = tangent.cross(Vector((0, 1, 0)))
                u.normalize()
            v = tangent.cross(u).normalized()
            old_u = u
            for j in range(sides):
                a = 2 * math.pi * j / sides
                verts.append(tuple(point + radius * (u * math.cos(a) + v * math.sin(a))))
        for i in range(len(points) - 1):
            for j in range(sides):
                k = (j + 1) % sides
                faces.append((i * sides + j, i * sides + k,
                              (i + 1) * sides + k, (i + 1) * sides + j))
        faces.append(tuple(reversed(range(sides))))
        faces.append(tuple((len(points) - 1) * sides + j for j in range(sides)))
        return mesh(name, verts, faces, mat, group, smooth=True)

    def at(radius, angle, z, center=(0, 0)):
        return (center[0] + radius * math.cos(angle), center[1] + radius * math.sin(angle), z)

    # Primary slab, segmented cast perimeter and individually laid timber deck.
    g = "01_STONE_AND_FLOOR"
    cyl("PrimaryStoneSlab", (0, 0, 0.22), 4.70, 0.44, "concrete", g, vertices=128)
    ring("RecessedLowerFlange", 4.66, 4.40, -0.13, 0.02, "dark", g)
    ring("PerimeterSteelReveal", 4.75, 4.58, 0.06, 0.13, "metal", g)
    for i in range(24):
        a = i * 2 * math.pi / 24
        ring("CastPerimeterSector_%02d" % i, 4.76, 4.25, 0.435, 0.605,
             "concrete", g, a + 0.002, a + 2 * math.pi / 24 - 0.002, steps=5, bevel=0.012)
        # Distinct joint plates are large enough to read at the asset's scale.
        if i % 2 == 0:
            plate = box("RimJointPlate_%02d" % i, at(4.48, a, 0.616),
                        (0.25, 0.12, 0.018), "metal", g, 0.004, a)
            for r in (4.40, 4.56):
                cyl("RimPlateBolt_%02d" % i, at(r, a, 0.632), 0.022, 0.015,
                    "steel", g, vertices=6)
    cyl("FloorShadowSubstrate", (0, 0, 0.458), 4.27, 0.035, "dark", g, vertices=96)
    for i in range(28):
        x = (i - 13.5) * 0.30
        half_length = math.sqrt(max(0, 4.28 ** 2 - (abs(x) + 0.146) ** 2))
        split = -0.55 + (i % 4) * 0.37
        for j, (begin, end) in enumerate(((-half_length, split - 0.008), (split + 0.008, half_length))):
            if end > begin:
                box("AshFloor_%02d_%s" % (i, j), (x, (begin + end) / 2, 0.481),
                    (0.291, end - begin, 0.038), "wood", g, 0.003)

    # True geodesic topology: the icosahedron is subdivided, normalized, then
    # clipped at the spring line and around the entrance. No latitude rings.
    g = "02_GEODESIC_CANOPY"
    spring_z, radius, rise = 0.70, 4.53, 4.60
    phi = (1 + math.sqrt(5)) / 2
    ico = [Vector(v).normalized() for v in (
        (-1, phi, 0), (1, phi, 0), (-1, -phi, 0), (1, -phi, 0),
        (0, -1, phi), (0, 1, phi), (0, -1, -phi), (0, 1, -phi),
        (phi, 0, -1), (phi, 0, 1), (-phi, 0, -1), (-phi, 0, 1))]
    faces = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11),
             (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
             (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9),
             (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    for _ in range(2):
        midpoint_cache = {}

        def midpoint(a, b):
            key = tuple(sorted((a, b)))
            if key not in midpoint_cache:
                midpoint_cache[key] = len(ico)
                ico.append((ico[a] + ico[b]).normalized())
            return midpoint_cache[key]

        refined = []
        for a, b, c in faces:
            ab, bc, ca = midpoint(a, b), midpoint(b, c), midpoint(c, a)
            refined.extend(((a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)))
        faces = refined
    turn = Matrix.Rotation(math.radians(18), 3, "Z")
    upright = ico[5].rotation_difference(Vector((0, 0, 1)))
    points = []
    for p in ico:
        q = turn @ (upright @ p)
        points.append(Vector((q.x * radius, q.y * radius, spring_z + q.z * rise)))

    def clip(poly, normal, distance):
        if len(poly) < 3:
            return []
        result = []
        for a, b in zip(poly, poly[1:] + poly[:1]):
            da, db = normal.dot(a) - distance, normal.dot(b) - distance
            if da >= -1e-7:
                result.append(a)
            if (da >= 0) != (db >= 0):
                result.append(a + (b - a) * (da / (da - db)))
        clean = []
        for p in result:
            if not clean or (p - clean[-1]).length > 1e-5:
                clean.append(p)
        if len(clean) > 1 and (clean[0] - clean[-1]).length < 1e-5:
            clean.pop()
        return clean if len(clean) >= 3 else []

    doorway = ((Vector((1, 0, 0)), -1.23), (Vector((-1, 0, 0)), -1.23),
               (Vector((0, -1, 0)), 3.0), (Vector((0, 0, -1)), -3.04))

    def without_door(poly):
        intersection = poly
        for normal, distance in doorway:
            intersection = clip(intersection, normal, distance)
            if not intersection:
                return [poly]
        remaining, outside = poly, []
        for normal, distance in doorway:
            piece = clip(remaining, -normal, -distance)
            if piece:
                outside.append(piece)
            remaining = clip(remaining, normal, distance)
            if not remaining:
                break
        return outside

    triangles = []
    for f in faces:
        polygon = clip([points[i] for i in f], Vector((0, 0, 1)), spring_z)
        if not polygon:
            continue
        for piece in without_door(polygon):
            for i in range(1, len(piece) - 1):
                tri = [piece[0], piece[i], piece[i + 1]]
                cross = (tri[1] - tri[0]).cross(tri[2] - tri[0])
                if cross.length > 0.0005:
                    center = sum(tri, Vector()) / 3
                    if cross.dot(center - Vector((0, 0, spring_z))) < 0:
                        tri.reverse()
                    triangles.append(tri)

    pane_verts, pane_faces, edges, joints = [], [], {}, {}
    for tri in triangles:
        center = sum(tri, Vector()) / 3
        normal = (tri[1] - tri[0]).cross(tri[2] - tri[0]).normalized()
        distances = []
        for a, b in zip(tri, tri[1:] + tri[:1]):
            distances.append((center - a).cross(b - a).length / max((b - a).length, 1e-6))
            ka, kb = tuple(round(v, 5) for v in a), tuple(round(v, 5) for v in b)
            edges[tuple(sorted((ka, kb)))] = (a, b)
            joints[ka], joints[kb] = a, b
        shrink = max(0.40, 1.0 - 0.032 / max(min(distances), 0.045))
        inset = [center + (p - center) * shrink for p in tri]
        base = len(pane_verts)
        for offset in (-0.006, 0.006):
            pane_verts.extend(tuple(p + normal * offset) for p in inset)
        pane_faces.extend(((base + 2, base + 1, base), (base + 3, base + 4, base + 5),
                           (base, base + 1, base + 4, base + 3),
                           (base + 1, base + 2, base + 5, base + 4),
                           (base + 2, base, base + 3, base + 5)))
    panes = mesh("GeodesicIndividualGlassFacets", pane_verts, pane_faces, glass, g)
    panes["pane_count"] = len(triangles)
    panes["physical_glass_thickness_m"] = 0.012
    strut_verts, strut_faces = [], []
    for a, b in edges.values():
        add_rod(strut_verts, strut_faces, a, b, 0.032, 10)
    struts = mesh("GeodesicGunmetalEdgeStruts", strut_verts, strut_faces, "metal", g, smooth=True)
    struts["strut_count"] = len(edges)
    hub_verts, hub_faces, cap_verts, cap_faces = [], [], [], []
    for point in joints.values():
        normal = Vector((point.x / radius, point.y / radius, (point.z - spring_z) / rise)).normalized()
        add_rod(hub_verts, hub_faces, point - normal * 0.043, point + normal * 0.043, 0.067, 6)
        add_rod(cap_verts, cap_faces, point + normal * 0.043, point + normal * 0.057, 0.026, 6)
    mesh("GeodesicHexJointHubs", hub_verts, hub_faces, "metal", g)
    mesh("GeodesicJointBoltCaps", cap_verts, cap_faces, "steel", g)
    opening_start, opening_end = math.radians(-74), math.radians(254)
    ring("CanopyContinuousSpringRail", 4.62, 4.44, 0.61, 0.74, "metal", g,
         opening_start, opening_end, 104, 0.005)
    ring("CanopyInnerGasketRail", 4.45, 4.39, 0.61, 0.665, "dark", g,
         opening_start, opening_end, 104)
    for a in (math.radians(v) for v in (0, 30, 60, 90, 120, 150, 180, 210, 240, 300, 330)):
        box("SpringRailMount", at(4.48, a, 0.665), (0.25, 0.14, 0.13), "dark", g, 0.012, a)

    # An open steel vestibule occupies the actual cut in the geodesic shell.
    g = "03_ENTRANCE"
    box("EntryStoneLanding", (0, -4.67, 0.24), (2.76, 1.84, 0.48), "concrete", g, 0.045)
    box("EntryLowerSteelFlange", (0, -4.75, -0.035), (2.70, 1.84, 0.11), "dark", g)
    box("EntryThreshold", (0, -5.35, 0.505), (2.32, 0.35, 0.055), "steel", g, 0.008)
    for side in (-1, 1):
        box("VestibuleJamb_%s" % side, (side * 1.23, -4.60, 1.79),
            (0.18, 1.85, 2.58), "metal", g, 0.028)
        box("VestibuleOuterCastFoot_%s" % side, (side * 1.30, -5.27, 0.79),
            (0.29, 0.48, 0.59), "concrete", g)
        box("VestibuleSideGlass_%s" % side, (side * 1.128, -4.61, 1.75),
            (0.018, 1.58, 2.34), glass, g, 0.0)
        box("VestibuleFrontRail_%s" % side, (side * 1.10, -5.47, 1.77),
            (0.060, 0.070, 2.47), "steel", g, 0.008)
        box("StowedSlidingDoor_%s" % side, (side * 0.975, -5.33, 1.73),
            (0.27, 0.026, 2.32), glass, g, 0.0)
        rod("DoorPull_%s" % side, (side * 0.87, -5.385, 1.45),
            (side * 0.87, -5.385, 1.96), 0.016, "steel", g)
    box("VestibuleRoof", (0, -4.60, 3.105), (2.65, 1.93, 0.18), "metal", g, 0.025)
    box("VestibuleRoofStoneCap", (0, -4.60, 3.225), (2.75, 2.02, 0.105), "concrete", g, 0.022)
    box("VestibuleDoorTrack", (0, -5.36, 2.975), (2.28, 0.12, 0.065), "dark", g, 0.008)
    box("EntryIdentityPlaque", (0, -5.631, 3.20), (2.22, 0.045, 0.37), "dark", g, 0.012)
    label("Identity", "DOME-01", (0, -5.658, 3.225), 0.237, g)
    label("EntrySubline", "COLLABORATION CHAMBER", (0, -5.658, 3.075), 0.052, g)
    for x in (-0.91, 0.91):
        cyl("PlaqueRivet", (x, -5.665, 3.20), 0.020, 0.012, "steel", g, "Y", 6)
    for i in range(6):
        box("EntryRecessedGrip_%s" % i, (0, -5.22 + i * 0.21, 0.491),
            (2.08, 0.024, 0.019), "dark", g, 0.002)

    # Shared circular worktable and six upholstered chairs, with a clear path
    # from the entry between the two southern chairs.
    g = "04_COLLABORATION"
    table_center = (0, 0.27)
    cyl("TableFloorShoe", (*table_center, 0.548), 0.64, 0.085, "metal", g, vertices=64)
    cyl("TableServicePedestal", (*table_center, 0.84), 0.28, 0.54, "dark", g, vertices=48)
    cyl("TablePedestalCollar", (*table_center, 1.092), 0.38, 0.095, "steel", g, vertices=48)
    cyl("TableUnderframe", (*table_center, 1.145), 1.49, 0.09, "metal", g, vertices=96)
    cyl("CircularAshWorktop", (*table_center, 1.225), 1.62, 0.105, "wood", g, vertices=128)
    cyl("TableCentralAccessPuck", (*table_center, 1.285), 0.235, 0.022, "metal", g, vertices=48)
    ring("TableCableCollar", 0.25, 0.22, 1.276, 1.292, "steel", g, steps=40)
    # The collar is centered on the same service pedestal as the table.
    collar = bpy.data.objects.get("DOME_TableCableCollar")
    collar.location.y = table_center[1]
    for index, degrees in enumerate((0, 60, 120, 180, 240, 300)):
        angle = math.radians(degrees)
        center = Vector(at(2.26, angle, 0, table_center))
        radial = Vector((math.cos(angle), math.sin(angle), 0))
        lateral = Vector((math.sin(angle), -math.cos(angle), 0))

        def chair_point(x, y, z):
            return tuple(center + lateral * x + radial * y + Vector((0, 0, z)))

        yaw = angle - math.pi / 2
        chair = api.group("DOME_Chair_%02d" % (index + 1))
        own(chair, g)
        box("ChairSeat_%02d" % index, chair_point(0, 0, 0.985),
            (0.59, 0.55, 0.105), "fabric", chair, 0.044, yaw)
        box("ChairBack_%02d" % index, chair_point(0, 0.235, 1.31),
            (0.58, 0.095, 0.53), "fabric", chair, 0.038, yaw)
        box("ChairUnderseat_%02d" % index, chair_point(0, 0, 0.913),
            (0.48, 0.45, 0.055), "metal", chair, 0.012, yaw)
        for side in (-1, 1):
            tube("ChairSled_%02d_%s" % (index, side),
                 [chair_point(side * 0.215, -0.18, 0.928),
                  chair_point(side * 0.24, -0.24, 0.58),
                  chair_point(side * 0.24, -0.19, 0.54),
                  chair_point(side * 0.24, 0.25, 0.54),
                  chair_point(side * 0.215, 0.25, 1.36)],
                 0.022, "steel", chair, sides=10)
            rod("ChairArmStem_%02d_%s" % (index, side),
                chair_point(side * 0.275, -0.1, 0.965),
                chair_point(side * 0.275, -0.1, 1.19), 0.018, "metal", chair)
            box("ChairArmCap_%02d_%s" % (index, side), chair_point(side * 0.275, 0.01, 1.205),
                (0.07, 0.34, 0.045), "wood", chair, 0.012, yaw)

    for index, degrees in enumerate((30, 150, 270)):
        angle = math.radians(degrees)
        radial = Vector((math.cos(angle), math.sin(angle), 0))
        tangent = Vector((math.sin(angle), -math.cos(angle), 0))
        center = Vector(at(0.98, angle, 1.285, table_center))
        yaw = angle - math.pi / 2
        box("MonitorFoot_%s" % index, center, (0.30, 0.22, 0.025), "metal", g, 0.008, yaw)
        rod("MonitorStand_%s" % index, center, center + Vector((0, 0, 0.19)), 0.024, "steel", g)
        back_center = center + Vector((0, 0, 0.31))
        box("MonitorBezel_%s" % index, back_center, (0.58, 0.044, 0.35), "dark", g, 0.013, yaw)
        box("MonitorNonEmissiveScreen_%s" % index, back_center + radial * 0.026,
            (0.524, 0.009, 0.288), "glass", g, 0.002, yaw)
        for row, width in enumerate((0.30, 0.38, 0.19)):
            p = back_center + radial * 0.032 + tangent * -0.055 + Vector((0, 0, 0.073 - row * 0.058))
            box("MonitorPrintedInterface_%s_%s" % (index, row), p,
                (width, 0.002, 0.009), "paper", g, 0, yaw)
        folio = Vector(at(1.18, angle + 0.42, 1.289, table_center))
        box("WorkFolio_%s" % index, folio, (0.28, 0.35, 0.018), "ink", g, 0.004, yaw + 0.10)
        box("WorkFolioPaper_%s" % index, folio + Vector((0, 0, 0.012)),
            (0.253, 0.317, 0.008), "paper", g, 0.001, yaw + 0.10)
        mug = Vector(at(1.28, angle - 0.30, 1.343, table_center))
        cyl("StonewareCup_%s" % index, mug, 0.052, 0.12, "concrete", g, vertices=20)
        cyl("CupDarkInterior_%s" % index, mug + Vector((0, 0, 0.061)), 0.041, 0.003,
            "ink", g, vertices=20)

    # Three radial credenzas leave the entry and the meeting ring unobstructed.
    g = "05_STORAGE"
    for index, degrees in enumerate((57, 90, 123)):
        angle = math.radians(degrees)
        center = Vector(at(3.61, angle, 0))
        radial = Vector((math.cos(angle), math.sin(angle), 0))
        lateral = Vector((math.sin(angle), -math.cos(angle), 0))
        yaw = angle - math.pi / 2
        box("CredenzaBody_%s" % index, center + Vector((0, 0, 1.01)),
            (1.38, 0.61, 0.96), "dark", g, 0.024, yaw)
        box("CredenzaTop_%s" % index, center + Vector((0, 0, 1.515)),
            (1.43, 0.65, 0.075), "wood", g, 0.018, yaw)
        for side in (-1, 1):
            front = center + lateral * (side * 0.343) - radial * 0.315 + Vector((0, 0, 1.025))
            box("CredenzaDoor_%s_%s" % (index, side), front,
                (0.659, 0.037, 0.85), "wood", g, 0.01, yaw)
            handle = front - radial * 0.031 + lateral * (-side * 0.22)
            rod("CredenzaPull_%s_%s" % (index, side), handle + Vector((0, 0, -0.105)),
                handle + Vector((0, 0, 0.105)), 0.014, "steel", g)
            foot = center + lateral * (side * 0.53)
            box("CredenzaPlinth_%s_%s" % (index, side), foot + Vector((0, 0, 0.54)),
                (0.12, 0.47, 0.08), "metal", g, 0.008, yaw)
        if index == 1:
            for j in range(8):
                p = center + lateral * (-0.44 + j * 0.115) + Vector((0, 0, 1.72))
                box("ArchiveBinder_%02d" % j, p, (0.082, 0.25, 0.33 + (j % 3) * 0.018),
                    "paper" if j % 4 == 0 else "ink", g, 0.004, yaw)
                stripe = p - radial * 0.133 + Vector((0, 0, 0.025))
                box("BinderSpineLabel_%02d" % j, stripe, (0.048, 0.004, 0.09),
                    "paper", g, 0.001, yaw)
        else:
            box("StorageEquipment_%s" % index, center + Vector((0, 0, 1.67)),
                (0.64, 0.39, 0.24), "metal", g, 0.018, yaw)
            for j in range(5):
                p = center - radial * 0.201 + lateral * (-0.23 + j * 0.115) + Vector((0, 0, 1.67))
                box("EquipmentVent_%s_%s" % (index, j), p, (0.048, 0.004, 0.12),
                    "dark", g, 0.001, yaw)

    # Five real, attached practicals. These are the only emissive surfaces.
    g = "06_PRACTICALS"
    for index, degrees in enumerate((18, 83, 150, 213, 327)):
        angle = math.radians(degrees)
        radial = Vector((math.cos(angle), math.sin(angle), 0))
        center = Vector(at(3.91, angle, 0))
        yaw = angle - math.pi / 2
        box("PracticalFoot_%s" % index, center + Vector((0, 0, 0.54)),
            (0.20, 0.21, 0.08), "metal", g, 0.018, yaw)
        rod("PracticalUpright_%s" % index, center + Vector((0, 0, 0.58)),
            center + Vector((0, 0, 1.53)), 0.026, "steel", g, 12)
        box("PracticalReflector_%s" % index, center + Vector((0, 0, 1.60)),
            (0.15, 0.12, 0.52), "dark", g, 0.025, yaw)
        lens = box("PracticalGreenLens_%s" % index,
                   center - radial * 0.068 + Vector((0, 0, 1.60)),
                   (0.081, 0.027, 0.405), "green", g, 0.012, yaw)
        lens["emission_srgb"] = "#4CFFA9"
        lens["fixture_index"] = index + 1
        box("PracticalHood_%s" % index, center + Vector((0, 0, 1.875)),
            (0.19, 0.18, 0.045), "metal", g, 0.01, yaw)
    for j, (r, z, mat) in enumerate(((4.12, 0.59, "copper"), (4.18, 0.585, "dark"))):
        pts = [at(r, opening_start + (opening_end - opening_start) * i / 96, z) for i in range(97)]
        tube("PerimeterConduit_%s" % j, pts, 0.020, mat, g, 8)

    # Suspended radial load path: perimeter ring, twelve ribs and a service drum.
    g = "07_UNDERSIDE_STRUCTURE"
    ring("UndersidePerimeterBeam", 4.54, 4.38, -0.40, -0.15, "metal", g, steps=96, bevel=0.009)
    for i in range(12):
        a = i * 2 * math.pi / 12
        box("RadialLoadRib_%02d" % i, at(2.49, a, -0.245),
            (3.95, 0.16, 0.27), "dark", g, 0.016, a)
        box("RadialOuterGusset_%02d" % i, at(4.28, a, -0.24),
            (0.47, 0.28, 0.32), "metal", g, 0.018, a)
        box("StoneUndersideBearing_%02d" % i, at(4.40, a, -0.14),
            (0.46, 0.49, 0.33), "concrete", g, 0.025, a)
    cyl("CentralStructuralDrum", (0, 0, -0.35), 0.76, 0.60, "dark", g, vertices=48)
    cyl("CentralDrumLowerFlange", (0, 0, -0.665), 0.91, 0.09, "metal", g, vertices=48)
    cyl("CentralDrumServiceCap", (0, 0, -0.724), 0.56, 0.04, "steel", g, vertices=48)
    for a in (i * math.pi / 4 for i in range(8)):
        cyl("CentralDrumBolt", at(0.72, a, -0.723), 0.032, 0.028, "steel", g, vertices=6)

    # Copper is metal, never an emitter. Broad bends and coupled sections remain
    # readable in orbit views without spending geometry on invisible fittings.
    g = "08_SERVICE_MANIFOLD"
    box("SuspendedServiceCabinet", (1.18, -1.80, -0.51), (1.36, 0.70, 0.78), "metal", g, 0.035)
    box("ServiceCabinetFront", (1.18, -2.165, -0.51), (1.20, 0.040, 0.62), "dark", g, 0.016)
    for i in range(6):
        box("ServiceCabinetLouver_%s" % i, (0.79 + i * 0.156, -2.192, -0.51),
            (0.054, 0.020, 0.43), "steel", g, 0.003)
    for i, z in enumerate((-0.49, -0.65, -0.81)):
        path = [(-3.92, 0.18, z), (-3.45, 0.18, z), (-2.70, -0.20, z),
                (-2.45, -0.63, z), (-2.45, -2.26, z), (-2.39, -2.53, z),
                (-2.19, -2.74, z), (-1.91, -2.81, z), (1.86, -2.81, z),
                (2.11, -2.74, z), (2.29, -2.52, z), (2.34, -2.24, z),
                (2.34, -0.40, z), (2.34, -0.08, -0.32)]
        tube("CopperServiceRun_%s" % i, path, 0.046, "copper", g, 12)
        for x in (-1.62, -0.32, 1.02):
            cyl("CopperUnion_%s" % i, (x, -2.81, z), 0.070, 0.115, "copper", g, "X", 16)
            cyl("SteelUnionClamp_%s" % i, (x + 0.015, -2.81, z), 0.077, 0.035, "metal", g, "X", 12)
    for x in (-1.60, 0.98):
        box("ManifoldHanger", (x, -2.81, -0.44), (0.16, 0.20, 0.81), "dark", g, 0.014)
        box("ManifoldHangerFoot", (x, -2.81, -0.89), (0.29, 0.25, 0.085), "metal", g, 0.012)
    tube("TableSupplyConduit", [(0.0, 0.27, -0.69), (0.0, 0.27, -0.79),
                                (-0.10, -0.02, -0.85), (-0.55, -0.77, -0.85),
                                (-0.63, -1.90, -0.77), (-0.63, -2.81, -0.65)],
         0.033, "copper", g, 10)

    # Four discrete, geometry-backed connection anchors for later world linking.
    g = "09_PORTS"
    anchors = {"IN": (0.0, -5.68, 1.75), "OUT": (4.91, -0.72, 0.92),
               "ECON": (-4.95, 0.18, -0.65), "GOV": (0.0, 4.84, 1.08)}
    # IN is the walk-through vestibule itself; its side placard stays understated.
    box("IN_Plaque", (-1.235, -5.555, 1.71), (0.20, 0.035, 0.38), "dark", g, 0.009)
    label("IN_Label", "IN", (-1.235, -5.579, 1.71), 0.080, g)
    box("OUT_SocketMount", (4.56, -0.72, 0.78), (0.58, 0.70, 0.77), "concrete", g, 0.035)
    cyl("OUT_SocketFlange", (4.865, -0.72, 0.92), 0.22, 0.10, "metal", g, "X", 12)
    cyl("OUT_SocketBore", (4.922, -0.72, 0.92), 0.145, 0.016, "dark", g, "X", 20)
    box("OUT_Plaque", (4.57, -1.085, 0.84), (0.43, 0.025, 0.24), "dark", g, 0.006)
    label("OUT_Label", "OUT", (4.57, -1.103, 0.84), 0.095, g)
    box("ECON_CastBracket", (-4.38, 0.18, -0.38), (0.52, 0.78, 0.81), "concrete", g, 0.032)
    for j, z in enumerate((-0.49, -0.65, -0.81)):
        cyl("ECON_CopperCoupling_%s" % j, (-4.68, 0.18, z), 0.095, 0.48,
            "copper", g, "X", 16)
        cyl("ECON_HexCollar_%s" % j, (-4.87, 0.18, z), 0.122, 0.105,
            "metal", g, "X", 6)
        cyl("ECON_RecessedBore_%s" % j, (-4.93, 0.18, z), 0.059, 0.016,
            "dark", g, "X", 16)
    box("ECON_IDPlate", (-4.39, -0.222, -0.34), (0.44, 0.025, 0.17), "dark", g, 0.005)
    label("ECON_Label", "ECON", (-4.39, -0.241, -0.34), 0.068, g)
    box("GOV_ControlMount", (0, 4.52, 0.91), (0.82, 0.60, 0.85), "metal", g, 0.028)
    box("GOV_Interface", (0, 4.833, 1.08), (0.53, 0.045, 0.35), "dark", g, 0.012)
    cyl("GOV_KeySocket", (0.13, 4.865, 1.08), 0.058, 0.024, "steel", g, "Y", 8)
    label("GOV_Label", "GOV", (-0.12, 4.864, 1.08), 0.073, g,
          rotation=(math.pi / 2, 0, math.pi))
    for key, point in anchors.items():
        marker = api.group("DOME_ANCHOR_" + key)
        own(marker, g)
        marker.location = point
        marker["connector_role"] = key
        marker.empty_display_size = 0.15

    notes = [
        "4.76 m radius segmented stone base; primary slab underside is local Z=0.",
        "Geodesic canopy derives from a twice-subdivided icosahedron, with a five-way crown joint.",
        "Every triangular glass pane has inset edges and 12 mm physical thickness; no latitude-longitude sphere is used.",
        "The canopy is physically clipped around an open, signed steel and stone vestibule.",
        "Circular ash meeting table, six fabric chairs, three non-emissive screens and three rear credenzas.",
        "Five attached practical fixtures use the shared SPAWN #4CFFA9 emissive material.",
        "Underslung copper manifold is non-emissive and supported by hangers beneath twelve radial load ribs.",
        "IN, OUT, ECON and GOV anchors have corresponding physical entrance or connector hardware.",
        "Rear details and concealed construction are inferred from the supplied reference's material language."
    ]
    root["glass_facet_count"] = len(triangles)
    root["geodesic_strut_count"] = len(edges)
    root["geodesic_joint_count"] = len(joints)
    root["design_notes"] = "\n".join(notes)
    api.root = root
    return {"root": root, "anchors": anchors, "name": "DOME-01", "design_notes": notes}

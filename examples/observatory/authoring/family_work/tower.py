"""TOWER-01: suspended utility spine, maintained from a small occupied capsule.

The model is deliberately assembled from cast panels, open equipment bays and
replaceable mechanical parts.  All dimensions are in metres, Z up, front -Y.
Only the supplied shared material palette is used.
"""

import math
from mathutils import Vector


def build_tower(api):
    root = api.group('TOWER_01_ROOT')
    root['asset_id'] = 'spawn.tower-01.master.v1'
    root['asset_family'] = 'suspended service tower'
    root['front_axis'] = '-Y'
    groups = {}
    for name in ('CAST', 'SPINE', 'POWER', 'ROOM', 'DECK', 'RISERS',
                 'EXCHANGE', 'AERIALS', 'HARDWARE'):
        groups[name] = api.parent(api.group('TOWER_' + name), root)
    count = [0]

    def put(obj, group):
        count[0] += 1
        return api.parent(obj, groups[group])

    def box(name, loc, dims, mat='metal', bevel=.014, group='HARDWARE'):
        obj = put(api.box('TWR_' + name, loc, dims, mat, bevel), group)
        for mod in obj.modifiers:
            if mod.type == 'BEVEL':
                mod.segments = 3 if mat == 'concrete' else (2 if min(dims) > .24 else 1)
        return obj

    def cyl(name, loc, radius, depth, mat='steel', axis='Z', vertices=12,
            group='HARDWARE'):
        obj = put(api.cyl('TWR_' + name, loc, radius, depth, mat, axis,
                          vertices), group)
        for mod in obj.modifiers:
            if mod.type == 'BEVEL':
                mod.segments = 1
        return obj

    def mesh(name, verts, faces, mat='metal', bevel=0, group='HARDWARE'):
        obj = put(api.mesh('TWR_' + name, verts, faces, mat, bevel), group)
        for mod in obj.modifiers:
            if mod.type == 'BEVEL':
                mod.segments = 1
        return obj

    def text(name, body, loc, size=.09, mat='paper',
             rotation=(math.pi / 2, 0, 0), group='HARDWARE'):
        obj = put(api.text('TWR_' + name, body, loc, size, mat, rotation), group)
        obj.data.resolution_u = 4
        obj.data.bevel_resolution = 0
        return obj

    def beam(name, a, b, width=.065, depth=None, mat='metal',
             group='SPINE', bevel=.008):
        a, b = Vector(a), Vector(b)
        obj = box(name, (a + b) * .5,
                  (width, width if depth is None else depth, (b - a).length),
                  mat, bevel, group)
        obj.rotation_euler = (b - a).to_track_quat('Z', 'Y').to_euler()
        return obj

    def tube(name, points, radius=.042, mat='copper', sides=10,
             group='RISERS'):
        """Low polygon swept pipe; explicit elbow paths avoid spline swelling."""
        points = [Vector(p) for p in points]
        verts = []
        for i, p in enumerate(points):
            tangent = (points[min(i + 1, len(points) - 1)] -
                       points[max(i - 1, 0)]).normalized()
            guide = Vector((0, 1, 0))
            if abs(tangent.dot(guide)) > .92:
                guide = Vector((1, 0, 0))
            u = tangent.cross(guide).normalized()
            v = tangent.cross(u).normalized()
            for j in range(sides):
                angle = 2 * math.pi * j / sides
                verts.append(tuple(p + radius *
                                   (u * math.cos(angle) + v * math.sin(angle))))
        faces = []
        for i in range(len(points) - 1):
            for j in range(sides):
                k = (j + 1) % sides
                faces.append((i * sides + j, i * sides + k,
                              (i + 1) * sides + k, (i + 1) * sides + j))
        faces += [tuple(reversed(range(sides))),
                  tuple((len(points) - 1) * sides + j for j in range(sides))]
        obj = mesh(name, verts, faces, mat, 0, group)
        for poly in list(obj.data.polygons)[:-2]:
            poly.use_smooth = True
        return obj

    def ring(name, center, outer, inner, depth, mat='metal', axis='Z',
             sides=24, group='HARDWARE'):
        """A real open annulus, including inner wall and both flange faces."""
        verts = []
        for d in (-depth * .5, depth * .5):
            for radius in (outer, inner):
                for i in range(sides):
                    a = i * 2 * math.pi / sides
                    u, v = radius * math.cos(a), radius * math.sin(a)
                    q = (d, u, v) if axis == 'X' else ((u, d, v) if axis == 'Y' else (u, v, d))
                    verts.append(tuple(center[k] + q[k] for k in range(3)))
        faces = []
        for i in range(sides):
            j = (i + 1) % sides
            faces += [(i, j, sides + j, sides + i),
                      (2 * sides + i, 3 * sides + i, 3 * sides + j, 2 * sides + j),
                      (i, 2 * sides + i, 2 * sides + j, j),
                      (sides + i, sides + j, 3 * sides + j, 3 * sides + i)]
        return mesh(name, verts, faces, mat, .003, group)

    # Continuous internal structure.  Every projecting volume has a visible
    # load path back to this spine, including the inhabited room and deck.
    box('SpineRearWeb', (.20, .91, 4.12), (1.06, .36, 8.86), 'dark', .018, 'SPINE')
    for x in (-.30, .70):
        box('SpineFlange', (x, .62, 4.12), (.14, .76, 8.86), 'metal', .014, 'SPINE')
    for z in (-.15, 1.34, 2.77, 4.18, 5.58, 6.96, 8.38):
        box('SpineCrosshead', (.20, .60, z), (1.34, .88, .15), 'steel', .012, 'SPINE')
        for x in (-.31, .71):
            cyl('SpineCrossheadBolt', (x, .135, z), .035, .025,
                'dark', 'Y', 6, 'SPINE')
    for z in (2.68, 5.42):
        beam('OpenSpineDiagonal', (-.29, .16, z), (.71, .16, z + .44),
             .085, .085, 'dark', 'SPINE')

    # Lower cast power module: deep open front, individually jointed sides.
    box('LowerRaft', (-.10, -.02, .13), (3.14, 2.93, .30), 'concrete', .035, 'CAST')
    box('RaftSteelShoe', (-.10, -.02, -.075), (3.02, 2.80, .11), 'dark', .012, 'SPINE')
    box('PowerRoof', (-.10, -.02, 2.58), (3.10, 2.93, .24), 'concrete', .034, 'CAST')
    for i, y in enumerate((-.92, -.03, .86)):
        box('PowerWestPanel_%02d' % i, (-1.57, y, 1.37), (.24, .868, 2.18),
            'concrete', .023, 'CAST')
    for i, x in enumerate((-.88, .58)):
        box('PowerRearPanel_%02d' % i, (x, 1.33, 1.37), (1.438, .22, 2.18),
            'concrete', .023, 'CAST')
    box('PowerEastRear', (1.36, .73, 1.38), (.23, 1.22, 2.19), 'concrete', .023, 'CAST')
    box('PowerEastFrontPier', (1.36, -1.16, 1.38), (.23, .36, 2.19), 'concrete', .023, 'CAST')
    box('PowerFrontWestPier', (-1.50, -1.40, 1.37), (.32, .28, 2.18), 'concrete', .025, 'CAST')
    box('PowerFrontEastPier', (1.30, -1.40, 1.37), (.29, .28, 2.18), 'concrete', .025, 'CAST')
    box('PowerCenterMullion', (-.10, -1.35, 1.46), (.13, .22, 1.83), 'metal', .010, 'POWER')
    box('PowerBayHeader', (-.10, -1.33, 2.35), (2.50, .22, .11), 'dark', .012, 'POWER')
    box('PowerBayThreshold', (-.10, -1.33, .63), (2.50, .24, .10), 'metal', .010, 'POWER')
    for x in (-1.29, 1.12):
        box('PowerBayReveal', (x, -1.25, 1.48), (.075, .32, 1.78), 'steel', .008, 'POWER')

    # Cast tie holes sit on the faces of specific panels, with a dark recess
    # and a small steel centre.  Seam gaps are real gaps between panel pieces.
    for x in (-1.50, 1.30):
        for z in (.48, 1.36, 2.25):
            cyl('PowerFrontTie', (x, -1.548, z), .027, .010, 'dark', 'Y', 12)
    for y in (-1.17, -.68, -.28, .22, .60, 1.11):
        for z in (.53, 2.20):
            cyl('PowerWestTie', (-1.696, y, z), .026, .011, 'dark', 'X', 12)
    for x in (-1.40, -.38, .04, 1.07):
        for z in (.53, 2.20):
            cyl('PowerRearTie', (x, 1.447, z), .025, .010, 'dark', 'Y', 12)

    # Recessed, removable battery drawers.  Rails continue behind the drawer
    # faces, so the bay reads as an opening rather than a decal on concrete.
    for bay, x in enumerate((-.71, .51)):
        box('BatteryBayBack_%d' % bay, (x, -.69, 1.49), (1.07, .07, 1.66), 'dark', .008, 'POWER')
        for xx in (x - .49, x + .49):
            box('BatteryRackRail', (xx, -.95, 1.49), (.055, .52, 1.66), 'metal', .006, 'POWER')
        for row in range(5):
            z = .84 + row * .305
            box('BatteryDrawer_%d_%d' % (bay, row), (x, -1.08, z),
                (1.005, .39, .245), 'metal', .012, 'POWER')
            box('BatteryDrawerInset', (x, -1.283, z), (.83, .022, .154), 'dark', .005, 'POWER')
            box('BatteryPull', (x - .15, -1.32, z), (.31, .055, .036), 'steel', .006, 'POWER')
            box('BatteryStatus', (x + .35, -1.299, z), (.025, .012, .070),
                'green' if row in (0, 3) else 'steel', .003, 'POWER')
            for dx in (-.445, .445):
                cyl('BatteryFastener', (x + dx, -1.292, z), .016, .013, 'steel', 'Y', 6, 'POWER')
    box('IdentityPlate', (-.12, -1.516, .42), (2.20, .085, .39), 'dark', .018, 'HARDWARE')
    text('Identity', 'TOWER-01', (-1.105, -1.562, .431), .225, 'green')
    text('IdentitySubline', 'SERVICE / 04', (.48, -1.562, .312), .056, 'paper')
    for x in (-1.12, .88):
        cyl('IdentityRivet', (x, -1.566, .56), .014, .010, 'steel', 'Y', 8)

    # Dense suspended base: separated trays, longitudinal ribs, crossmembers,
    # transformer packages and drain connections.  The underside stays open.
    for x in (-1.26, -.52, .32, 1.08):
        box('UndersideRib', (x, -.01, -.42), (.115, 2.49, .64), 'dark', .014, 'SPINE')
        box('UndersideFlange', (x, -.01, -.755), (.235, 2.51, .08), 'metal', .012, 'SPINE')
    for y in (-1.16, -.30, .53, 1.15):
        box('UndersideCrossmember', (-.10, y, -.41), (2.84, .105, .19), 'steel', .010, 'SPINE')
    for i, x in enumerate((-.88, .62)):
        box('SuspendedTransformer_%d' % i, (x, .22, -.69), (.53, 1.25, .77), 'dark', .023, 'POWER')
        box('TransformerLowerShoe', (x, .22, -1.10), (.62, 1.33, .11), 'metal', .015, 'POWER')
        for j in range(5):
            box('TransformerCoolingFin', (x, -.24 + j * .22, -.72),
                (.65, .055, .54), 'metal', .006, 'POWER')
        for yy in (-.34, .78):
            beam('TransformerHanger', (x, yy, -.07), (x, yy, -1.07),
                 .058, .058, 'steel', 'SPINE')
        box('TransformerServiceFace', (x, -.433, -.73), (.40, .045, .37), 'metal', .014, 'POWER')
        box('TransformerIndicator', (x + .13, -.462, -.70), (.024, .012, .12), 'green', .003, 'POWER')
    box('LowCentralKeel', (.16, .65, -1.11), (.56, .88, .32), 'dark', .024, 'SPINE')
    box('KeelFoot', (.16, .65, -1.30), (.68, .96, .10), 'metal', .015, 'SPINE')
    for x in (-.25, .24, .73):
        cyl('UnderfloorJunction', (x, -1.01, -.40), .105, .33, 'metal', 'Z', 12, 'POWER')
        ring('UnderfloorConnector', (x, -1.01, -.59), .119, .067, .08, 'copper', 'Z', 16, 'POWER')
    tube('UnderfloorReturn', [(-1.30, -.83, -.48), (-1.30, -1.12, -.48),
                              (-1.22, -1.30, -.55), (-.99, -1.35, -.60),
                              (.30, -1.35, -.60), (.50, -1.27, -.56),
                              (.59, -1.02, -.47)], .037, 'copper', 10, 'POWER')

    # Occupied maintenance capsule.  It hangs forward of the core and is open
    # on the front-right; the left window preserves a partial glazed envelope.
    box('RoomFloor', (-.59, -.48, 3.015), (2.64, 2.81, .24), 'concrete', .033, 'CAST')
    box('RoomCeiling', (-.59, -.48, 5.34), (2.64, 2.81, .24), 'concrete', .033, 'CAST')
    box('RoomWestWall', (-1.79, -.43, 4.18), (.24, 2.60, 2.09), 'concrete', .025, 'CAST')
    box('RoomRearWall', (-.59, .80, 4.18), (2.39, .22, 2.09), 'concrete', .023, 'CAST')
    box('RoomEastRearPier', (.61, .34, 4.18), (.24, 1.13, 2.09), 'concrete', .023, 'CAST')
    box('RoomFrontWestJamb', (-1.75, -1.79, 4.18), (.32, .25, 2.09), 'concrete', .023, 'CAST')
    box('RoomFrontEastJamb', (.61, -1.79, 4.18), (.24, .25, 2.09), 'concrete', .023, 'CAST')
    box('RoomFrontLintel', (-.57, -1.79, 5.10), (2.27, .24, .23), 'concrete', .020, 'CAST')
    box('RoomThreshold', (-.53, -1.824, 3.17), (2.14, .14, .080), 'steel', .010, 'ROOM')
    for x in (-1.625, .465):
        box('RoomReveal', (x, -1.78, 4.14), (.064, .13, 1.91), 'dark', .006, 'ROOM')
    for z in (3.23, 5.055):
        box('WindowTrack', (-1.10, -1.823, z), (1.00, .105, .050), 'metal', .006, 'ROOM')
    for x in (-1.59, -.64):
        box('WindowStile', (x, -1.826, 4.145), (.044, .070, 1.82), 'steel', .005, 'ROOM')
    box('FixedMaintenanceGlazing', (-1.115, -1.813, 4.145), (.902, .025, 1.775), 'glass', .003, 'ROOM')
    box('WindowHorizontalRail', (-1.115, -1.84, 3.77), (.95, .041, .034), 'metal', .004, 'ROOM')
    box('WindowLatch', (-.671, -1.878, 4.02), (.032, .036, .16), 'dark', .004, 'ROOM')
    for x in (-1.74, .60):
        for z in (3.35, 4.95):
            cyl('RoomFrontCastTie', (x, -1.921, z), .025, .010, 'dark', 'Y', 12)
    for y in (-1.47, -.57, .48):
        for z in (3.35, 4.95):
            cyl('RoomWestCastTie', (-1.916, y, z), .025, .010, 'dark', 'X', 12)
    box('RoomInsideSkirting', (-.59, .674, 3.24), (2.12, .055, .18), 'dark', .006, 'ROOM')
    for i in range(10):
        box('RoomFloorBoard', (-1.58 + i * .216, -.48, 3.145),
            (.204, 2.47, .035), 'wood', .004, 'ROOM')
    # Two actual support consoles carry the forward capsule into the spine.
    for x in (-1.30, .35):
        beam('RoomCantileverBrace', (x, -.15, 2.70), (x, -1.52, 2.90),
             .11, .16, 'dark', 'SPINE')
        box('RoomBearingPad', (x, -.15, 2.825), (.32, .46, .14), 'metal', .012, 'SPINE')

    # Human-scale evidence of use: desk, screen, log binder, stool, shelves,
    # tool board and an open side hatch, all visible through the cutaway.
    box('MaintenanceDeskTop', (-.53, .18, 3.89), (1.75, .70, .065), 'wood', .016, 'ROOM')
    for x in (-1.27, .19):
        for y in (-.05, .41):
            box('DeskLeg', (x, y, 3.515), (.055, .055, .69), 'metal', .006, 'ROOM')
    box('DeskCrossRail', (-.54, .42, 3.38), (1.49, .05, .06), 'metal', .006, 'ROOM')
    box('TerminalFoot', (-.42, .27, 3.949), (.31, .20, .035), 'metal', .008, 'ROOM')
    box('TerminalNeck', (-.42, .33, 4.068), (.065, .07, .22), 'dark', .007, 'ROOM')
    box('TerminalCase', (-.42, .335, 4.285), (.70, .075, .40), 'dark', .015, 'ROOM')
    box('TerminalScreen', (-.42, .292, 4.285), (.63, .014, .33), 'glass', .004, 'ROOM')
    for i, w in enumerate((.36, .45, .25, .41)):
        box('TerminalDataLine', (-.67 + w / 2, .281, 4.38 - i * .057),
            (w, .006, .009), 'green', .001, 'ROOM')
    box('TerminalKeyboard', (-.44, -.022, 3.937), (.48, .20, .025), 'dark', .007, 'ROOM')
    box('MaintenanceLogbook', (-1.11, -.023, 3.956), (.28, .30, .043), 'paper', .008, 'ROOM')
    box('LogbookSpine', (-1.24, -.023, 3.959), (.028, .305, .05), 'fabric', .005, 'ROOM')
    cyl('DeskCup', (.13, .12, 3.997), .042, .12, 'steel', 'Z', 12, 'ROOM')
    cyl('StoolSeat', (-.40, -.62, 3.60), .245, .12, 'fabric', 'Z', 20, 'ROOM')
    cyl('StoolColumn', (-.40, -.62, 3.36), .048, .40, 'steel', 'Z', 12, 'ROOM')
    for angle in (0, 2 * math.pi / 3, 4 * math.pi / 3):
        beam('StoolFoot', (-.40, -.62, 3.20),
             (-.40 + .25 * math.cos(angle), -.62 + .25 * math.sin(angle), 3.18),
             .035, .035, 'dark', 'ROOM', .005)
    box('ToolBoard', (-1.636, -.05, 4.47), (.045, .92, .70), 'dark', .012, 'ROOM')
    for i in range(5):
        y = -.38 + i * .16
        box('HangingToolShaft', (-1.598, y, 4.44), (.028, .033, .30 + .025 * (i % 2)), 'steel', .004, 'ROOM')
        box('HangingToolHead', (-1.593, y, 4.61), (.035, .105, .052), 'metal', .004, 'ROOM')
    for z in (4.59, 4.91):
        box('BackWallShelf', (-.48, .56, z), (1.65, .26, .045), 'wood', .007, 'ROOM')
    for i in range(5):
        box('ServiceManual', (-1.12 + i * .125, .54, 4.75),
            (.065 + .012 * (i % 2), .18, .255), 'paper' if i == 2 else 'fabric', .005, 'ROOM')
    box('PartsBin', (.08, .54, 4.73), (.39, .20, .20), 'metal', .009, 'ROOM')
    box('PartsBinLabel', (.08, .432, 4.74), (.22, .012, .067), 'paper', .003, 'ROOM')
    box('MaintenanceLuminaire', (-.55, -.61, 5.181), (1.61, .12, .075), 'dark', .010, 'ROOM')
    box('MaintenanceLuminaireLens', (-.55, -.61, 5.138), (1.44, .055, .018), 'green', .004, 'ROOM')
    text('RoomUseLabel', 'MAINT. / 03', (-.29, -1.922, 5.115), .078, 'paper')

    # East deck: slatted floor, perimeter channel, rail and a direct route into
    # the room's east opening.  Braces continue into the lower module structure.
    box('DeckInnerBearer', (.78, -.60, 2.98), (.14, 2.31, .17), 'dark', .010, 'DECK')
    box('DeckOuterBearer', (2.12, -.60, 2.98), (.16, 2.31, .17), 'dark', .010, 'DECK')
    for y in (-1.72, .52):
        box('DeckEndBearer', (1.45, y, 2.98), (1.47, .12, .17), 'metal', .010, 'DECK')
    for i in range(11):
        box('DeckGratingSlat', (1.45, -1.63 + i * .209, 3.075),
            (1.36, .115, .055), 'steel', .005, 'DECK')
    box('DeckOuterToePlate', (2.19, -.60, 3.20), (.045, 2.37, .24), 'metal', .006, 'DECK')
    for y in (-1.74, -.60, .54):
        beam('DeckRailPost', (2.19, y, 3.10), (2.19, y, 4.14), .046, .046, 'steel', 'DECK')
    for z in (3.64, 4.14):
        beam('DeckOuterRail', (2.19, -1.74, z), (2.19, .54, z), .046, .046, 'steel', 'DECK')
        beam('DeckFrontRail', (.78, -1.74, z), (2.19, -1.74, z), .046, .046, 'steel', 'DECK')
    beam('DeckFrontPost', (.78, -1.74, 3.10), (.78, -1.74, 4.14), .046, .046, 'steel', 'DECK')
    for y in (-1.43, .22):
        beam('DeckDiagonal', (1.24, y, 1.95), (2.12, y, 2.91), .090, .090, 'dark', 'DECK')
        box('DeckWallGusset', (1.476, y, 2.05), (.035, .28, .38), 'steel', .007, 'DECK')
    box('DeckThresholdLampCase', (.76, -.78, 3.25), (.075, .34, .11), 'dark', .008, 'DECK')
    box('DeckThresholdLamp', (.803, -.78, 3.25), (.012, .26, .042), 'green', .002, 'DECK')

    # Offset upper equipment block, recessed into a cast surround.  Its lower
    # notch and the gap above the room expose the continuous vertical core.
    box('UpperPlantFloor', (.56, .34, 5.72), (2.12, 2.42, .22), 'concrete', .031, 'CAST')
    box('UpperPlantRoof', (.56, .34, 8.04), (2.12, 2.42, .25), 'concrete', .031, 'CAST')
    box('UpperPlantWestWall', (-.40, .34, 6.87), (.21, 2.20, 2.07), 'concrete', .024, 'CAST')
    box('UpperPlantEastWall', (1.52, .34, 6.87), (.21, 2.20, 2.07), 'concrete', .024, 'CAST')
    for i, z in enumerate((6.34, 7.41)):
        box('UpperPlantRearPanel_%d' % i, (.56, 1.45, z), (1.72, .20, 1.045), 'concrete', .022, 'CAST')
    box('UpperPlantFrontHeader', (.56, -.78, 7.82), (1.72, .22, .22), 'concrete', .022, 'CAST')
    for x in (-.27, 1.39):
        box('UpperPlantReveal', (x, -.76, 6.85), (.085, .26, 1.82), 'dark', .007, 'POWER')
    box('UpperEquipmentBack', (.56, -.13, 6.81), (1.57, .13, 1.80), 'dark', .008, 'POWER')
    box('UpperDrawerRack', (.58, -.46, 6.46), (1.47, .55, 1.12), 'dark', .010, 'POWER')
    for row in range(4):
        z = 6.01 + .284 * row
        box('UpperServerDrawer_%d' % row, (.58, -.69, z), (1.34, .17, .233), 'metal', .010, 'POWER')
        for x in (.00, 1.16):
            box('UpperDrawerLatch', (x, -.79, z), (.065, .035, .118), 'steel', .005, 'POWER')
        for slit in range(5):
            box('UpperServerVent', (.25 + slit * .12, -.782, z), (.063, .016, .025), 'dark', .002, 'POWER')
        box('UpperServerLED', (.92, -.787, z), (.027, .012, .07), 'green', .002, 'POWER')
    box('UpperUtilityCan', (.12, -.43, 7.32), (.49, .46, .44), 'metal', .014, 'POWER')
    box('UpperUtilityCanFace', (.12, -.674, 7.32), (.40, .026, .33), 'dark', .004, 'POWER')
    for i in range(4):
        box('UpperUtilityFins', (.00 + i * .078, -.699, 7.32), (.025, .04, .25), 'steel', .003, 'POWER')
    box('GovernanceSocketBack', (.94, -.53, 7.35), (.63, .36, .49), 'dark', .016, 'EXCHANGE')
    box('GovernanceSocketFace', (.94, -.724, 7.35), (.54, .045, .40), 'metal', .008, 'EXCHANGE')
    box('GovernanceInset', (.94, -.751, 7.36), (.39, .02, .20), 'dark', .004, 'EXCHANGE')
    for i in range(4):
        box('GovernanceContact', (.81 + i * .085, -.766, 7.36), (.035, .014, .12), 'steel', .002, 'EXCHANGE')
    box('GovernanceStatus', (1.15, -.754, 7.36), (.018, .012, .19), 'green', .002, 'EXCHANGE')
    text('GovernanceLabel', 'GOV', (.77, -.755, 7.205), .075, 'paper', group='EXCHANGE')
    for y in (-.55, .24, 1.24):
        for z in (5.96, 7.74):
            cyl('UpperEastTie', (1.632, y, z), .025, .010, 'dark', 'X', 12)
    for x in (-.29, 1.40):
        for z in (5.96, 7.72):
            cyl('UpperFrontTie', (x, -.897, z), .024, .010, 'dark', 'Y', 12)

    # Three natural copper utility risers.  Each has a real quarter-turn elbow
    # at top and bottom, and properly spaced collars on common support bars.
    for j in range(3):
        x, y = 1.62 + j * .155, .94
        low, high, elbow = -.70 + j * .12, 7.62 - j * .20, .20
        pts = [(.20 + j * .14, y, low), (x - elbow, y, low)]
        for i in range(1, 7):
            a = -math.pi / 2 + i * math.pi / 12
            pts.append((x - elbow + elbow * math.cos(a), y,
                        low + elbow + elbow * math.sin(a)))
        pts.append((x, y, high - elbow))
        for i in range(1, 7):
            a = i * math.pi / 12
            pts.append((x - elbow + elbow * math.cos(a), y,
                        high - elbow + elbow * math.sin(a)))
        pts.append((1.30, y, high))
        tube('CopperRiser_%02d' % j, pts, .039 + j * .003, 'copper', 12)
        for z in (1.10, 2.80, 5.46, 6.92):
            ring('CopperRiserClamp', (x, y, z), .068, .043 + j * .003,
                 .082, 'steel', 'Z', 12, 'RISERS')
        ring('CopperUnion', (x, y, 4.71), .071, .041, .13, 'metal', 'Z', 12, 'RISERS')
    for z in (1.10, 2.80, 5.46, 6.92):
        box('RiserClampRail', (1.77, 1.023, z), (.70, .075, .12), 'dark', .007, 'RISERS')
        for x in (1.47, 2.06):
            cyl('RiserRailBolt', (x, .976, z), .021, .022, 'steel', 'Y', 6, 'RISERS')
    box('RiserFlowTag', (1.94, .883, 4.20), (.13, .025, .27), 'dark', .005, 'RISERS')
    box('RiserFlowMark', (1.94, .865, 4.20), (.025, .008, .16), 'paper', .002, 'RISERS')

    # Opposite exchange interfaces: IN is a large circular wet/power coupling;
    # OUT is a shielded rectangular data cartridge with a recessed contact bed.
    cyl('InputNeck', (-1.805, -.10, 1.67), .363, .30, 'dark', 'X', 24, 'EXCHANGE')
    ring('InputShoulder', (-1.975, -.10, 1.67), .429, .289, .16,
         'metal', 'X', 32, 'EXCHANGE')
    ring('InputOuterFlange', (-2.145, -.10, 1.67), .485, .310, .13,
         'steel', 'X', 32, 'EXCHANGE')
    ring('InputInnerSeal', (-2.184, -.10, 1.67), .327, .302, .042,
         'dark', 'X', 32, 'EXCHANGE')
    ring('InputStatusRing', (-2.192, -.10, 1.67), .351, .337, .014,
         'green', 'X', 32, 'EXCHANGE')
    cyl('InputSocketBottom', (-2.06, -.10, 1.67), .302, .025, 'dark', 'X', 24, 'EXCHANGE')
    for i in range(8):
        a = i * math.pi / 4
        cyl('InputFlangeBolt', (-2.223, -.10 + .407 * math.cos(a), 1.67 + .407 * math.sin(a)),
            .030, .026, 'dark', 'X', 6, 'EXCHANGE')
    for i in range(3):
        a = math.pi / 2 + i * 2 * math.pi / 3
        cyl('InputContact', (-2.128, -.10 + .14 * math.cos(a), 1.67 + .14 * math.sin(a)),
            .045, .105, 'copper', 'X', 12, 'EXCHANGE')
    box('InputKey', (-2.171, -.10, 1.974), (.11, .067, .053), 'metal', .005, 'EXCHANGE')
    box('InputPortTag', (-1.80, -.581, 2.06), (.58, .045, .19), 'dark', .007, 'EXCHANGE')
    text('InputLabel', 'IN / 01', (-2.044, -.609, 2.062), .082, 'paper', group='EXCHANGE')

    box('OutputCastCollar', (1.61, -.10, 6.21), (.22, 1.15, 1.12), 'concrete', .026, 'EXCHANGE')
    box('OutputSocketHousing', (1.88, -.10, 6.21), (.44, .95, .87), 'metal', .035, 'EXCHANGE')
    box('OutputSocketFaceBed', (2.106, -.10, 6.21), (.025, .78, .68), 'dark', .008, 'EXCHANGE')
    for y in (-.54, .34):
        box('OutputVerticalRim', (2.18, y, 6.21), (.13, .07, .82), 'steel', .010, 'EXCHANGE')
    for z in (5.835, 6.585):
        box('OutputHorizontalRim', (2.18, -.10, z), (.13, .82, .07), 'steel', .010, 'EXCHANGE')
    for i in range(6):
        box('OutputRecessedContact', (2.133, -.384 + i * .114, 6.21), (.026, .050, .38),
            'copper', .005, 'EXCHANGE')
    for y in (-.53, .33):
        for z in (5.85, 6.57):
            cyl('OutputRimFastener', (2.249, y, z), .024, .014, 'dark', 'X', 6, 'EXCHANGE')
    box('OutputStatusStrip', (2.171, -.10, 5.884), (.018, .61, .019), 'green', .003, 'EXCHANGE')
    box('OutputPullHandle', (2.151, -.10, 6.682), (.10, .43, .062), 'dark', .009, 'EXCHANGE')
    box('OutputNameplate', (1.879, -.591, 6.23), (.34, .035, .23), 'dark', .008, 'EXCHANGE')
    text('OutputLabel', 'OUT', (1.728, -.615, 6.23), .105, 'paper', group='EXCHANGE')

    # Rear economic exchange: paired, capped bus couplers on a service plate.
    box('EconomicRearPlate', (-.88, 1.49, 1.94), (.79, .10, .66), 'dark', .016, 'EXCHANGE')
    for x in (-1.08, -.68):
        cyl('EconomicBusBody', (x, 1.62, 1.98), .135, .20, 'metal', 'Y', 16, 'EXCHANGE')
        ring('EconomicBusFlange', (x, 1.738, 1.98), .163, .095, .050, 'steel', 'Y', 20, 'EXCHANGE')
        cyl('EconomicBusCap', (x, 1.764, 1.98), .088, .018, 'copper', 'Y', 16, 'EXCHANGE')
    box('EconomicStatus', (-.88, 1.548, 1.73), (.23, .013, .020), 'green', .003, 'EXCHANGE')
    text('EconomicLabel', 'ECON', (-1.05, 1.55, 2.20), .077, 'paper',
         (math.pi / 2, 0, math.pi), 'EXCHANGE')

    # Rear ladder with stand-offs, rungs and protective half hoops.  It explains
    # access to the upper roof independently of the small inhabited room.
    for x in (-.88, -.28):
        box('LadderRail', (x, 1.66, 5.33), (.046, .055, 5.71), 'steel', .005, 'HARDWARE')
        for z in (2.72, 4.62, 6.52, 8.04):
            beam('LadderStandOff', (x, 1.43, z), (x, 1.65, z),
                 .044, .044, 'dark', 'HARDWARE', .005)
    for i in range(18):
        beam('LadderRung', (-.88, 1.69, 2.63 + i * .31),
             (-.28, 1.69, 2.63 + i * .31), .034, .034, 'steel', 'HARDWARE', .004)
    for z in (3.53, 5.12, 6.71, 8.18):
        pts = [(-.58 + .39 * math.cos(i * math.pi / 12),
                1.66 + .34 * math.sin(i * math.pi / 12), z) for i in range(13)]
        tube('LadderCageHoop', pts, .018, 'metal', 8, 'HARDWARE')
    for x, y in ((-.91, 1.85), (-.58, 2.00), (-.25, 1.85)):
        box('LadderCageVertical', (x, y, 5.86), (.029, .029, 4.64), 'metal', .004, 'HARDWARE')

    # Raised termination head, practical aerial hardware and a slender beacon.
    box('TerminationHead', (.12, .48, 8.39), (1.21, 1.43, .48), 'concrete', .027, 'CAST')
    box('TerminationCap', (.12, .48, 8.658), (1.31, 1.53, .09), 'metal', .014, 'AERIALS')
    box('HeadFrontHatch', (.12, -.254, 8.39), (.86, .04, .31), 'dark', .010, 'AERIALS')
    for i in range(6):
        box('HeadVentLouver', (-.22 + i * .136, -.28, 8.40), (.063, .025, .21), 'metal', .004, 'AERIALS')
    for x in (-.40, .63):
        cyl('HeadCastTie', (x, -.244, 8.39), .022, .012, 'dark', 'Y', 12)
    # Beacon is slim and legible in silhouette, with three canonical-green bands.
    cyl('BeaconFoot', (.42, .17, 8.75), .135, .11, 'dark', 'Z', 16, 'AERIALS')
    cyl('BeaconBody', (.42, .17, 9.00), .057, .43, 'metal', 'Z', 16, 'AERIALS')
    for z in (8.88, 9.00, 9.12):
        cyl('BeaconLens', (.42, .17, z), .074, .047, 'green', 'Z', 20, 'AERIALS')
    cyl('BeaconCap', (.42, .17, 9.246), .077, .045, 'dark', 'Z', 16, 'AERIALS')
    for j, (x, y, height) in enumerate(((-.28, .83, .52), (.66, .95, .44), (-.25, -.02, .39))):
        cyl('AerialFoot_%d' % j, (x, y, 8.738), .077, .072, 'steel', 'Z', 12, 'AERIALS')
        cyl('AerialInsulator', (x, y, 8.81), .036, .10, 'dark', 'Z', 12, 'AERIALS')
        cyl('AerialWhip', (x, y, 8.81 + height * .5), .010, height, 'steel', 'Z', 8, 'AERIALS')
        if j != 2:
            for dz in (.16, .29):
                beam('AerialElement', (x - .12, y, 8.81 + dz), (x + .12, y, 8.81 + dz),
                     .009, .009, 'steel', 'AERIALS', .001)
    box('RoofCableJunction', (1.14, .82, 8.23), (.39, .41, .23), 'dark', .016, 'AERIALS')
    tube('AerialFeed', [(1.15, .82, 8.33), (.97, .82, 8.36), (.82, .78, 8.52),
                       (.64, .78, 8.71), (.25, .78, 8.72), (-.24, .83, 8.75)],
         .017, 'dark', 8, 'AERIALS')
    # Limited exterior circuit marks; no warm-colour emission is introduced.
    box('CoreTelemetryChannel', (.80, .105, 5.51), (.065, .055, .33), 'dark', .006, 'SPINE')
    for z in (5.43, 5.52, 5.61):
        box('CoreTelemetryWindow', (.80, .071, z), (.024, .012, .035), 'green', .002, 'SPINE')

    anchors = {
        'IN': (-2.246, -.10, 1.67),
        'OUT': (2.258, -.10, 6.21),
        'ECON': (-.88, 1.784, 1.98),
        'GOV': (.94, -.781, 7.36),
    }
    root['geometry_objects'] = count[0]
    root['design_notes'] = 'Staggered cast service volumes; occupied maintenance capsule; continuous steel spine; discrete copper utility bank.'
    return {
        'root': root,
        'anchors': anchors,
        'name': 'TOWER-01',
        'design_notes': [
            'Three interlocking cast volumes step around a continuous braced steel service spine; a small termination head completes the silhouette.',
            'Forward maintenance capsule has partial glazing, a readable desk terminal, task light, manuals, tool board and stool; front-right remains cut away.',
            'A slatted east deck has real railings, toe plate, wall gussets and diagonal supports; rear ladder and cage provide roof access.',
            'West IN is a flanged circular power coupling; east OUT is a recessed rectangular contact cartridge. ECON has paired rear bus couplers and GOV a keyed upper terminal.',
            'Three non-emissive copper risers have swept quarter-turn elbows, union sleeves and collars secured to shared support rails.',
            'Lower battery drawers, upper server cassettes, transformers and exposed underside framing make the suspended service function visible.',
            'All luminous status indicators, room practicals, connector seals and beacon bands use the supplied canonical #4CFFA9 green material.',
        ],
    }

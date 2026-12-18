"""PYRAMID-01: reusable terraced process house.  Metres; Z up; front -Y.

The front stair has 21 real 180 mm risers and 270 mm treads.  Its rear-set
summit is intentional: the stair stays walkable within the nine metre plinth.
Only the family's shared green material emits light.  The front working bays
are deliberate architectural cutaways, with narrow retained glazing lights.
"""

import math


def build_pyramid(api):
    root = api.group('PYRAMID_01_MASTER')
    root['asset_id'] = 'spawn.pyramid-01.master.v1'
    root['asset_family'] = 'terraced process architecture'
    root['units'] = 'metres'
    root['front_axis'] = '-Y'
    root['stair_rise_m'] = 0.18
    root['stair_tread_m'] = 0.27
    root['visible_emission_srgb'] = '#4CFFA9'

    def group(name):
        return api.parent(api.group('PYR_' + name), root)

    structure = group('01_FOUNDATION_AND_UNDERSLING')
    terraces = group('02_TERRACED_STONE')
    stair = group('03_STAIR_AND_PARAPETS')
    upper = group('04_UPPER_CHAMBER')
    rooms = group('05_LOWER_PROCESS_CHAMBERS')
    furniture = group('06_FURNITURE_AND_EQUIPMENT')
    services = group('07_SERVICE_ANNEX_AND_PIPEWORK')
    lettering = group('08_IDENTIFICATION')
    anchors_group = group('09_CONNECTION_ANCHORS')

    def box(name, loc, dims, mat='concrete', bevel=.018, g=terraces):
        return api.parent(api.box('PYR_' + name, loc, dims, mat, bevel), g)

    def cyl(name, loc, radius, depth, mat='metal', axis='Z', vertices=20, g=services):
        return api.parent(api.cyl('PYR_' + name, loc, radius, depth, mat, axis, vertices), g)

    def pipe(name, points, radius, mat='metal', g=services):
        return api.parent(api.pipe('PYR_' + name, points, radius, mat), g)

    def mesh(name, verts, faces, mat='concrete', bevel=.018, g=terraces):
        return api.parent(api.mesh('PYR_' + name, verts, faces, mat, bevel), g)

    def text(name, body, loc, size, mat='paper', rotation=(math.pi / 2, 0, 0)):
        return api.parent(api.text('PYR_' + name, body, loc, size, mat, rotation), lettering)

    def solid_bounds(name, bounds, mat='concrete', bevel=.015, g=terraces):
        x0, x1, y0, y1, z0, z1 = bounds
        return box(name, ((x0+x1)/2, (y0+y1)/2, (z0+z1)/2),
                   (x1-x0, y1-y0, z1-z0), mat, bevel, g)

    def subtract_bounds(bounds, void):
        """Exact rectangular architectural openings without live booleans."""
        a, b, c, d, e, f = bounds
        u, v, w, x, y, z = void
        u, v = max(a, u), min(b, v)
        w, x = max(c, w), min(d, x)
        y, z = max(e, y), min(f, z)
        if u >= v or w >= x or y >= z:
            return [bounds]
        candidates = [
            (a, u, c, d, e, f), (v, b, c, d, e, f),
            (u, v, c, w, e, f), (u, v, x, d, e, f),
            (u, v, w, x, e, y), (u, v, w, x, z, f),
        ]
        return [p for p in candidates
                if min(p[1]-p[0], p[3]-p[2], p[5]-p[4]) > .004]

    chamber_voids = [(-3.76, -1.06, -4.08, -1.04, .54, 2.435),
                     (1.06, 3.76, -4.08, -1.04, .54, 2.435)]

    def carved(name, bounds, cuts, mat='concrete', bevel=.013, g=terraces):
        pieces = [bounds]
        for cut in cuts:
            pieces = [part for p in pieces for part in subtract_bounds(p, cut)]
        return [solid_bounds(name + '_%02d' % i, p, mat, bevel, g)
                for i, p in enumerate(pieces)]

    def plan_prism(name, outline, z0, z1, mat='concrete', bevel=.025, g=structure):
        n = len(outline)
        verts = [(x, y, z) for z in (z0, z1) for x, y in outline]
        faces = [tuple(reversed(range(n))), tuple(range(n, 2*n))]
        faces += [(i, (i+1) % n, (i+1) % n+n, i+n) for i in range(n)]
        return mesh(name, verts, faces, mat, bevel, g)

    # A substantial clipped-corner plinth, with a separate steel bearing plate.
    outline = [(-4.36, -4.65), (4.36, -4.65), (4.65, -4.36),
               (4.65, 4.16), (4.36, 4.45), (-4.36, 4.45),
               (-4.65, 4.16), (-4.65, -4.36)]
    plan_prism('CastFoundation', outline, 0, .56, bevel=.045)
    plan_prism('UndersideBearingPlate', [(x*.975, y*.975) for x, y in outline],
               -.11, .015, 'dark', .018)
    for side in (-1, 1):
        for i, ya in enumerate((-3.36, -1.16, 1.04, 3.24)):
            box('PlinthSideJoint_%s_%s' % (side, i), (side*4.652, ya, .28),
                (.012, .018, .39), 'dark', 0, structure)
    for x in (-3.85, -1.28, 1.28, 3.85):
        cyl('PlinthRecessedTie', (x, -4.656, .24), .026, .009,
            'dark', 'Y', 12, structure)

    # Underside structure uses web and flange pieces rather than floating blocks.
    for x in (-2.65, 2.65):
        box('LongitudinalWeb', (x, .05, -.36), (.17, 7.86, .52), 'metal', .016, structure)
        box('LongitudinalLowerFlange', (x, .05, -.64), (.49, 7.94, .105), 'dark', .018, structure)
        for y in (-2.72, .05, 2.80):
            box('BeamWebStiffener', (x, y, -.36), (.43, .075, .46), 'steel', .007, structure)
    for y in (-2.72, .05, 2.80):
        box('CrossBeamWeb', (0, y, -.30), (8.26, .16, .37), 'metal', .012, structure)
        box('CrossBeamLowerFlange', (0, y, -.50), (8.30, .38, .08), 'dark', .009, structure)
    box('UndersideBusHousing', (0, 1.1, -.57), (1.12, 3.62, .90), 'dark', .045, structure)
    for j in range(3):
        y = -.03 + j*1.10
        box('BusRemovablePanel_%d' % j, (0, y, -1.03), (.94, 1.015, .055), 'metal', .016, structure)
        box('BusPanelHandle_%d' % j, (0, y, -1.073), (.30, .07, .055), 'steel', .012, structure)
        for x in (-.37, .37):
            cyl('BusCaptiveFastener', (x, y-.37, -1.065), .024, .018,
                'steel', 'Z', 12, structure)
    for side in (-1, 1):
        x = side*3.52
        box('SuspendedPlantCase', (x, 1.64, -.49), (1.24, 1.78, .72), 'metal', .035, structure)
        box('SuspendedPlantCover', (x, .734, -.49), (1.04, .05, .55), 'dark', .016, structure)
        for j in range(5):
            box('PlantCoverLouvre', (x, .699, -.68+j*.085), (.84, .026, .026), 'steel', .005, structure)
        box('PlantStatusIndicator', (x+.42, .69, -.33), (.035, .016, .055), 'green', .003, structure)

    # Seven courses, each with a shadowed coping and individually jointed skins.
    # Lower process-room volumes are subtracted from the actual stone courses.
    tier_data = []
    for level in range(7):
        half = 4.46-.49*level
        front = -4.50+.81*level
        back = 4.40-.26*level
        z0, z1 = .56+.54*level, .56+.54*(level+1)
        tier_data.append((half, front, back, z0, z1))
        stair_cut = (-.875, .875, front-.16, front+.815, z0-.1, z1+.16)
        cuts = chamber_voids+[stair_cut]
        carved('Tier%02d_Core' % (level+1),
               (-half+.025, half-.025, front+.025, back-.025, z0+.025, z1-.105),
               cuts, bevel=.020)
        carved('Tier%02d_Coping' % (level+1),
               (-half-.045, half+.045, front-.045, back+.045, z1-.105, z1),
               cuts, bevel=.017)
        # Dressed rectangular ashlar faces with narrow construction joints.
        n = max(3, math.ceil(2*half/1.12))
        width = 2*half/n
        for j in range(n):
            xa, xb = -half+j*width+.011, -half+(j+1)*width-.011
            for label, ya, yb in [('F', front-.021, front+.038),
                                  ('B', back-.038, back+.021)]:
                carved('Tier%02d_%sStone%02d' % (level+1, label, j),
                       (xa, xb, ya, yb, z0+.052, z1-.145), cuts, bevel=.008)
        n = max(3, math.ceil((back-front)/1.2))
        length = (back-front)/n
        for side in (-1, 1):
            xa, xb = sorted((side*(half-.038), side*(half+.021)))
            for j in range(n):
                carved('Tier%02d_%sSideStone%02d' % (level+1, side, j),
                       (xa, xb, front+j*length+.011, front+(j+1)*length-.011,
                        z0+.052, z1-.145), cuts, bevel=.008)
        # Coping joints are shallow dark recesses, only on the exposed ledges.
        for side in (-1, 1):
            for y in (front+.29, back-.28):
                if level < 3 and -4.08 < y < -1.04 and half < 3.79:
                    continue
                box('CopingJoint_%s_%s' % (level, side), (side*(half-.20), y, z1+.002),
                    (.42, .013, .006), 'dark', 0, terraces)

    # A genuine stair, not a ramp with horizontal lines. Every third tread is
    # exactly flush with the corresponding terrace and its lateral landing.
    for i in range(21):
        top = .56+(i+1)*.18
        y = -4.50+(i+.5)*.27
        box('StairRiser_%02d' % (i+1), (0, y, (.56+top)/2),
            (1.65, .271, top-.56), 'concrete', .007, stair)
        box('StairTread_%02d' % (i+1), (0, y-.014, top+.008),
            (1.67, .284, .016), 'concrete', .004, stair)
        # A single durable nosing insert marks each landing, not every edge.
        if (i+1) % 3 == 0:
            box('LandingNosing_%02d' % (i+1), (0, y-.139, top+.018),
                (1.47, .026, .009), 'metal', .002, stair)

    def slope_prism(name, xa, xb, ya, yb, za, zb, thickness, mat, g):
        verts = [(xa, ya, za), (xb, ya, za), (xb, yb, zb), (xa, yb, zb),
                 (xa, ya, za+thickness), (xb, ya, za+thickness),
                 (xb, yb, zb+thickness), (xa, yb, zb+thickness)]
        faces = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4),
                 (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        return mesh(name, verts, faces, mat, .012, g)

    for side in (-1, 1):
        x = side*.987
        for j in range(7):
            ya, yb = -4.50+j*.81+.013, -4.50+(j+1)*.81-.013
            za, zb = .56+j*.54+.065, .56+(j+1)*.54+.047
            slope_prism('StoneParapet_%s_%s' % (side, j), x-.115, x+.115,
                        ya, yb, za, zb, .37, 'concrete', stair)
            slope_prism('ParapetCap_%s_%s' % (side, j), x-.145, x+.145,
                        ya-.008, yb+.008, za+.37, zb+.37, .065, 'concrete', stair)
        pipe('StairHandrail_%s' % side,
             [(x, -4.47, 1.17), (x, 1.14, 4.91)], .021, 'steel', stair)
        for j in range(0, 8, 2):
            y = -4.47+j*.80
            z = 1.17+(y+4.47)*(.54/.81)
            cyl('HandrailUpright', (x, y, z-.095), .016, .19, 'steel', 'Z', 12, stair)
        for j in (0, 3, 6):
            y = -4.16+j*.81
            z = .92+j*.54
            box('StairLightHood', (side*.853, y, z), (.055, .16, .105), 'dark', .008, stair)
            box('StairLightLens', (side*.819, y, z-.012), (.014, .095, .032), 'green', .002, stair)

    # The top is a small roofed control recess, with an inset door and actual
    # side walls. Its front threshold is flush with the twenty-first riser.
    box('UpperThreshold', (0, 1.34, 4.365), (2.15, .43, .085), 'concrete', .019, upper)
    for side in (-1, 1):
        box('UpperSideWall', (side*.975, 2.09, 5.035), (.25, 1.72, 1.39), 'concrete', .022, upper)
        box('UpperFrontJamb', (side*.925, 1.235, 5.00), (.22, .27, 1.28), 'concrete', .018, upper)
    box('UpperRearWall', (0, 2.86, 5.035), (1.78, .20, 1.39), 'concrete', .020, upper)
    box('UpperLintel', (0, 1.275, 5.645), (2.14, .42, .20), 'concrete', .023, upper)
    box('UpperRoofSlab', (0, 2.065, 5.82), (2.43, 2.08, .20), 'concrete', .026, upper)
    box('UpperRoofDripCourse', (0, 2.065, 5.962), (2.23, 1.90, .105), 'concrete', .018, upper)
    box('UpperDoorReveal', (0, 1.66, 4.99), (1.53, .11, 1.18), 'dark', .020, upper)
    for side in (-1, 1):
        box('UpperDoorLeaf', (side*.365, 1.587, 4.99), (.705, .045, 1.105), 'metal', .010, upper)
        box('UpperDoorCopperPull', (side*.105, 1.551, 5.0), (.035, .055, .28), 'copper', .008, upper)
    box('UpperDoorStatusHousing', (.58, 1.546, 5.39), (.12, .04, .09), 'dark', .008, upper)
    box('UpperDoorStatusLens', (.58, 1.518, 5.39), (.055, .012, .032), 'green', .002, upper)
    box('UpperPracticalHousing', (0, 1.30, 5.515), (.62, .13, .065), 'dark', .009, upper)
    box('UpperPracticalLens', (0, 1.285, 5.476), (.49, .075, .013), 'green', .002, upper)
    pipe('UpperDrain', [(1.10, 2.68, 5.80), (1.13, 2.70, 5.50),
                        (1.13, 2.72, 4.55), (1.27, 2.72, 4.42)], .028, 'metal', upper)

    # Two occupied lower bays. A retained edge pane identifies the glazed
    # frontage; the main removable panes are omitted to expose the workshop.
    for side in (-1, 1):
        xc = side*2.41
        box('ProcessFloor', (xc, -2.52, .59), (2.70, 3.01, .07), 'concrete', .018, rooms)
        for j in range(10):
            box('ProcessTimberFloor', (xc-1.20+j*.267, -2.50, .635),
                (.252, 2.90, .024), 'wood', .003, rooms)
        box('ProcessRearWall', (xc, -.99, 1.52), (2.72, .15, 1.85), 'concrete', .018, rooms)
        box('ProcessOuterWall', (side*3.81, -2.52, 1.51), (.16, 3.0, 1.84), 'concrete', .018, rooms)
        box('ProcessInnerWall', (side*1.025, -2.52, 1.51), (.075, 2.98, 1.84), 'metal', .010, rooms)
        box('ProcessRoof', (xc, -2.51, 2.505), (2.87, 3.16, .15), 'concrete', .026, rooms)
        box('ProcessFrontLintel', (xc, -4.055, 2.40), (2.91, .22, .22), 'concrete', .022, rooms)
        for x in (xc-1.29, xc+1.29):
            box('FrontBayJamb', (x, -4.005, 1.50), (.12, .18, 1.81), 'metal', .011, rooms)
        box('FrontBaySill', (xc, -4.01, .70), (2.69, .22, .13), 'concrete', .014, rooms)
        # A narrow, dark glass sidelight leaves the working bay unobstructed.
        gx = side*3.41
        box('RetainedGlazing', (gx, -4.022, 1.51), (.49, .024, 1.45), 'glass', .003, rooms)
        box('GlazingMullion', (side*3.135, -4.037, 1.51), (.045, .066, 1.55), 'metal', .006, rooms)
        for y in (-3.48, -1.71):
            box('CeilingStructuralRail', (xc, y, 2.38), (2.58, .065, .075), 'metal', .010, rooms)
        box('WorkshopLightBody', (xc, -2.64, 2.361), (1.21, .20, .080), 'dark', .013, rooms)
        box('WorkshopLightDiffuser', (xc, -2.64, 2.311), (1.09, .145, .020), 'green', .004, rooms)
        pipe('WorkshopCeilingConduit', [(xc+.91, -1.09, 2.35),
             (xc+.91, -2.64, 2.35), (xc+.59, -2.64, 2.35)], .015, 'metal', rooms)

    def table(name, x, y, width, depth, top, surface='wood'):
        box(name+'Top', (x, y, top-.035), (width, depth, .07), surface, .017, furniture)
        box(name+'Apron', (x, y, top-.115), (width-.12, depth-.12, .11), 'metal', .012, furniture)
        for sx in (-1, 1):
            for sy in (-1, 1):
                box(name+'Leg', (x+sx*(width/2-.095), y+sy*(depth/2-.095),
                                (.66+top-.13)/2),
                    (.045, .045, top-.13-.66), 'metal', .006, furniture)

    table('PlanningDesk', -2.36, -2.81, 1.72, .79, 1.40)
    box('TerminalFoot', (-2.40, -2.57, 1.428), (.35, .25, .026), 'metal', .008, furniture)
    box('TerminalStand', (-2.40, -2.55, 1.56), (.075, .065, .24), 'metal', .009, furniture)
    box('TerminalBody', (-2.40, -2.535, 1.76), (.72, .065, .43), 'dark', .019, furniture)
    box('TerminalScreen', (-2.40, -2.574, 1.76), (.65, .012, .358), 'glass', .006, furniture)
    for j, width in enumerate((.41, .26, .34)):
        box('TerminalReadout', (-2.65+width/2, -2.585, 1.86-j*.085),
            (width, .007, .016), 'green', .002, furniture)
    box('Keyboard', (-2.38, -2.92, 1.423), (.49, .17, .03), 'dark', .006, furniture)
    box('DeskPaperStack', (-1.82, -2.90, 1.422), (.28, .36, .034), 'paper', .003, furniture)
    box('DeskPenTray', (-2.96, -2.88, 1.43), (.15, .28, .045), 'metal', .006, furniture)
    cyl('DeskCup', (-2.94, -2.59, 1.477), .048, .15, 'paper', 'Z', 20, furniture)

    # A compact drafting chair with real legs, seat, back and steel back stays.
    box('DraftingChairSeat', (-2.35, -3.49, 1.075), (.50, .46, .075), 'fabric', .027, furniture)
    box('DraftingChairBack', (-2.35, -3.695, 1.36), (.50, .075, .43), 'fabric', .028, furniture)
    for sx in (-1, 1):
        for sy in (-1, 1):
            pipe('DraftingChairLeg', [(-2.35+sx*.18, -3.49+sy*.16, 1.05),
                 (-2.35+sx*.22, -3.49+sy*.20, .67)], .020, 'metal', furniture)
        box('DraftingChairBackStay', (-2.35+sx*.19, -3.68, 1.19),
            (.025, .033, .47), 'metal', .005, furniture)

    # Storage is composed of doors, shelf bays and selected physical contents.
    box('ArchiveCabinet', (-3.30, -1.34, 1.42), (.67, .42, 1.55), 'metal', .025, furniture)
    for j in range(3):
        z = .93+j*.48
        box('ArchiveDrawer', (-3.30, -1.561, z), (.60, .035, .43), 'steel', .009, furniture)
        box('ArchivePull', (-3.30, -1.592, z+.095), (.22, .035, .035), 'dark', .006, furniture)
        box('ArchiveLabelHolder', (-3.30, -1.583, z-.08), (.20, .009, .06), 'paper', .002, furniture)
    for x in (-2.68, -1.63):
        for y in (-1.50, -1.16):
            box('ArchiveShelfUpright', (x, y, 1.44), (.035, .035, 1.56), 'metal', .004, furniture)
    for j in range(4):
        z = .70+j*.47
        box('ArchiveShelf', (-2.155, -1.33, z), (1.11, .41, .035), 'metal', .006, furniture)
        if j < 3:
            for k in range(3):
                x = -2.49+k*.32
                box('ArchiveRecordBox', (x, -1.34, z+.18), (.275, .30, .31),
                    'paper' if (j+k) % 3 == 0 else 'wood', .007, furniture)
                box('RecordBoxLabel', (x, -1.496, z+.19), (.13, .009, .055), 'paper', .001, furniture)

    for ix, x in enumerate((1.61, 2.43)):
        box('ServerRack_%d' % ix, (x, -1.47, 1.46), (.69, .75, 1.64), 'dark', .021, furniture)
        for sx in (-1, 1):
            box('ServerVerticalRail', (x+sx*.29, -1.862, 1.46),
                (.038, .030, 1.51), 'steel', .005, furniture)
        for j in range(6):
            z = .84+j*.239
            box('ServerDrawer', (x, -1.867, z), (.53, .031, .197), 'metal', .009, furniture)
            box('ServerDrawerHandle', (x-.17, -1.90, z), (.13, .032, .024), 'steel', .004, furniture)
            if j % 2 == 0:
                box('ServerStatusLight', (x+.206, -1.89, z+.012), (.026, .012, .038), 'green', .002, furniture)
        for z in (1.08, 1.55, 2.03):
            box('ServerVentSlot', (x+.035, -1.887, z), (.29, .008, .018), 'dark', .002, furniture)
    table('AssemblyBench', 2.55, -3.0, 1.91, .73, 1.37)
    box('BenchInstrument', (2.75, -2.95, 1.56), (.63, .43, .38), 'metal', .024, furniture)
    box('BenchInstrumentFace', (2.75, -3.181, 1.56), (.55, .034, .28), 'dark', .009, furniture)
    box('BenchInstrumentDisplay', (2.64, -3.204, 1.58), (.22, .012, .12), 'glass', .004, furniture)
    box('BenchInstrumentReadout', (2.64, -3.214, 1.58), (.15, .007, .021), 'green', .002, furniture)
    for z in (1.50, 1.62):
        cyl('InstrumentControl', (2.94, -3.218, z), .029, .024, 'steel', 'Y', 16, furniture)
    box('AssemblyTray', (1.89, -3.01, 1.40), (.36, .43, .055), 'dark', .010, furniture)
    for i in range(3):
        cyl('BenchCopperFitting', (1.83+i*.07, -3.03, 1.46), .023, .09, 'copper', 'Y', 16, furniture)
    box('ProcessWallBoard', (3.31, -1.086, 1.68), (.55, .025, .74), 'metal', .011, furniture)
    box('ProcessInspectionSheet', (3.31, -1.105, 1.69), (.43, .008, .59), 'paper', .002, furniture)
    for j in range(5):
        box('InspectionSheetRule', (3.27, -1.112, 1.87-j*.079), (.27, .004, .008), 'ink', 0, furniture)

    # The service annex is intentionally on the right only. Its slim projection
    # has a cast roof, vented service doors, hinges and accessible copper risers.
    box('AnnexCantileverSill', (4.59, .38, .53), (1.25, 2.84, .22), 'concrete', .029, services)
    box('AnnexBody', (4.57, .38, 1.38), (1.08, 2.58, 1.56), 'metal', .035, services)
    box('AnnexRoof', (4.57, .38, 2.225), (1.23, 2.75, .16), 'concrete', .026, services)
    box('AnnexFrontDoor', (4.57, -.934, 1.38), (.89, .045, 1.36), 'dark', .017, services)
    for j in range(7):
        box('AnnexIntakeLouvre', (4.57, -.968, .96+j*.112), (.68, .036, .036), 'metal', .005, services)
    for z in (.87, 1.87):
        cyl('AnnexDoorHinge', (4.995, -.972, z), .029, .14, 'steel', 'Z', 16, services)
    box('AnnexDoorPull', (4.19, -.982, 1.40), (.035, .055, .22), 'steel', .008, services)
    for j in range(2):
        y = -.25+j*1.25
        box('AnnexSideAccessPanel', (5.124, y, 1.38), (.035, 1.10, 1.20), 'metal', .010, services)
        box('AnnexSidePanelLatch', (5.151, y+.39, 1.37), (.025, .045, .12), 'steel', .006, services)
    box('AnnexStatusModule', (4.32, -.982, 2.01), (.28, .045, .105), 'dark', .008, services)
    for i in range(3):
        box('AnnexStatusLamp', (4.24+i*.075, -1.009, 2.01), (.027, .01, .035), 'green', .002, services)

    # Two copper bus loops connect real housings below the plinth. Brackets and
    # couplings make their attachment legible without dense decorative greeble.
    for i in range(2):
        offset = i*.16
        pipe('UndersideCopperBus_%d' % i,
             [(-3.54, .82, -.45), (-3.54, -2.80, -.57-offset),
              (-3.15, -4.07, -.86-offset), (-1.35, -4.18, -.87-offset),
              (1.70, -4.18, -.87-offset), (3.65, -3.54, -.61-offset),
              (4.55, -1.02, .76)], .047, 'copper', services)
        for x in (-1.72, .0, 1.72):
            cyl('CopperBusSleeve', (x, -4.18, -.87-offset), .061, .14, 'metal', 'X', 20, services)
    for x in (-1.72, 1.72):
        box('CopperBusHanger', (x, -4.18, -.48), (.09, .12, .91), 'metal', .010, services)
        box('CopperBusHangerFoot', (x, -4.18, -.94), (.25, .20, .08), 'metal', .011, services)
    for i in range(2):
        y = 1.13+i*.18
        pipe('AnnexCopperRiser', [(4.37, y, -.42), (4.46, y, .28),
             (4.46, y, 1.79), (4.23, y, 2.03), (3.99, y, 2.03)],
             .035, 'copper', services)
        cyl('RiserCompressionCoupling', (4.46, y, .95), .051, .12, 'steel', 'Z', 20, services)
    pipe('RearServiceConduit', [(-4.18, 3.13, .73), (-4.18, 3.13, 1.13),
         (-3.70, 3.13, 1.39), (-3.70, 3.13, 1.70), (-3.23, 3.13, 1.99)],
         .028, 'metal', services)
    for level, side, y in ((0, 1, 2.78), (2, -1, .95), (4, 1, 2.65)):
        half, front, back, z0, z1 = tier_data[level]
        x = side*(half-.20)
        box('TerraceServiceHatch', (x, y, z1+.023), (.36, .69, .046), 'dark', .009, services)
        box('TerraceHatchLid', (x, y, z1+.053), (.30, .60, .020), 'metal', .007, services)
        box('TerraceHatchPull', (x, y-.16, z1+.075), (.13, .035, .025), 'steel', .005, services)
        for dy in (-.24, .24):
            cyl('HatchCaptiveFastener', (x-side*.103, y+dy, z1+.067), .014, .009, 'steel', 'Z', 12, services)

    # Quiet, readable identification: one actual plate and four captive screws.
    box('Nameplate', (-2.42, -4.195, 2.477), (2.30, .075, .345), 'dark', .014, lettering)
    text('AssetName', 'PYRAMID-01', (-3.386, -4.237, 2.472), .212, 'green')
    for x in (-3.49, -1.35):
        for z in (2.364, 2.589):
            cyl('NameplateFastener', (x, -4.241, z), .018, .012, 'steel', 'Y', 12, lettering)

    # Four mechanical connection sockets correspond to the integration anchors.
    anchors = {
        'IN': (-4.62, -2.50, .94),
        'OUT': (5.19, .40, 1.42),
        'ECON': (2.72, 4.49, .86),
        'GOV': (0.0, 2.99, 5.09),
    }
    for key, point in anchors.items():
        x, y, z = point
        axis = 'X' if key in ('IN', 'OUT') else 'Y'
        dims = (.08, .43, .43) if axis == 'X' else (.43, .08, .43)
        box('SocketMount_'+key, point, dims, 'metal', .016, services)
        cyl('SocketCollar_'+key, point, .145, .15, 'dark', axis, 24, services)
        direction = -1 if key == 'IN' else 1
        center = (x+direction*.084, y, z) if axis == 'X' else (x, y+.084, z)
        cyl('SocketRecess_'+key, center, .105, .016, 'metal', axis, 24, services)
        center = (center[0]+direction*.011, center[1], z) if axis == 'X' else (x, center[1]+.011, z)
        cyl('SocketIndicator_'+key, center, .030, .010, 'green', axis, 16, services)
        anchor = api.parent(api.group('PYR_ANCHOR_'+key), anchors_group)
        anchor.location = point
        anchor['connector_role'] = key
        anchor['outward_axis'] = '-X' if key == 'IN' else ('+X' if key == 'OUT' else '+Y')

    design_notes = [
        'Seven ashlar-faced stone terraces with recessed course joints, overhanging copings and carved lower chambers.',
        '21 individually modeled 180 mm risers and 270 mm treads; every third riser meets a terrace. Paired sloped stone parapets and steel handrails.',
        'Rear-set capped upper control chamber permits a walkable stair in the approximately 9 m main footprint.',
        'Lower front cutaways expose a planning desk, drafting chair, records shelving, two server racks and an assembly bench; narrow retained glass sidelights describe the glazed facade.',
        'Clipped foundation, structural undersling, accessible service hatches, right-hand utility annex and physically attached non-emissive copper bus loops.',
        'One PYRAMID-01 nameplate; all visible emission uses the shared canonical #4CFFA9 green material.',
        'Main cast plinth 9.30 x 9.10 m; asymmetric annex extends right edge to about 5.20 m. Main highest cap 6.015 m; undersling reaches -1.10 m.',
    ]
    root['design_notes'] = '\n'.join(design_notes)
    return {'root': root, 'anchors': anchors, 'name': 'PYRAMID-01', 'design_notes': design_notes}

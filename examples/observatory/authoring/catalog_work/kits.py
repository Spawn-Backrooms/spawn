"""Purpose-bearing hardware candidates from the retained production references.

The geometry visualizes attachment roles, not actual permission or settlement.
Every item is an editable procedural model with a bounded three-level recipe.
"""
import math


def octagon(width, height, corner):
    x, z, c = width / 2, height / 2, corner
    return [(-x + c, -z), (x - c, -z), (x, -z + c), (x, z - c),
            (x - c, z), (-x + c, z), (-x, z - c), (-x, -z + c)]


def aperture(b, name, center, width, height, depth, border, material='stone'):
    """An actual hollow octagonal housing, not a dark rectangle on a solid block."""
    x, y, z = center
    outer = octagon(width, height, min(width, height) * 0.15)
    inner = octagon(width - border * 2, height - border * 2, min(width, height) * 0.11)
    verts = []
    for yy in (-depth / 2, depth / 2):
        for loop in (outer, inner):
            verts.extend((x + xx, y + yy, z + zz) for xx, zz in loop)
    faces = []
    for i in range(8):
        j = (i + 1) % 8
        faces.extend([(i, j, 8 + j, 8 + i), (16 + i, 24 + i, 24 + j, 16 + j),
                      (i, 16 + i, 16 + j, j), (8 + i, 8 + j, 24 + j, 24 + i)])
    return b.mesh(name, verts, faces, material)


def bolt(b, name, location, radius=0.026):
    if b.lod == 2:
        return
    obj = b.cylinder(name, location, radius, 0.025, 'dark', vertices=6)
    obj.rotation_euler[0] = math.pi / 2


def base(b, width=None, depth=None, height=0.08):
    return b.box('Mounting_Plinth', (0, 0, height / 2),
                 (width or b.width, depth or b.depth, height), 'stone', 0.035)


def in_port(b):
    base(b, height=0.10)
    aperture(b, 'Receipt_Airlock_Frame', (0, 0.05, 0.96), 1.02, 1.62, 0.69, 0.20, 'stone')
    aperture(b, 'Receipt_Inner_Seal', (0, -0.315, 0.96), 0.69, 1.27, 0.035, 0.035, 'green')
    b.box('Receipt_Backplate', (0, 0.37, 0.96), (0.67, 0.06, 1.24), 'dark', 0.03)
    b.box('Admission_Shutter', (0, -0.24, 0.96), (0.52, 0.035, 1.10), 'glass', 0.03)
    if b.lod < 2:
        for i in range(6 if b.lod == 0 else 3):
            z = 0.56 + i * (0.82 / (5 if b.lod == 0 else 2))
            b.box(f'Receipt_Scan_Line_{i}', (0, -0.265, z), (0.42, 0.014, 0.012), 'green', 0)
        for x in (-0.43, 0.43):
            for z in (0.43, 1.48):
                bolt(b, f'Frame_Bolt_{x}_{z}', (x, -0.30, z))
        b.beam('Receipt_Return_Conduit', (-0.35, -0.3, 0.26), (0.30, -0.3, 0.26), 0.025, 'copper')
    b.label('Role_IN', 'IN', (0, -0.32, 1.62), 0.115, material='white')
    b.anchor('Socket_Mount', (0, 0.42, 0.95))
    b.anchor('Socket_Receipt', (0, -0.43, 0.95))


def out_port(b):
    base(b, height=0.08)
    aperture(b, 'Reverse_Check_Iris_Housing', (0, 0.56, 0.76), 1.18, 0.85, 0.87, 0.18, 'stone')
    aperture(b, 'Dispatch_Optic', (0, 0.11, 0.76), 0.85, 0.59, 0.025, 0.035, 'green')
    for x in (-0.34, 0.34):
        b.box(f'Dispatch_Rail_{x}', (x, -0.37, 0.21), (0.12, 1.43, 0.16), 'dark', 0.022)
        if b.lod < 2:
            b.box(f'Rail_Optic_{x}', (x, -0.39, 0.295), (0.022, 1.35, 0.012), 'green', 0)
    b.box('Dispatch_Carriage', (0, -0.30, 0.33), (0.55, 0.48, 0.085), 'copper', 0.025)
    b.box('Dispatch_Payload_Window', (0, -0.30, 0.38), (0.42, 0.35, 0.015), 'glass', 0.01)
    # Six independently modeled iris leaves preserve the reverse-check aperture.
    if b.lod < 2:
        for i in range(6):
            angle = i * math.tau / 6
            points = []
            for r, a in ((0.33, angle), (0.33, angle + 0.88), (0.16, angle + 0.52)):
                points.append((r * math.cos(a), 0.14, 0.76 + r * math.sin(a) * 0.75))
            b.mesh(f'Iris_Leaf_{i}', points, [(0, 1, 2)], 'copper' if i % 2 else 'dark')
    b.label('Role_OUT', 'OUT', (0, 0.105, 1.115), 0.105, material='ink')
    b.anchor('Socket_Mount', (0, 1.03, 0.76))
    b.anchor('Socket_Dispatch', (0, -1.08, 0.28))


def econ_port(b):
    b.box('Three_Ledger_Header', (0, 0.15, 1.13), (2.20, 0.40, 0.40), 'stone', 0.065)
    for index, (x, mat) in enumerate(((-0.72, 'copper'), (0, 'dark'), (0.72, 'white'))):
        steps = (8, 5, 3)[b.lod]
        points = [(x, 0.07 - 0.29 * math.sin(i / steps * math.pi / 2),
                   0.94 - 0.79 * i / steps) for i in range(steps + 1)]
        for j in range(steps):
            b.beam(f'Ledger_{index + 1}_Conduit_{j}', points[j], points[j + 1], 0.10, mat,
                   vertices=(12, 8, 6)[b.lod])
        b.cylinder(f'Ledger_{index + 1}_Foot', (x, -0.22, 0.06), 0.15, 0.12, 'dark', vertices=8)
        if b.lod < 2:
            for z in (0.28, 0.55, 0.82):
                b.torus(f'Ledger_{index + 1}_Collar_{z}', (x, -0.17, z), 0.105, 0.018, 'copper', 12, 4)
            b.label(f'Ledger_{index + 1}_Label', f'L{index + 1}', (x, -0.058, 1.13), 0.12, material='ink')
    b.box('Accounting_Isolation_Fin', (-0.36, 0.01, 0.67), (0.055, 0.52, 0.96), 'stone', 0)
    if b.lod < 2:
        gauge = b.cylinder('Observation_Dial_Housing', (0.48, -0.095, 1.15), 0.13, 0.055, 'copper', vertices=16)
        gauge.rotation_euler[0] = math.pi / 2
        face = b.cylinder('Observation_Dial_Face', (0.48, -0.127, 1.15), 0.102, 0.012, 'screen', vertices=16)
        face.rotation_euler[0] = math.pi / 2
        b.beam('Observation_Dial_Needle', (0.48, -0.14, 1.15), (0.53, -0.14, 1.21), 0.005, 'white', 6)
    b.anchor('Socket_Mount', (0, 0.35, 1.13))
    for i, x in enumerate((-0.72, 0, 0.72)):
        b.anchor(f'Socket_Ledger_{i + 1}', (x, -0.22, 0.06))
    b.root['economic_state'] = 'unbound-architectural-hardware'


def gov_port(b):
    base(b, height=0.10)
    b.cone('Crown_Foot', (0, 0, 0.24), 0.49, 0.40, 0.28, 'stone', 8)
    b.cylinder('Steward_Crown', (0, 0, 0.51), 0.39, 0.36, 'dark', 8)
    b.cone('Beacon_Lens', (0, 0, 0.84), 0.25, 0.10, 0.30, 'green', 8)
    for i in range(3):
        a = i * math.tau / 3 - math.pi / 2
        x, y = 0.35 * math.cos(a), 0.35 * math.sin(a)
        b.cylinder(f'Mechanical_Lockout_Pin_{i}', (x, y, 0.70), 0.045, 0.23, 'copper', 6)
    b.cylinder('Wallet_Tether_Socket', (0, 0, 1.01), 0.075, 0.04, 'dark', 8)
    b.label('Role_GOV', 'GOV', (0, -0.395, 0.50), 0.115, material='white')
    b.anchor('Socket_Mount', (0, 0, 0))
    b.anchor('Socket_Wallet_Tether', (0, 0, 1.03))
    b.root['permission_state'] = 'unbound-architectural-hardware'


def exchange_capsule(b):
    b.cylinder('Provenance_Prism', (0, 0, 0.07), 0.18, 0.105, 'glass', 6)
    for i, radius in enumerate((0.075, 0.11, 0.145, 0.185)):
        if b.lod == 2:
            # Low-detail bands are octagonal concentric rings, retaining all four identities.
            seg, cross = 6, 3
        else:
            seg, cross = (24 if b.lod == 0 else 12), 4
        b.torus(f'Provenance_Ring_{i}', (0, 0, 0.126), radius, 0.007, 'green' if i % 2 else 'copper', seg, cross)
    b.anchor('Socket_Brief', (0, 0, 0.07))


def method_cartridge(b):
    obj = b.cylinder('Method_Cryogenic_Core', (0, 0, 0.14), 0.12, 0.42, 'dark', vertices=(24, 12, 8)[b.lod])
    obj.rotation_euler[1] = math.pi / 2
    for i, x in enumerate((-0.225, 0.225)):
        ring = b.cylinder(f'Method_Locking_Collar_{i}', (x, 0, 0.14), 0.135, 0.055, 'copper', vertices=(16, 8, 6)[b.lod])
        ring.rotation_euler[1] = math.pi / 2
    b.box('Digest_Strip', (0, -0.122, 0.14), (0.34, 0.013, 0.027), 'green', 0)
    if b.lod == 0:
        for i in range(14):
            b.box(f'Digest_Engraving_{i}', (-0.15 + i * 0.023, -0.132, 0.14), (0.006, 0.006, 0.023 if i % 3 else 0.012), 'ink', 0)
    b.anchor('Socket_Method', (0.255, 0, 0.14))


def stasis_pod(b):
    b.cylinder('Quarantine_Foot', (0, 0, 0.09), 0.77, 0.18, 'stone', 6)
    b.cylinder('Quarantine_Canopy', (0, 0, 2.02), 0.73, 0.16, 'dark', 6)
    for i in range(6):
        a = i * math.tau / 6
        x, y = 0.64 * math.cos(a), 0.64 * math.sin(a)
        b.beam(f'Quarantine_Rib_{i}', (x, y, 0.18), (x, y, 1.95), 0.04, 'dark', 6)
    for i, z in enumerate((0.43, 1.02, 1.67)):
        b.torus(f'Unbound_State_Band_{i}', (0, 0, z), 0.63, 0.025, 'copper' if i != 1 else 'green', (24, 12, 8)[b.lod], 4)
    b.cone('Unbound_Fork_Prism', (0, 0, 1.05), 0.22, 0.08, 0.52, 'glass', 6)
    b.label('State_Unknown', 'UNKNOWN', (0, -0.66, 0.13), 0.085, material='ink')
    b.anchor('Socket_Quarantine', (0, 0, 1.05))
    b.root['recovery_state'] = 'unbound-not-an-observation'


def firewall(b):
    base(b, height=0.12)
    b.cone('Firewall_Emitter_Column', (0, 0, 1.12), 0.22, 0.13, 2.0, 'stone', 8)
    b.box('Firewall_Projection_Slot', (0, -0.16, 1.14), (0.06, 0.03, 1.69), 'green', 0)
    b.cone('Firewall_Optical_Head', (0, 0, 2.12), 0.17, 0.10, 0.16, 'copper', 8)
    if b.lod < 2:
        for z in (0.45, 1.0, 1.55):
            b.box(f'Firewall_Column_Bracket_{z}', (0, 0, z), (0.42, 0.40, 0.06), 'dark', 0.01)
    b.anchor('Socket_Field_Origin', (0, -0.18, 1.14))
    b.root['firewall_state'] = 'unbound-no-permission-effect'


def steward_console(b):
    base(b, height=0.10)
    b.cone('Steward_Pedestal', (0, 0.06, 0.55), 0.32, 0.23, 0.90, 'stone', 4)
    b.box('Review_Worktop', (0, 0, 1.02), (1.03, 0.70, 0.13), 'dark', 0.04)
    display = b.box('Human_Review_Display', (0, 0.13, 1.19), (0.72, 0.07, 0.31), 'glass', 0.025)
    display.rotation_euler[0] = math.radians(-16)
    b.box('Human_Authorization_Key_Slot', (0.26, -0.23, 1.092), (0.18, 0.10, 0.018), 'green', 0.006)
    b.cylinder('Recessed_Stop_Toggle', (-0.30, -0.22, 1.105), 0.065, 0.045, 'copper', 8)
    b.label('Review_Label', 'REVIEW', (0, -0.36, 1.02), 0.085, material='white')
    b.anchor('Socket_Review', (0, 0.10, 1.19))


def stage_track(b):
    count = 3 if '3Step' in b.asset_id else 5 if '5Step' in b.asset_id else 4
    w, d = b.width, b.depth
    b.box('Stage_Track_Base', (0, 0, 0.055), (w, d, 0.11), 'dark', 0.025)
    for side in (-1, 1):
        b.box(f'Stage_Rail_{side}', (0, side * 0.46, 0.15), (w - 0.08, 0.07, 0.12), 'copper', 0.01)
    spacing = (w - 0.55) / count
    for i in range(count):
        x = (i - (count - 1) / 2) * spacing
        b.box(f'Stage_{i + 1:02d}_Pad', (x, 0, 0.14), (spacing * 0.76, 0.66, 0.12), 'stone', 0.018)
        b.box(f'Stage_{i + 1:02d}_Evidence_Strip', (x, -0.26, 0.205), (spacing * 0.58, 0.055, 0.012), 'green', 0)
        b.label(f'Stage_{i + 1:02d}_Number', f'{i + 1:02d}', (x, 0.07, 0.208), 0.16,
                rotation=(0, 0, 0), material='ink')
        b.anchor(f'Anchor_Stage_{i + 1:02d}', (x, 0, 0.21))
    gate_x = ((count - 1) / 2 - 0.5) * spacing
    for y in (-0.39, 0.39):
        b.box(f'Evidence_Gate_Post_{y}', (gate_x, y, 0.285), (0.07, 0.07, 0.33), 'dark', 0)
    b.box('Evidence_Gate_Arch', (gate_x, 0, 0.415), (0.075, 0.85, 0.07), 'stone', 0)
    b.root['stage_count'] = count
    b.root['workflow_status'] = 'unassigned-architecture'


def bounty(b):
    base(b, height=0.12)
    b.cone('Bounty_Column', (0, 0, 0.83), 0.18, 0.14, 1.42, 'stone', 8)
    b.cylinder('Bounty_Ring_Housing', (0, 0, 1.62), 0.21, 0.17, 'dark', 8)
    b.torus('Declared_Beacon_Band', (0, 0, 1.68), 0.185, 0.022, 'copper', (16, 12, 8)[b.lod], 4)
    b.cone('Bounty_Cap', (0, 0, 1.78), 0.14, 0.05, 0.14, 'glass', 8)
    b.label('Bounty_Unfunded', 'UNFUNDED', (0, -0.155, 1.23), 0.045, material='white')
    b.anchor('Socket_Declaration', (0, 0, 1.68))
    b.root['funding_status'] = 'unbound-not-an-observation'


def agents(b):
    # Three independently named mechanical rigs retain their own source purpose.
    for x, name in ((-1.35, 'TripodProbe'), (0, 'OpticalScanner'), (1.35, 'AFrameCarrier')):
        group = b.group('AGENT_' + name, parent=b.root)
        b.use_group(group)
        if name == 'TripodProbe':
            b.cone('Probe_Instrument_Body', (x, 0, 0.83), 0.21, 0.14, 0.34, 'stone', 6)
            for i in range(3):
                a = i * math.tau / 3 - math.pi / 2
                knee = (x + 0.23 * math.cos(a), 0.23 * math.sin(a), 0.49)
                foot = (x + 0.45 * math.cos(a), 0.45 * math.sin(a), 0.06)
                b.beam(f'Probe_Upper_Link_{i}', (x, 0, 0.73), knee, 0.035, 'dark', 6)
                b.beam(f'Probe_Lower_Link_{i}', knee, foot, 0.025, 'copper', 6)
                b.box(f'Probe_Foot_{i}', foot, (0.15, 0.17, 0.09), 'dark', 0)
            b.cylinder('Probe_Antenna', (x, 0, 1.075), 0.025, 0.15, 'copper', 6)
            optic = b.cylinder('Probe_Optical_Eye', (x, -0.18, 0.86), 0.075, 0.055, 'green', 8)
            optic.rotation_euler[0] = math.pi / 2
        elif name == 'OpticalScanner':
            b.cone('Scanner_Hover_Platform', (x, 0, 0.15), 0.35, 0.23, 0.18, 'stone', 8)
            b.cylinder('Scanner_Optical_Mast', (x, 0.08, 0.48), 0.055, 0.55, 'copper', 6)
            b.sphere('Scanner_Optical_Orb', (x, 0.08, 0.76), 0.19, 'dark', segments=(16, 12, 8)[b.lod], rings=(8, 6, 4)[b.lod])
            lens = b.cylinder('Scanner_Lens', (x, -0.105, 0.76), 0.105, 0.035, 'green', 8)
            lens.rotation_euler[0] = math.pi / 2
            for y in (-0.16, 0.16):
                b.box(f'Scanner_Stabilizer_{y}', (x, y, 0.10), (0.62, 0.07, 0.055), 'dark', 0)
        else:
            for side in (-1, 1):
                b.beam(f'Carrier_A_Frame_{side}', (x + side * 0.39, 0, 0.11), (x + side * 0.15, 0, 1.50), 0.065, 'stone', 6)
                b.box(f'Carrier_Foot_{side}', (x + side * 0.39, 0, 0.08), (0.27, 0.48, 0.16), 'dark', 0)
            b.box('Carrier_Load_Bay', (x, 0.05, 0.67), (0.59, 0.50, 0.60), 'dark', 0.04)
            b.box('Carrier_Brief_Cradle', (x, -0.23, 0.67), (0.43, 0.08, 0.40), 'copper', 0.025)
            b.box('Carrier_Crossbar', (x, 0, 1.48), (0.60, 0.22, 0.19), 'stone', 0.025)
            b.box('Carrier_Status_Slit', (x, -0.12, 1.48), (0.33, 0.02, 0.035), 'green', 0)
        group['participant_status'] = 'unbound-rig-no-agent-identity'
    b.use_group(b.root)
    b.anchor('Socket_Rig_Origin', (0, 0, 0))


BUILDERS = {
    'PORT_IN_ReceiptAirlock': in_port,
    'PORT_OUT_ReverseIris': out_port,
    'PORT_ECON_ThreeLedger': econ_port,
    'PORT_GOV_StewardCrown': gov_port,
    'ART_ExchangeBriefCapsule': exchange_capsule,
    'ART_MethodCartridge': method_cartridge,
    'PROP_ThreeStateStasisPod': stasis_pod,
    'PROP_FirewallEmitter': firewall,
    'INT_StewardConsole': steward_console,
    'INT_StageTrack_4Step': stage_track,
    'derived_INT_StageTrack_3Step': stage_track,
    'derived_INT_StageTrack_5Step': stage_track,
    'PROP_BountyPylon': bounty,
    'AGENT_Rig_Pack_3Bots': agents,
}


def build_kit(b, spec):
    b.use_group(b.group('Hardware_Assembly', parent=b.root))
    BUILDERS[spec['asset_id']](b)
    b.use_group(b.root)
    b.root['kit_assembly'] = True

"""SPAWN catalog architectural candidates, authored from the retained v2 references.

Geometry is Blender Z-up, front toward -Y. The export adapter converts to glTF.
These are new procedural interpretations, not reconstructions of hidden surfaces
or evidence that a named service is installed. Source masters remain untouched.
"""

from math import cos, sin, pi


FAMILY_IDS = {
    'backroom_01_workshop': 'workshop', 'backroom_02_commerce': 'commerce',
    'backroom_03_cinema': 'cinema', 'backroom_04_research': 'research',
    'backroom_05_simulation': 'simulation', 'backroom_06_vault': 'vault',
    'backroom_07_acoustic': 'acoustic', 'backroom_08_amphitheater': 'amphitheater',
    'backroom_09_galley': 'galley', 'backroom_10_observatory': 'observatory',
    'backroom_11_arena': 'arena',
}
HERO_FAMILIES = {
    'native_CLIPS_00': 'cinema', 'native_VESPER_04': 'workshop',
    'native_RAVEL_12': 'research', 'native_INDEX_09': 'research',
    'native_LATCH_03': 'workshop', 'native_MOTH_07': 'cinema',
    'native_ECHO_19': 'acoustic', 'native_AL1C3_00': 'workshop',
    'native_CHAR_67': 'acoustic', 'native_CATGPT_00': 'simulation',
    'native_THE_BACKROOMS': 'backrooms',
}
DERIVED_FAMILIES = {'derived_GRAIN_02_restoration': 'workshop'}


def _count(b, high, medium, low):
    return (high, medium, low)[b.lod]


def _box(b, name, center, size, mat='stone', bevel=.045):
    return b.box(name, center, size, material=mat,
                 bevel=bevel if b.lod == 0 else (bevel * .5 if b.lod == 1 else 0))


def _cylinder(b, name, center, radius, height, mat='dark', vertices=None):
    return b.cylinder(name, center, radius, height, material=mat,
                      vertices=vertices or _count(b, 24, 12, 8))


def _beam(b, name, start, end, radius=.035, mat='copper'):
    return b.beam(name, start, end, radius, material=mat)


def _prism(b, name, poly, z0, z1, mat='stone'):
    """A closed vertical extrusion with stable explicit faces."""
    n = len(poly)
    vertices = [(x, y, z0) for x, y in poly] + [(x, y, z1) for x, y in poly]
    faces = [tuple(reversed(range(n))), tuple(range(n, 2*n))]
    faces += [(i, (i+1) % n, (i+1) % n+n, i+n) for i in range(n)]
    return b.mesh(name, vertices, faces, material=mat)


def _octagon(rx, ry, cx=0, cy=0):
    return [(cx + rx*cos(pi/8 + i*pi/4), cy + ry*sin(pi/8 + i*pi/4)) for i in range(8)]


def _arc(b, name, r0, r1, z0, z1, start, end, segments, mat='stone', scale_y=1):
    """Closed annular sector; preserves a deliberate front cutaway."""
    vertices = []
    for i in range(segments+1):
        a = start+(end-start)*i/segments
        for r,z in ((r0,z0),(r1,z0),(r1,z1),(r0,z1)):
            vertices.append((r*cos(a),r*sin(a)*scale_y,z))
    faces = []
    for i in range(segments):
        k = 4*i
        for j in range(4):
            faces.append((k+j,k+(j+1)%4,k+4+(j+1)%4,k+4+j))
    faces += [(3,2,1,0),tuple(4*segments+j for j in range(4))]
    return b.mesh(name,vertices,faces,material=mat)


def _wedge(b, name, x0, x1, y0, y1, bottom, front_top, rear_top, mat='stone'):
    vs=[(x0,y0,bottom),(x1,y0,bottom),(x1,y1,bottom),(x0,y1,bottom),
        (x0,y0,front_top),(x1,y0,front_top),(x1,y1,rear_top),(x0,y1,rear_top)]
    fs=[(3,2,1,0),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7),(4,5,6,7)]
    return b.mesh(name,vs,fs,material=mat)


def _panel(b, name, center, size, mat='screen', tilt=0):
    obj=_box(b,name,center,size,mat,.02)
    if tilt: obj.rotation_euler.x=tilt
    return obj


def _desk(b, name, x, y, z, width, depth=.65, angle=0, screen=True):
    # Legs are structurally connected to the floor; desk height is .7 m.
    for sign in (-1,1):
        _box(b,f'{name}_Pedestal_{sign}',(x+sign*width*.33,y,z+.34),(.16,depth*.8,.68),'dark',.025)
    top=_box(b,f'{name}_Surface',(x,y,z+.72),(width,depth,.10),'stone',.035)
    top.rotation_euler.z=angle
    if screen:
        _panel(b,f'{name}_Display',(x,y+depth*.13,z+.91),(width*.78,.36,.055),'screen',.35)
        if b.lod<2:
            for i in range(3):
                _box(b,f'{name}_Key_{i}',(x-width*.22+i*width*.22,y-depth*.25,z+.79),(.10,.10,.025),'copper',.008)
    return top


def _racks(b, x, y, z, width, count=3, height=2.25):
    for i in range(count):
        xx=x+(i-(count-1)/2)*width/count
        _box(b,f'Archive_{i}_Cabinet',(xx,y,z+height*.5),(width/count*.82,.42,height),'dark',.03)
        shelves=_count(b,8,5,2)
        for j in range(shelves):
            zz=z+.18+j*(height-.3)/max(shelves-1,1)
            _box(b,f'Archive_{i}_Shelf_{j}',(xx,y-.23,zz),(width/count*.70,.07,.045),'copper',.006)
        if b.lod<2:
            _box(b,f'Archive_{i}_Index',(xx,y-.27,z+height*.77),(width/count*.48,.015,.12),'green',0)


def _base(b, groups, family):
    w,h,d=b.width,b.height,b.depth
    b.use_group(groups['Shell_Exterior'])
    _prism(b,'Foundation_Chamfered',[(-w*.49,-d*.43),(-w*.42,-d*.49),
           (w*.42,-d*.49),(w*.49,-d*.43),(w*.49,d*.43),(w*.42,d*.49),
           (-w*.42,d*.49),(-w*.49,d*.43)],0,h*.055,'dark')
    _box(b,'Floor_Stone',(0,0,h*.067),(w*.82,d*.82,h*.035),'stone',.04)
    b.floor_z=h*.085
    if family=='cinema':
        # A narrow grounded pedestal carries a genuinely cantilevered bay.
        _wedge(b,'Cantilever_Pier',-w*.15,w*.15,-d*.22,d*.28,h*.05,h*.23,h*.26,'dark')
        _box(b,'Cantilever_UpperDeck',(0,0,h*.25),(w*.86,d*.77,h*.08),'stone',.06)
        b.floor_z=h*.29
    if b.lod<2:
        for i in range(-2,3):
            _box(b,f'Floor_Joint_{i}',(i*w*.13,0,b.floor_z+.004),(.012,d*.72,.006),'dark',0)
    for sign in (-1,1):
        _box(b,f'Copper_Edge_{sign}',(sign*w*.40,0,h*.075),(.035,d*.76,.04),'copper',0)


def _portal(b, name, x, y, z, width, height, thickness=.22):
    _box(b,name+'_Left',(x-width/2,y,z+height/2),(thickness,.28,height),'stone',.045)
    _box(b,name+'_Right',(x+width/2,y,z+height/2),(thickness,.28,height),'stone',.045)
    _box(b,name+'_Header',(x,y,z+height),(width+thickness,.28,thickness),'stone',.045)
    if b.lod<2:
        _box(b,name+'_Light',(x,y-.16,z+height-.16),(width*.9,.025,.025),'green',0)


def _workshop_shell(b):
    w,h,d=b.width,b.height,b.depth; f=b.floor_z
    _box(b,'Rear_Plate',(0,d*.34,h*.43),(w*.74,.28,h*.71),'stone',.08)
    for sign in (-1,1):
        _wedge(b,f'Buttress_{sign}',sign*w*.34-.20,sign*w*.34+.20,-d*.32,d*.36,f,h*.79,h*.85)
        _box(b,f'Side_Infill_{sign}',(sign*w*.36,d*.13,h*.40),(.23,d*.44,h*.62),'stone',.055)
    # Open front portal and narrow rear roof preserve the work chamber sightline.
    _box(b,'Roof_Rear',(0,d*.24,h*.79),(w*.75,d*.30,.28),'stone',.06)
    _box(b,'Roof_Front_Header',(0,-d*.28,h*.79),(w*.75,.32,.30),'stone',.06)
    for sign in (-1,1):
        _box(b,f'Roof_Rail_{sign}',(sign*w*.30,-d*.01,h*.79),(.25,d*.50,.23),'stone',.025)
        if b.lod<2:
            for j in range(4):
                _box(b,f'Vent_{sign}_{j}',(sign*w*.368,d*.03+j*.23,h*.49),(.025,.12,.38),'dark',0)
    _box(b,'Rear_Alignment_Light',(0,d*.18,h*.52),(w*.60,.025,.045),'green',0)


def _commerce_shell(b):
    w,h,d=b.width,b.height,b.depth
    # Seven distinct terraces; the U-shaped slabs leave an inspectable front chamber.
    for i in range(7):
        t=i/7; ww=w*(.80-.48*t); dd=d*(.78-.44*t); z=h*(.11+i*.095)
        _box(b,f'Terrace_{i}_Back',(0,dd*.37,z),(ww,dd*.22,h*.105),'stone',.035)
        for sign in (-1,1):
            _box(b,f'Terrace_{i}_Side_{sign}',(sign*ww*.42,dd*.03,z),(ww*.16,dd*.77,h*.105),'stone',.035)
            _box(b,f'Terrace_{i}_Copper_{sign}',(sign*ww*.42,dd*.03,z+h*.052),(ww*.165,dd*.77,.025),'copper',0)
    _portal(b,'Ledger_Portal',0,-d*.33,b.floor_z,w*.30,h*.43,.25)
    if b.lod==0:
        for sign in (-1,1):
            for j in range(3):
                _beam(b,f'Riser_Conduit_{sign}_{j}',(sign*w*.32+j*.06,d*.32,h*.14),(sign*w*.12+j*.06,d*.16,h*.78),.025)


def _cinema_shell(b):
    w,h,d=b.width,b.height,b.depth; f=b.floor_z
    _box(b,'Soundstage_Back',(0,d*.32,(f+h*.80)/2),(w*.85,.28,h*.80-f),'stone',.045)
    for sign in (-1,1):
        _box(b,f'Soundstage_Cheek_{sign}',(sign*w*.41,.02*d,(f+h*.79)/2),(.30,d*.68,h*.79-f),'stone',.06)
    _wedge(b,'Cantilever_Canopy',-w*.45,w*.45,-d*.38,d*.38,h*.78,h*.84,h*.87,'stone')
    _box(b,'Front_Copper_Reveal',(0,-d*.375,h*.78),(w*.83,.03,.04),'copper',0)
    if b.lod<2:
        for sign in (-1,1):
            for j in range(5):
                _box(b,f'Acoustic_Stripe_{sign}_{j}',(sign*w*.39,d*.12,f+.18+j*.31),(.10,d*.37,.075),'dark',0)


def _research_shell(b):
    w,h,d=b.width,b.height,b.depth
    for i in range(3):
        _prism(b,f'Octagonal_Platform_{i}',_octagon(w*(.47-i*.025),d*(.47-i*.025)),h*.04+i*h*.035,h*.09+i*h*.035,'stone')
    b.floor_z=h*.16
    _arc(b,'Archive_Perimeter',w*.31,w*.38,b.floor_z,h*.69,-pi/7,pi+pi/7,8,'stone',d/w)
    for i in range(3):
        _arc(b,f'Octagonal_Crown_{i}',w*(.25-i*.045),w*(.39-i*.055),h*(.69+i*.045),h*(.76+i*.045),-pi/7,pi+pi/7,8,'stone',d/w)
    for sign in (-1,1):
        _box(b,f'Archive_Front_Buttress_{sign}',(sign*w*.30,-d*.25,h*.43),(.38,.52,h*.53),'stone',.055)
    if b.lod<2:
        for a in (.15*pi,.50*pi,.85*pi):
            x=w*.36*cos(a); y=d*.36*sin(a)
            _beam(b,'Archive_Exterior_Riser',(x,y,h*.17),(x,y,h*.70),.04)


def _simulation_shell(b):
    w,h,d=b.width,b.height,b.depth
    # Faceted hipped dome, with an actual open front hexagonal section.
    angles=[-pi/8+i*5*pi/24 for i in range(7)]
    for i in range(len(angles)-1):
        a0,a1=angles[i:i+2]
        vs=[]
        for r,z in ((1,h*.20),(1,h*.59),(.62,h*.80)):
            for a in (a0,a1):vs.append((w*.38*r*cos(a),d*.40*r*sin(a),z))
        b.mesh(f'Faceted_Dome_Panel_{i}',vs,[(0,1,3,2),(2,3,5,4)],material='stone')
        _beam(b,f'Dome_Rib_{i}',vs[0],vs[2],.065,'dark')
        _beam(b,f'Dome_Hip_{i}',vs[2],vs[4],.065,'dark')
    _box(b,'Dome_Rear_Cap',(0,d*.19,h*.80),(w*.43,d*.30,.18),'stone',.045)
    # Two sloped front shoulders frame the cutaway rather than closing it.
    for sign in (-1,1):
        _beam(b,f'Hex_Portal_Lower_{sign}',(sign*w*.36,-d*.25,h*.22),(sign*w*.42,-d*.25,h*.48),.13,'stone')
        _beam(b,f'Hex_Portal_Upper_{sign}',(sign*w*.42,-d*.25,h*.48),(sign*w*.27,-d*.25,h*.76),.13,'stone')
    _box(b,'Hex_Portal_Header',(0,-d*.25,h*.76),(w*.55,.23,.22),'stone',.035)


def _vault_shell(b):
    w,h,d=b.width,b.height,b.depth
    _box(b,'Vault_Back',(0,d*.34,h*.42),(w*.75,.42,h*.70),'stone',.08)
    for sign in (-1,1):
        _box(b,f'Vault_Armored_Side_{sign}',(sign*w*.35,0,h*.42),(.48,d*.74,h*.70),'stone',.08)
        _box(b,f'Vault_Front_Buttress_{sign}',(sign*w*.30,-d*.34,h*.43),(.50,.40,h*.73),'stone',.06)
    for i in range(3):
        _prism(b,f'Vault_Crown_{i}',_octagon(w*(.38-i*.06),d*(.38-i*.06)),h*(.77+i*.045),h*(.82+i*.045),'stone')


def _acoustic_shell(b):
    w,h,d=b.width,b.height,b.depth
    _box(b,'Sound_Rear',(0,d*.35,h*.43),(w*.78,.30,h*.70),'stone',.05)
    for sign in (-1,1):
        _box(b,f'Isolation_Cheek_{sign}',(sign*w*.36,.04*d,h*.42),(.40,d*.69,h*.69),'stone',.055)
    teeth=_count(b,7,5,3)
    for i in range(teeth):
        xx=-w*.36+(i+.5)*w*.72/teeth; dx=w*.70/teeth
        vs=[(xx-dx/2,-d*.34,h*.70),(xx+dx/2,-d*.34,h*.70),(xx,d*.38,h*.86),
            (xx-dx/2,d*.38,h*.70),(xx+dx/2,d*.38,h*.70)]
        b.mesh(f'Sawtooth_Roof_{i}',vs,[(0,1,2),(0,2,3),(1,4,2),(3,2,4),(0,3,4,1)],material='stone')
    fins=_count(b,9,6,3)
    for i in range(fins):
        xx=-w*.30+i*w*.60/max(1,fins-1)
        obj=_box(b,f'Angled_Acoustic_Fin_{i}',(xx,d*.29,h*.47),(.17,.35,h*.42),'dark',.02)
        obj.rotation_euler.z=.23 if i%2 else -.23


def _amphitheater_shell(b):
    w,h,d=b.width,b.height,b.depth
    _arc(b,'Seminar_Backwall',w*.34,w*.40,b.floor_z,h*.66,0,pi,_count(b,16,10,6),'stone',d/w)
    for i in range(3):
        _arc(b,f'Seminar_Seating_Tier_{i}',w*(.19+i*.055),w*(.24+i*.055),b.floor_z,b.floor_z+.26+i*.28,0,pi,_count(b,16,10,6),'stone',d/w)
        if b.lod<2:
            _arc(b,f'Tier_Copper_Edge_{i}',w*(.195+i*.055),w*(.205+i*.055),b.floor_z+.265+i*.28,b.floor_z+.29+i*.28,0,pi,_count(b,16,10,6),'copper',d/w)
    # Sloped side wings make the open-top forum read as a distinct pavilion.
    for sign in (-1,1):
        _wedge(b,f'Seminar_Side_Wing_{sign}',sign*w*.37-.17,sign*w*.37+.17,-d*.25,d*.30,b.floor_z,h*.32,h*.76)
    _box(b,'Seminar_Rear_Beam',(0,d*.35,h*.72),(w*.68,.28,.24),'stone',.035)


def _galley_shell(b):
    w,h,d=b.width,b.height,b.depth
    _box(b,'Galley_Service_Wall',(0,d*.35,h*.42),(w*.78,.30,h*.69),'stone',.055)
    for sign in (-1,1):
        _box(b,f'Galley_End_Pier_{sign}',(sign*w*.36,.02*d,h*.42),(.32,d*.70,h*.68),'stone',.05)
    _box(b,'Galley_Roof_Ribbon',(0,d*.27,h*.78),(w*.78,d*.23,.22),'stone',.045)
    # Cantilever extractor is a tapered closed hood with a real rear support.
    _wedge(b,'Extractor_Support',-w*.10,w*.10,d*.21,d*.33,h*.38,h*.78,h*.78,'dark')
    _wedge(b,'Extractor_Hood',-w*.24,w*.24,-d*.19,d*.24,h*.59,h*.65,h*.75,'stone')
    _box(b,'Extractor_Inlet',(0,-d*.02,h*.585),(w*.41,d*.29,.035),'dark',0)
    if b.lod<2:
        for i in range(6):
            _box(b,f'Extractor_Grille_{i}',(-w*.17+i*w*.068,-d*.02,h*.56),(.035,d*.25,.025),'copper',0)


def _observatory_shell(b):
    w,h,d=b.width,b.height,b.depth
    _wedge(b,'Cartographic_Rear_Prow',-w*.35,w*.35,d*.25,d*.39,b.floor_z,h*.63,h*.86)
    for sign in (-1,1):
        _wedge(b,f'Panoramic_Cheek_{sign}',sign*w*.36-.16,sign*w*.36+.16,-d*.34,d*.33,b.floor_z,h*.51,h*.83)
    _wedge(b,'Cantilever_Visor',-w*.43,w*.43,-d*.39,d*.36,h*.73,h*.76,h*.91)
    for sign in (-1,1):
        _beam(b,f'Visor_Copper_Stay_{sign}',(sign*w*.36,d*.25,h*.77),(sign*w*.39,-d*.33,h*.73),.045)
    _box(b,'Panoramic_Lintel',(0,-d*.36,h*.54),(w*.75,.16,.12),'dark',.02)


def _arena_shell(b):
    w,h,d=b.width,b.height,b.depth
    _box(b,'Clubhouse_Back',(0,d*.34,h*.39),(w*.80,.28,h*.61),'stone',.055)
    _wedge(b,'Arena_Sloped_Canopy',-w*.43,w*.43,-d*.29,d*.40,h*.67,h*.73,h*.88)
    for sign in (-1,1):
        _box(b,f'Arena_Pier_{sign}',(sign*w*.37,d*.06,h*.38),(.32,d*.61,h*.59),'stone',.05)
        _beam(b,f'Truss_Lower_{sign}',(sign*w*.36,-d*.31,h*.66),(sign*w*.36,d*.34,h*.66),.06,'dark')
        for j in range(_count(b,5,3,2)):
            yy=-d*.27+j*d*.55/max(1,_count(b,5,3,2)-1)
            _beam(b,f'Truss_Diagonal_{sign}_{j}',(sign*w*.36,yy,h*.66),(sign*w*.36,yy+d*.10,h*.78),.035)


def _backrooms_shell(b):
    w,h,d=b.width,b.height,b.depth
    _arc(b,'Forum_Perimeter',w*.33,w*.40,b.floor_z,h*.72,-pi/9,pi+pi/9,8,'stone',d/w)
    for i,a in enumerate((.13*pi,.37*pi,.63*pi,.87*pi)):
        xx=w*.34*cos(a); yy=d*.34*sin(a)
        obj=_box(b,f'Public_Portal_{i}_Monolith',(xx,yy,h*.43),(.44,.48,h*.62),'stone',.045)
        obj.rotation_euler.z=a-pi/2
    _arc(b,'Forum_Crown',w*.29,w*.42,h*.73,h*.82,-pi/9,pi+pi/9,8,'stone',d/w)
    _box(b,'Forum_Threshold',(0,-d*.30,b.floor_z+.08),(w*.60,.48,.14),'stone',.04)


SHELL_BUILDERS={
    'workshop':_workshop_shell,'commerce':_commerce_shell,'cinema':_cinema_shell,
    'research':_research_shell,'simulation':_simulation_shell,'vault':_vault_shell,
    'acoustic':_acoustic_shell,'amphitheater':_amphitheater_shell,'galley':_galley_shell,
    'observatory':_observatory_shell,'arena':_arena_shell,'backrooms':_backrooms_shell,
}


def _terrain(b, name, x, y, z, width, depth):
    n=_count(b,12,7,4);vs=[];fs=[]
    for j in range(n):
        for i in range(n):
            u=i/(n-1);v=j/(n-1)
            zz=z+.10+.28*sin(u*2*pi)*sin(v*pi)+.13*cos(v*3*pi+u*pi)
            vs.append((x+(u-.5)*width,y+(v-.5)*depth,zz))
    for j in range(n-1):
        for i in range(n-1):
            k=j*n+i;fs.append((k,k+1,k+1+n,k+n))
    return b.mesh(name,vs,fs,material='green')


def _work_core(b, family, hero):
    w,h,d=b.width,b.height,b.depth;f=b.floor_z
    if hero=='derived_GRAIN_02_restoration':
        # Purpose-specific optical restoration insert from the dedicated source prompt.
        _desk(b,'Restoration_Optical_Table',0,-d*.10,f,w*.42,d*.24,screen=False)
        _panel(b,'Tilted_Backlit_Restoration_Surface',(0,-d*.10,f+.91),(w*.35,d*.20,.055),'green',.20)
        for sign in (-1,1):
            _beam(b,f'Optical_Gantry_Column_{sign}',(sign*w*.25,d*.04,f),(sign*w*.25,d*.04,h*.63),.07,'dark')
            _beam(b,f'Optical_Gantry_Shoulder_{sign}',(sign*w*.25,d*.04,h*.63),(sign*w*.11,-d*.08,h*.59),.055,'copper')
            _beam(b,f'Optical_Gantry_Forearm_{sign}',(sign*w*.11,-d*.08,h*.59),(sign*w*.09,-d*.12,h*.47),.045,'dark')
            _cylinder(b,f'Optical_Calibration_Head_{sign}',(sign*w*.09,-d*.12,h*.45),.14,.18,'dark',12)
            _cylinder(b,f'Optical_Calibration_Lens_{sign}',(sign*w*.09,-d*.12,h*.43),.10,.025,'glass',12)
        if b.lod<2:
            for i in range(3):
                _box(b,f'Film_Negative_Tray_{i}',(-w*.15+i*w*.15,-d*.10,f+.97),(w*.10,d*.13,.018),'screen',.006)
        return
    if hero in ('native_VESPER_04','native_MOTH_07'):
        _desk(b,'Storyboard_Table',0,-d*.08,f,w*.38,d*.22,screen=False)
        for i in range(_count(b,5,3,2)):
            x=(i-(_count(b,5,3,2)-1)/2)*w*.08
            obj=_panel(b,f'Composition_Frame_{i}',(x,d*.05,f+1.25),(w*.065,.08,.55),'screen')
            obj.rotation_euler.z=.06*(i-2)
        if hero=='native_MOTH_07':
            for sign in (-1,1):
                b.cone(f'Motif_Light_{sign}',(sign*w*.22,-d*.06,f+1.7),.16,.08,.40,material='copper',vertices=8)
                _beam(b,f'Motif_Lamp_Stand_{sign}',(sign*w*.22,-d*.06,f),(sign*w*.22,-d*.06,f+1.5),.035,'dark')
        else:
            _beam(b,'Camera_Gantry',(0,d*.02,f+1.5),(0,d*.02,f+2.2),.07,'dark')
            _box(b,'Camera_Head',(0,-d*.03,f+2.18),(.38,.55,.28),'dark',.03)
        return
    if hero=='native_LATCH_03':
        for sign in (-1,1):
            _desk(b,f'Diff_Workbench_{sign}',sign*w*.16,-d*.04,f,w*.26,d*.15)
        _box(b,'Hardware_Test_Tray',(0,-d*.19,f+.36),(w*.18,d*.16,.20),'dark',.03)
        if b.lod<2:
            for i in range(3):_box(b,f'Test_Component_{i}',(-.22+i*.22,-d*.19,f+.51),(.12,.28,.10),'copper',.01)
        return
    if hero=='native_AL1C3_00':
        _desk(b,'Coauthor_Desk',0,-d*.08,f,w*.43,d*.18)
        for sign in (-1,1):
            _panel(b,f'Coauthor_Context_Wing_{sign}',(sign*w*.23,d*.02,f+1.25),(.48,.09,.65),'screen')
        _cylinder(b,'Shared_Method_Socket',(0,d*.04,f+1.03),.16,.24,'copper',8)
        return
    if hero=='native_INDEX_09':
        _desk(b,'Evidence_Comparison_Desk',0,-d*.12,f,w*.39,d*.17,screen=False)
        for sign in (-1,1):
            _panel(b,f'Citation_Record_{sign}',(sign*w*.11,-d*.13,f+.82),(w*.17,d*.13,.05),'screen',.18)
        _cylinder(b,'Index_Carousel',(0,d*.10,f+.6),w*.12,.25,'dark',8)
        for i in range(_count(b,8,5,3)):
            a=2*pi*i/_count(b,8,5,3)
            obj=_box(b,f'Index_Tab_{i}',(w*.115*cos(a),d*.10+w*.115*sin(a),f+.87),(.07,.28,.32),'copper',.01)
            obj.rotation_euler.z=a
        return
    if hero=='native_RAVEL_12':
        for sign in (-1,1):
            _desk(b,f'Competing_Explanation_{sign}',sign*w*.17,-d*.06,f,w*.25,d*.16,screen=False)
            b.sphere(f'Explanation_Core_{sign}',(sign*w*.17,-d*.06,f+1.18),.27,material='glass')
        _beam(b,'Comparison_Bridge',(-w*.17,-d*.06,f+.82),(w*.17,-d*.06,f+.82),.025)
        return
    if hero=='native_ECHO_19':
        _cylinder(b,'Presentation_Dais',(0,-d*.10,f+.13),w*.18,.26,'stone')
        _desk(b,'Presenter_Lectern',0,-d*.05,f+.26,w*.19,d*.13)
        for sign in (-1,1):
            _box(b,f'Audience_Response_Totem_{sign}',(sign*w*.24,-d*.04,f+.72),(.24,.32,1.44),'dark',.03)
            _panel(b,f'Response_Totem_Display_{sign}',(sign*w*.24,-d*.215,f+.92),(.16,.025,.38),'green')
        return
    if hero=='native_CHAR_67':
        _desk(b,'Editorial_Writing_Desk',0,-d*.10,f,w*.40,d*.17,screen=False)
        for i in range(_count(b,6,4,2)):
            _panel(b,f'Manuscript_Leaf_{i}',(-w*.18+i*w*.36/max(1,_count(b,6,4,2)-1),d*.04,f+1.15),(.32,.06,.55),'glass')
        return
    if hero=='native_CATGPT_00':
        _cylinder(b,'Silhouette_Dais',(0,-d*.04,f+.28),w*.19,.35,'dark',8)
        # Abstract cat motif is an authored prop, not an agent body or live presence.
        _prism(b,'Cat_Motif',[(-.55,-.18),(-.30,-.31),(.30,-.31),(.55,-.18),(.55,.18),(-.55,.18)],f+.5,f+1.0,'stone')
        for sign in (-1,1):
            b.cone(f'Cat_Motif_Ear_{sign}',(sign*.34,0,f+1.13),.22,0,.38,material='stone',vertices=3)
            _box(b,f'Cat_Motif_Eye_{sign}',(sign*.19,-.32,f+.82),(.11,.035,.045),'green',0)
        return
    if hero=='native_CLIPS_00':
        _desk(b,'Editorial_Splice_Bench',0,-d*.08,f,w*.52,d*.17)
        for sign in (-1,1):
            reel=_cylinder(b,f'Media_Reel_{sign}',(sign*w*.28,d*.11,f+1.0),.27,.12,'copper',12)
            reel.rotation_euler.x=pi/2
        _box(b,'Timeline_Screen',(0,d*.22,f+1.13),(w*.61,.08,h*.24),'screen',.025)
        if b.lod<2:
            for i in range(7):_box(b,f'Edit_Segment_{i}',(-w*.24+i*w*.08,d*.17,f+1.18),(.35,.015,.07),'green',0)
        return
    if family=='workshop':
        _desk(b,'Fabrication_Workbench',0,-d*.09,f,w*.40,d*.20,screen=False)
        b.torus('Overhead_Work_Ring',(0,-d*.05,h*.61),w*.17,.045,material='green')
        for sign in (-1,1):
            _beam(b,f'Ring_Suspension_{sign}',(sign*w*.12,-d*.05,h*.61),(sign*w*.12,d*.18,h*.78),.025,'dark')
        if b.lod<2:
            for i in range(4):_box(b,f'Workbench_Jig_{i}',(-w*.12+i*w*.08,-d*.07,f+.82),(.15,.30,.10),'copper',.015)
    elif family=='commerce':
        _desk(b,'Ledger_Review_Desk',0,-d*.05,f,w*.39,d*.18,screen=False)
        for i in range(3):
            _panel(b,f'Separate_Ledger_{i}',((i-1)*w*.14,d*.04,f+1.17),(w*.11,.12,.77),'screen')
            _box(b,f'Ledger_Divider_{i}',((i-1)*w*.14-w*.06,d*.04,f+1.15),(.045,.21,.88),'copper',.01)
    elif family=='cinema':
        _desk(b,'Timeline_Editing_Bench',0,-d*.13,f,w*.48,d*.18)
        _panel(b,'Timeline_Wall',(0,d*.23,f+h*.23),(w*.68,.08,h*.30),'screen')
        if b.lod<2:
            for i in range(7):_box(b,f'Timeline_Clip_{i}',(-w*.27+i*w*.085,d*.17,f+h*.26),(.43,.025,.07),'green',0)
    elif family=='research':
        _cylinder(b,'Evidence_Roundtable',(0,-d*.06,f+.47),w*.20,.18,'stone')
        _cylinder(b,'Evidence_Table_Stem',(0,-d*.06,f+.22),w*.08,.44,'dark',8)
        b.cone('Faceted_Archive_Core',(0,-d*.06,f+1.12),.44,0,.78,material='glass',vertices=6)
    elif family=='simulation':
        _box(b,'Terrain_Table_Base',(0,-d*.06,f+.34),(w*.49,d*.39,.34),'dark',.06)
        _terrain(b,'Terrain_Surface',0,-d*.06,f+.58,w*.44,d*.34)
    elif family=='acoustic':
        _desk(b,'Suspended_Mix_Desk',0,-d*.10,f,w*.42,d*.19)
        n=_count(b,19,11,5)
        for i in range(n):
            xx=-w*.25+i*w*.50/max(1,n-1);amp=.12+.20*(.5+.5*sin(i*1.7))
            _box(b,f'Waveform_Bar_{i}',(xx,d*.265,h*.51),(.045,.04,amp*2),'green',0)
    elif family=='amphitheater':
        _desk(b,'Argument_Lectern',0,-d*.13,f,w*.18,d*.14)
        for sign in (-1,1):
            _panel(b,f'Argument_Map_{sign}',(sign*w*.14,d*.20,h*.45),(w*.21,.12,h*.23),'screen')
    elif family=='galley':
        _box(b,'Prep_Island',(0,-d*.08,f+.40),(w*.43,d*.25,.80),'stone',.065)
        _box(b,'Prep_Surface',(0,-d*.08,f+.84),(w*.46,d*.28,.09),'dark',.035)
        for sign in (-1,1):
            _cylinder(b,f'Thermal_Bay_{sign}',(sign*w*.12,-d*.08,f+.91),.21,.045,'copper',12)
        _box(b,'Recipe_Tray',(0,-d*.18,f+.92),(w*.13,d*.08,.03),'screen',.01)
    elif family=='observatory':
        _cylinder(b,'Globe_Platform',(0,-d*.05,f+.40),w*.15,.26,'stone')
        _cylinder(b,'Globe_Pedestal',(0,-d*.05,f+.19),w*.07,.38,'dark',8)
        z=f+1.25;r=min(w,d)*.15
        b.sphere('Cartographic_Globe',(0,-d*.05,z),r*.71,material='glass')
        for i in range(2):
            obj=b.torus(f'Gimbal_Ring_{i}',(0,-d*.05,z),r*(1+i*.15),.035,material='copper')
            obj.rotation_euler.x=pi/2;obj.rotation_euler.y=i*pi/2
        _beam(b,'Globe_Axis',(0,-d*.05,z-r),(0,-d*.05,z+r),.025,'dark')
    elif family=='arena':
        _box(b,'Sunken_Pitch_Basin',(0,-d*.05,f+.18),(w*.49,d*.40,.25),'dark',.055)
        _box(b,'Telemetry_Pitch',(0,-d*.05,f+.32),(w*.44,d*.35,.025),'screen',0)
        for sign in (-1,1):
            _box(b,f'Touchline_{sign}',(sign*w*.21,-d*.05,f+.34),(.025,d*.34,.012),'green',0)
        _box(b,'Halfway_Line',(0,-d*.05,f+.34),(.025,d*.34,.012),'green',0)
        _panel(b,'Overhead_Scoreboard',(0,d*.25,h*.50),(w*.42,.13,h*.19),'screen')
    elif family=='backrooms':
        _cylinder(b,'Community_Table',(0,-d*.08,f+.62),w*.19,.15,'stone',12)
        _cylinder(b,'Community_Table_Base',(0,-d*.08,f+.30),w*.09,.60,'dark',8)
        for i in range(_count(b,7,5,3)):
            a=pi*(i+.5)/_count(b,7,5,3)
            _cylinder(b,f'Forum_Seat_{i}',(w*.25*cos(a),-d*.08+d*.25*sin(a),f+.24),.17,.48,'dark',6)
    elif family=='vault':
        _box(b,'Retained_Archive_Chest',(0,d*.12,f+.47),(w*.38,d*.23,.94),'dark',.04)


def _zones(b, groups, family, hero):
    w,h,d=b.width,b.height,b.depth;f=b.floor_z
    b.use_group(groups['Interior_Static'])
    zones={}
    for key in ('Work','Memory','Exchange','Stewardship','Resources'):
        zones[key]=b.group('Zone_'+key,parent=groups['Interior_Static'])
    b.use_group(zones['Work']);_work_core(b,family,hero)
    b.use_group(zones['Memory'])
    if family not in ('amphitheater','vault'):
        _racks(b,-w*.23,d*.25,f,w*.24,_count(b,3,2,1),min(h*.43,2.4))
    else:
        _box(b,'Memory_Drawer_Bank',(-w*.27,d*.10,f+.37),(w*.13,.50,.74),'dark',.03)
    b.use_group(zones['Stewardship'])
    _desk(b,'Steward_Review_Console',w*.26,-d*.13,f,w*.16,d*.12)
    # The fifth architectural zone is resources. A method cartridge remains an
    # additional retained-artifact feature in the memory zone, not a sixth claim.
    b.use_group(zones['Memory'])
    _cylinder(b,'Method_Cartridge_Socket',(-w*.25,d*.18,f+.85),.15,.12,'copper',8)
    b.use_group(zones['Resources'])
    _box(b,'Resource_Service_Cabinet',(w*.25,d*.18,f+.40),(w*.13,.55,.80),'dark',.035)
    for i in range(2):
        _cylinder(b,f'Resource_Capacity_Column_{i}',(w*.25+(i-.5)*.18,d*.18,f+.85),.065,.18,'copper',8)
    b.use_group(zones['Exchange'])
    _box(b,'Receipt_Inspection_Tray',(-w*.25,-d*.22,f+.31),(w*.15,d*.14,.62),'stone',.035)
    _box(b,'Receipt_Tray_Insert',(-w*.25,-d*.22,f+.65),(w*.12,d*.10,.025),'screen',0)
    # Floor markers describe five architectural functions, never workflow stage count.
    if b.lod==0:
        for i,name in enumerate(('WORK','MEMORY','EXCHANGE','STEWARD','RESOURCES')):
            b.label('Zone_Marker_'+name,name,(-w*.32+i*w*.16,-d*.34,f+.015),.095,rotation=(0,0,0),material='ink')


def _ports(b, groups):
    w,h,d=b.width,b.height,b.depth;f=b.floor_z
    b.use_group(groups['Shell_Exterior'])
    # Socket centers remain stable across all three independent LOD recipes.
    anchors={'IN':(-w*.45,-d*.08,h*.39),'OUT':(w*.45,-d*.08,h*.39),
             'ECON':(0,-d*.455,h*.13),'GOV':(0,d*.12,h*.915)}
    for key,(x,y,z) in anchors.items():
        b.use_group(b.root);b.anchor('Anchor_'+key,(x,y,z))
        b.use_group(groups['Shell_Exterior'])
        if key in ('IN','OUT'):
            sign=-1 if key=='IN' else 1
            _box(b,key+'_Mount',(x-sign*.12,y,z),(.24,.62,.80),'dark',.04)
            _box(b,key+'_Optic',(x-sign*.255,y-.015,z),(.035,.43,.57),'green',.025)
            # Physical outer frame is separate from the inner optical face.
            for zz in (-.35,.35):_box(b,f'{key}_Frame_{zz}',(x-sign*.28,y,z+zz),(.08,.64,.075),'copper',.01)
            if b.lod<2:
                _box(b,key+'_Rail',(x-sign*.04,y-.30,z-.44),(.30,.76,.07),'dark',.015)
                _box(b,key+'_Nameplate',(x-sign*.12,y-.33,z+.51),(.50,.055,.19),'dark',.015)
                b.label(key+'_Label',key,(x-sign*.12,y-.365,z+.51),.12,rotation=(pi/2,0,0),material='white')
        elif key=='ECON':
            _box(b,'ECON_Header',(x,y+.10,z),(.92,.30,.35),'dark',.035)
            for i in range(3):
                xx=(i-1)*.24
                _beam(b,f'ECON_Separated_Conduit_{i}',(xx,y+.22,z),(xx,y-.12,z-.10),.045,'copper')
            if b.lod<2:
                b.label('ECON_Label','ECON',(x,y-.061,z+.02),.13,rotation=(pi/2,0,0),material='white')
        else:
            _cylinder(b,'GOV_Crown_Base',(x,y,z-.12),.29,.18,'stone',8)
            b.cone('GOV_Optic',(x,y,z+.015),.22,.10,.19,material='green',vertices=8)
            if b.lod<2:
                for i in range(3):
                    a=i*2*pi/3
                    _cylinder(b,f'GOV_Lockout_Pin_{i}',(x+.25*cos(a),y+.25*sin(a),z),.035,.18,'copper',6)
                _box(b,'GOV_Nameplate',(x,y-.27,z-.14),(.40,.06,.14),'dark',.012)
                b.label('GOV_Label','GOV',(x,y-.306,z-.14),.10,rotation=(pi/2,0,0),material='white')
    b.use_group(groups['BlastShutter_Front'])
    # Retracted panels stay part of the exported movable assembly.
    for i in range(_count(b,5,3,1)):
        _box(b,f'Retracted_Shutter_Slat_{i}',(0,-d*.28,h*.71+i*.055),(w*.53,.075,.042),'dark',.008)


def _vault_door(b,groups):
    w,h,d=b.width,b.height,b.depth
    b.use_group(groups['BlastShutter_Front'])
    for sign in (-1,1):
        _box(b,f'Vault_Door_Leaf_{sign}',(sign*w*.115,-d*.325,h*.40),(w*.22,.24,h*.55),'dark',.045)
    front=-d*.325-.12
    _box(b,'Vault_Central_Lock_Plate',(0,front-.08,h*.44),(.65,.16,.67),'copper',.045)
    _box(b,'Vault_Lock_Body',(0,front-.185,h*.43),(.32,.05,.25),'dark',.025)
    obj=b.torus('Vault_Lock_Shackle',(0,front-.18,h*.47),.14,.027,material='copper')
    obj.rotation_euler.x=pi/2
    if b.lod==0:b.label('Vault_State_Marker','SEALED',(0,front-.21,h*.35),.09,rotation=(pi/2,0,0),material='ink')


def _launchpad(b,groups,asset):
    w,h,d=b.width,b.height,b.depth
    b.use_group(groups['Shell_Exterior'])
    _base(b,groups,'launchpad');f=b.floor_z
    _box(b,'Institution_Backbone',(0,d*.30,h*.43),(w*.80,d*.18,h*.73),'stone',.10)
    for sign in (-1,1):
        for side in (-1,1):
            _box(b,f'Institution_Wing_{sign}_Wall_{side}',(sign*w*.29+side*w*.115,d*.02,h*.35),(.30,d*.63,h*.58),'stone',.07)
        _box(b,f'Institution_Wing_{sign}_Roof',(sign*w*.29,d*.02,h*.65),(w*.25,d*.65,.26),'stone',.065)
        _portal(b,f'Twin_Dock_{sign}',sign*w*.28,-d*.32,f,w*.20,h*.42,.32)
        _box(b,f'Dock_Threshold_{sign}',(sign*w*.28,-d*.39,f+.10),(w*.22,d*.16,.18),'dark',.035)
    if asset=='launchpad_META_00':
        # A braided pair of structural arches, with no claimed corporate approval.
        for sign in (-1,1):
            obj=b.torus(f'Paired_Research_Arch_{sign}',(sign*w*.11,-d*.25,h*.69),w*.12,.12,material='stone')
            obj.rotation_euler.x=pi/2
        _box(b,'Shared_Research_Canopy',(0,d*.02,h*.76),(w*.67,d*.47,.30),'stone',.07)
    elif asset=='launchpad_ANTHROPIC_00':
        _wedge(b,'Stepped_Deliberation_Canopy',-w*.36,w*.36,-d*.25,d*.36,h*.63,h*.72,h*.86)
        for sign in (-1,1):
            _beam(b,f'Deliberation_Structural_Stay_{sign}',(sign*w*.22,-d*.24,h*.15),(sign*w*.08,-d*.24,h*.70),.18,'stone')
    else:
        for sign in (-1,1):
            _box(b,f'Dual_Studio_Tower_{sign}',(sign*w*.23,d*.14,h*.64),(w*.16,d*.29,h*.42),'stone',.07)
        _box(b,'Studio_Bridge',(0,d*.08,h*.76),(w*.55,d*.18,.28),'stone',.055)
    b.use_group(groups['Interior_Static'])
    # Five-zone shell remains architectural, not a corporate installation record.
    _zones(b,groups,'launchpad','')
    b.use_group('Zone_Work')
    _cylinder(b,'Institution_Exchange_Dais',(0,-d*.11,f+.24),w*.15,.40,'stone',12)
    if asset=='launchpad_META_00':
        for sign in (-1,1):_panel(b,f'Research_Context_Panel_{sign}',(sign*w*.10,-d*.10,f+1.2),(w*.15,.14,1.20),'screen')
    elif asset=='launchpad_ANTHROPIC_00':
        _desk(b,'Deliberation_Table',0,-d*.12,f,w*.28,d*.15,screen=False)
        for i in range(3):_panel(b,f'Review_Position_{i}',((i-1)*w*.08,-d*.07,f+1.1),(.36,.07,.48),'screen')
    else:
        _box(b,'Interactive_Stage',(0,-d*.12,f+.40),(w*.26,d*.18,.18),'dark',.045)
        _terrain(b,'Studio_Prototype_Stage',0,-d*.12,f+.53,w*.23,d*.15)


def build_family(b,spec):
    """Build one catalog architectural candidate. No external file is loaded."""
    asset=spec.get('asset_id',b.asset_id)
    if asset not in FAMILY_IDS and asset not in HERO_FAMILIES and asset not in DERIVED_FAMILIES and not asset.startswith('launchpad_'):
        raise ValueError('Unsupported architectural catalog identity: '+asset)
    b.use_group(b.root)
    groups={}
    for name in ('Shell_Exterior','Interior_Static','BlastShutter_Front','Core_Animated','Colliders_Raycast'):
        groups[name]=b.group(name,parent=b.root)
    if asset.startswith('launchpad_'):
        _launchpad(b,groups,asset)
    else:
        family=FAMILY_IDS.get(asset) or HERO_FAMILIES.get(asset) or DERIVED_FAMILIES[asset]
        _base(b,groups,family)
        b.use_group(groups['Shell_Exterior']);SHELL_BUILDERS[family](b)
        _zones(b,groups,family,asset if asset in HERO_FAMILIES or asset in DERIVED_FAMILIES else '')
    _ports(b,groups)
    if asset=='backroom_06_vault':_vault_door(b,groups)
    b.use_group(groups['Core_Animated'])
    # A distinct modeled cartridge insert is available for future motion, with no
    # autonomous animation and no represented state of an installed room.
    _cylinder(b,'Revision_Cartridge',(-b.width*.25,b.depth*.18,b.floor_z+.97),.10,.16,'copper',8)
    b.use_group(groups['Colliders_Raycast'])
    collider=_box(b,'Collider_Envelope',(0,0,b.height*.43),(b.width*.86,b.depth*.82,b.height*.86),'dark',0)
    collider.hide_render=True
    collider.display_type='WIRE'
    collider['spatial_role']='raycast-only'
    collider['exclude_from_visual_render']=True
    b.use_group(groups['Shell_Exterior'])
    if b.lod==0:
        text=asset.replace('backroom_','').replace('native_','').replace('launchpad_','').replace('_',' ').upper()
        _box(b,'Identity_Plate',(0,-b.depth*.419,b.height*.08),(min(b.width*.46,4.6),.06,.27),'dark',.025)
        b.label('Identity_Lettering',text,(0,-b.depth*.454,b.height*.071),.14,rotation=(pi/2,0,0),material='white')
    b.use_group(b.root)
    b.root['representation']='procedural-architectural-candidate'
    b.root['installed']=False
    b.root['catalog_asset_id']=asset
    b.root['workflow_stage_count_claim']=False
    return b.root

"""Build the editable schematic and vector sheets in Blender 4.3.2."""
from pathlib import Path
from math import pi, sin, cos
import argparse, csv, hashlib, html, json, sys
import bpy
from mathutils import Vector

parser=argparse.ArgumentParser()
parser.add_argument('--output',type=Path,default=Path(__file__).resolve().parent)
args=parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
out=args.output.resolve()
repo=Path(__file__).resolve().parents[3]
sid='backroom_10_observatory'
cat_path='web/assets/catalog-v1/catalog.json'
blue_path='authoring/blueprint-assets.v1.json'
asset=next(a for a in json.loads((repo/cat_path).read_text())['assets'] if a['sourceAssetId']==sid)
blue={r['blueprintId']:r for r in json.loads((repo/blue_path).read_text())['blueprints'] if r['blueprintId'] in ('CHALKMARK-65','FLYPOST-22')}
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
sc.unit_settings.system='METRIC'
sc.unit_settings.length_unit='METERS'
root=bpy.data.objects.new(asset['rootNode'],None)
sc.collection.objects.link(root)
materials={}
palette={'stone':'#b7b2a8','shadow':'#686862','copper':'#a97a60','dark':'#343d3b','glass':'#73938d','mint':'#4cffa9','paper':'#ded5c3','frost':'#b5c6bb','route':'#607d58','amber':'#d8ad7c','human':'#6e817d'}
def rgb(s):
    srgb=[int(s[i:i+2],16)/255 for i in (1,3,5)]
    return tuple(v/12.92 if v<.04045 else ((v+.055)/1.055)**2.4 for v in srgb)
for n,h in palette.items():
    m=bpy.data.materials.new(n)
    m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*rgb(h),1)
    m.diffuse_color=(*rgb(h),1)
    p.inputs['Roughness'].default_value=.59
    if n=='copper':p.inputs['Metallic'].default_value=.83
    if n=='glass':
        p.inputs['Transmission Weight'].default_value=.66
        p.inputs['Roughness'].default_value=.22
    if n=='mint':
        p.inputs['Emission Color'].default_value=(*rgb(h),1)
        p.inputs['Emission Strength'].default_value=.75
    materials[n]=m
def tag(o,n,m,group):
    o.name=n
    o.parent=root
    o['schematic_group']=group
    o.data.materials.append(materials[m])
    return o
def block(n,p,d,m,group='work',rotation=None):
    bpy.ops.mesh.primitive_cube_add(size=1,location=p)
    o=bpy.context.object
    o.dimensions=d
    if rotation is not None:o.rotation_euler=rotation
    return tag(o,n,m,group)
def cylinder(n,p,r,h,m,group='work',rotation=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=20,radius=r,depth=h,location=p)
    o=bpy.context.object
    if rotation is not None:o.rotation_euler=rotation
    return tag(o,n,m,group)
def sphere(n,p,r,m,group='work'):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24,ring_count=12,radius=r,location=p)
    return tag(bpy.context.object,n,m,group)
def beam(n,a,b,r,m,group='work'):
    a,b=Vector(a),Vector(b)
    q=(b-a).to_track_quat('Z','Y').to_euler()
    return cylinder(n,(a+b)/2,r,(b-a).length,m,group,q)
def sloped(n,x0,x1,y0,y1,z0,z1,t,m,group):
    v=[(x0,y0,z0),(x1,y0,z0),(x1,y1,z1),(x0,y1,z1),(x0,y0,z0+t),(x1,y0,z0+t),(x1,y1,z1+t),(x0,y1,z1+t)]
    mesh=bpy.data.meshes.new(n+' mesh')
    mesh.from_pydata(v,[],[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)])
    mesh.update()
    o=bpy.data.objects.new(n,mesh)
    sc.collection.objects.link(o)
    return tag(o,n,m,group)
# Envelope exactly 8.60 by 5.80 by 7.40; floor and roof overall bounds.
block('Foundation / concrete sill',(0,0,.20),(8.60,7.40,.40),'stone','base')
block('Plan floor',(0,0,.43),(8.22,7.04,.06),'paper','base')
block('Rear stepped memory wall',(0,3.38,1.92),(7.8,.34,2.92),'stone','back')
for s in [-1,1]:
    block('Observatory shear cheek '+str(s),(s*3.74,.60,1.85),(.32,4.35,2.80),'stone','side'+str(s))
    block('Rear machined visor support '+str(s),(s*3.56,2.83,2.75),(.40,.62,4.58),'shadow','back')
    sloped('Cantilever visor wing '+str(s),-4.12 if s<0 else .76,-.76 if s<0 else 4.12,-3.64,3.53,4.08,5.58,.22,'stone','roof')
    beam('Copper tension stay '+str(s),(s*3.53,2.83,4.82),(s*3.76,-3.2,4.08),.042,'copper','roof')
    beam('Shielded mint practical '+str(s),(s*2.38,-2.5,4.22),(s*2.38,1.50,5.07),.035,'mint','roof')
sloped('Centre front visor bridge',-.76,.76,-3.64,-.18,4.08,4.82,.22,'stone','roof')
sloped('Centre aft visor bridge',-.76,.76,1.98,3.53,5.26,5.58,.22,'stone','roof')
# Panoramic glass rises from front sill to a rear-shifted lintel.
for i in range(6):
    bay=7.22/6
    x=-3.61+i*bay
    mesh=bpy.data.meshes.new('Panorama')
    mesh.from_pydata([(x,-3.25,1.00),(x+bay,-3.25,1.00),(x+bay,-2.63,3.92),(x,-2.63,3.92)],[],[(0,1,2,3)])
    o=bpy.data.objects.new('Raked glazing bay '+str(i+1),mesh)
    sc.collection.objects.link(o);tag(o,o.name,'glass','glazing')
    beam('Glazing copper mullion '+str(i),(x,-3.27,.97),(x,-2.63,3.97),.026,'copper','glazing')
beam('Glazing copper mullion end',(3.61,-3.27,.97),(3.61,-2.63,3.97),.026,'copper','glazing')
block('Panoramic sill',(0,-3.23,.88),(7.53,.28,.20),'stone','glazing')
# Cartographic gimbal, mechanical articulation drawn as two separate axes.
g=(0,-.15,1.94)
cylinder('Central plinth',(0,-.15,.55),.86,.18,'stone')
cylinder('Globe spindle',(0,-.15,1.03),.16,.95,'dark')
sphere('Cartographic globe',g,.72,'glass')
for i,rot in enumerate([(pi/2,0,0),(0,pi/2,0)]):
    bpy.ops.mesh.primitive_torus_add(major_segments=40,minor_segments=6,location=g,rotation=rot,major_radius=.82+i*.12,minor_radius=.027)
    tag(bpy.context.object,'Copper gimbal axis '+str(i+1),'copper','work')
for z in (1.62,1.94,2.26):
    rad=(.727**2-(z-1.94)**2)**.5
    for i in range(24):
        a,b=2*pi*i/24,2*pi*(i+1)/24
        beam('Globe latitude',(rad*cos(a),-.15+rad*sin(a),z),(rad*cos(b),-.15+rad*sin(b),z),.008,'frost')
def desk(n,x):
    block(n+' cast support',(x,.91,.79),(1.65,.48,.68),'stone')
    block(n+' demarcated worktop',(x,.91,1.17),(1.83,.79,.11),'dark')
    block(n+' copper edge',(x,.507,1.185),(1.84,.025,.033),'copper')
desk('CHALKMARK route desk',-2.40)
desk('FLYPOST dated map desk',2.40)
# Route edition and vertically separated path comparisons.
block('CHALKMARK playable route edition',(-2.54,.84,1.239),(1.28,.56,.024),'paper')
for dy,m in ((-.09,'route'),(.07,'mint')):
    pp=[(-3.04,.82+dy,1.266),(-2.79,.75+dy,1.266),(-2.55,.96+dy,1.266),(-2.11,.83+dy,1.266)]
    for a,b in zip(pp,pp[1:]):beam('Separate access comparison trace',a,b,.010,m)
    for a in pp:cylinder('Route checkpoint',a,.031,.014,m)
block('CHALKMARK closed spoiler key drawer',(-1.75,.50,.98),(.40,.13,.13),'copper')
block('CHALKMARK spoiler latch',(-1.75,.414,.98),(.075,.019,.025),'dark')
# Venue map, dated corrections in physically separate rack, private notes behind baffle.
block('FLYPOST dated public venue map',(2.23,.84,1.239),(1.10,.56,.024),'paper')
for j,(dx,dy) in enumerate(((-.38,-.12),(-.19,.11),(.13,.07),(.35,-.10))):
    cylinder('Venue pin '+str(j+1),(2.23+dx,.84+dy,1.27),.052,.042,('route','copper','dark','mint')[j])
for j in range(3):
    block('FLYPOST dated correction ledger tab '+str(j+1),(1.73+j*.18,1.22,1.31),(.13,.035,.17),'amber')
block('FLYPOST privacy baffle',(2.82,.89,1.39),(.04,.62,.41),'shadow')
block('FLYPOST private notes tray',(3.04,.89,1.25),( .33,.32,.026),'copper')
for i in range(4):
    block('Memory file drawer '+str(i),( -.64+i*.42,3.04,1.40),(.36,.12,.20),'copper')
    block('Memory drawer pull '+str(i),(-.64+i*.42,2.963,1.40),(.10,.018,.023),'dark')
block('Resources cabinet',(-2.42,2.99,1.02),(1.84,.41,1.12),'shadow')
block('Stewardship console',(2.42,2.99,1.10),(1.84,.41,1.28),'shadow')
block('Review evidence strip',(2.42,2.77,1.44),(1.14,.045,.34),'paper')
# Two schematic occupants establish eye-lines, not actual assignments.
for i,(x,y,s) in enumerate([(-2.35,.10,-1),(2.35,.10,1)]):
    cylinder('Scale figure torso '+str(i),(x,y,1.31),.115,.45,'human','figure')
    sphere('Scale figure head '+str(i),(x,y,1.71),.095,'human','figure')
    for k in [-1,1]:
        beam('Scale figure leg',(x+k*.075,y,1.13),(x+k*.075,y-.04,.46),.046,'human','figure')
        beam('Scale figure arm',(x+k*.12,y,1.46),(x+k*.13,y+.17,1.17),.035,'human','figure')
# Frames on port empties are inherited; indicators do not claim physical hardware approval.
for port in asset['anchors']:
    x,y,z=port['position']
    o=bpy.data.objects.new(port['name'],None)
    sc.collection.objects.link(o)
    o.parent=root
    o.location=(x,-z,y)
    o.rotation_mode='QUATERNION'
    o.rotation_quaternion=(1,0,0,0)
    o.empty_display_type='ARROWS';o.empty_display_size=.25
    o['role']=port['name'].split('_')[-1]
    if o['role']=='GOV':
        block('GOV saddle cap',(0,-z,y-.16),(.42,.35,.10),'copper','port')
    else:
        block('Port edge index '+o['role'],(x,-z,y),(.20,.17,.12),'mint','port')
bpy.context.view_layer.update()

# SVG generated from mesh vertices, with local CAD-style dimensions and labels.
SHEETS={
'front':((0,-1,0),None,('8.60 m WIDTH','5.80 m HEIGHT'),'Raked panoramic glazing and copper mullion grid.'),
'rear':((0,1,0),None,('8.60 m WIDTH','5.80 m HEIGHT'),'Rear supports carry the cantilever and frame the service crown.'),
'side':((1,0,0),None,('7.40 m DEPTH','5.80 m HEIGHT'),'Sectionally distinct rake: visor above glazing, hard support aft.'),
'top':((0,0,1),None,('8.60 m WIDTH','7.40 m DEPTH'),'Measured envelope, twin visor wings and independent GOV pocket.'),
'isometric':((10,-15,9),None,('8.60 W × 5.80 H × 7.40 D m',''),'Cantilevered concrete, natural copper, mint only where a practical lives.'),
'occupied-cutaway':((10,-14,15),{'roof','glazing','side1'},('8.60 W × 5.80 H × 7.40 D m',''),'Roof, glazing and near cheek omitted for inspection; no production clipping.'),
'gov-detail':((6,-9,12),{'glazing','figure'},('1.52 m POCKET WIDTH','2.16 m POCKET DEPTH'),'Retained GOV frame sits inside a clear upward reveal; visor remains split.'),
'workstations-detail':((0,-10,14),{'roof','glazing','side1','side-1','back','figure'},('SEPARATE WORK SURFACES',''),'Route edition + closed key (left); venue pins + correction rack + privacy baffle (right).')
}
def viz(name,info):
    camera,hidden,dims,caption=info
    v=Vector(camera).normalized()
    u=(Vector((0,1,0)) if abs(v.z)>.999 else Vector((0,0,1))).cross(v).normalized()
    w=v.cross(u).normalized()
    target=Vector((0,.888,5.25) if name=='gov-detail' else (0,.85,1.18) if name=='workstations-detail' else (0,0,2.65) if name=='isometric' else (0,0,1.75) if name=='occupied-cutaway' else (0,0,2.9))
    scale=120 if name=='gov-detail' else (100 if name=='workstations-detail' else 48 if name=='isometric' else 53 if name=='occupied-cutaway' else 61)
    clip={'gov-detail':(2.65,4.27),'workstations-detail':(5,1.35)}.get(name)
    def proj(p):p=Vector(p)-target;return 460+u.dot(p)*scale,340-w.dot(p)*scale
    faces=[]
    for o in sc.objects:
        if o.type!='MESH' or (hidden and o['schematic_group'] in hidden):continue
        if clip:
            if name=='gov-detail' and o['schematic_group'] not in ('roof','port','back'):
                continue
            if name=='workstations-detail' and not(o.name.startswith(('CHALKMARK','FLYPOST','Venue','Route checkpoint','Separate access'))):
                continue
        if name in ('front','rear','side','top','isometric','gov-detail') and o.name.startswith('Shielded mint practical'):continue
        material=o.active_material.name
        for f in o.data.polygons:
            pp=[o.matrix_world @ o.data.vertices[i].co for i in f.vertices]
            mid=sum(pp,Vector())/len(pp)
            if clip and name=='gov-detail' and max(p.z for p in pp)<clip[1]:continue
            color=palette[material]
            if material not in ('mint','paper','glass'):
                normal=(pp[1]-pp[0]).cross(pp[2]-pp[0])
                if normal.length:
                    mult=.80+.20*max(0,normal.normalized().dot(Vector((-.4,-.25,.87))))
                    color='#'+''.join(f'{round(int(color[k:k+2],16)*mult):02x}' for k in (1,3,5))
            area=sum((pp[(i+1)%len(pp)]-pp[i]).cross(pp[(i+2)%len(pp)]-pp[i]).dot(v) for i in range(len(pp)))
            if area< -1e-8 and material!='glass':continue
            coords=' '.join(f'{x:.1f},{y:.1f}' for x,y in map(proj,pp))
            stroke='none' if material not in ('glass',) and len(f.vertices)<5 else '#283332'
            faces.append(((-100 if o['schematic_group']=='base' else -40 if name=='occupied-cutaway' and o['schematic_group']=='back' else 0)+v.dot(mid),f'<polygon points="{coords}" fill="{color}" stroke="{stroke}" stroke-width=".65" />'))
    title=name.replace('-',' ').upper()
    body=''.join(x[1] for x in sorted(faces,key=lambda x:x[0]))
    label=''
    if name=='occupied-cutaway':
        label='<text x="110" y="620">01 CHALKMARK / routes</text><text x="354" y="620">02 Shared gimbal</text><text x="584" y="620">03 FLYPOST / venues</text>'
    if name=='gov-detail':
        a=proj((0,.8880000114440918,5.307000160217285))
        label=f'<circle cx="{a[0]}" cy="{a[1]}" r="9" fill="none" stroke="#4cffa9" stroke-width="2"/><path d="M{a[0]+10} {a[1]} H660 V265" stroke="#4cffa9" fill="none"/><text x="665" y="262">GOV · retained frame</text>'
    if name=='workstations-detail':
        label='<text x="110" y="620">01 Playable + step-free route / spoiler drawer</text><text x="545" y="620">02 Venue + correction / private notes</text>'
    if name in ('front','rear','side','top'):
        # Orthographic projected overall dimensions, based on exact model envelope.
        xp= (8.6 if name!='side' else 7.4)/2*scale
        yp= (7.4 if name=='top' else 5.8)/2*scale
        ydim=340+yp+22
        dim=f'<path d="M{460-xp} {ydim-7} v14 M{460+xp} {ydim-7} v14 M{460-xp} {ydim} H{460+xp} M{460+xp+24} {340-yp} v{2*yp} m-7 0 h14 m-14 {-2*yp} h14" fill="none" stroke="#87928e"/><text x="460" y="{ydim+19}" text-anchor="middle">{dims[0]}</text><text x="{460+xp+38}" y="340" transform="rotate(90 {460+xp+38} 340)" text-anchor="middle">{dims[1]}</text>'
    else:dim=f'<text x="460" y="648" text-anchor="middle">{dims[0]}{(" / "+dims[1]) if dims[1] else ""}</text>'
    svg=f'''<svg xmlns="http://www.w3.org/2000/svg" width="920" height="700" viewBox="0 0 920 700" role="img" aria-label="{title} Observatory schematic">
    <defs><clipPath id="frame"><rect x="38" y="90" width="844" height="506"/></clipPath></defs>
    <rect width="920" height="700" fill="#161e1d"/><rect x="38" y="90" width="844" height="506" fill="#202a28" stroke="#41504c"/>
    <g clip-path="url(#frame)">{body}</g>
    <g font-family="DejaVu Sans, sans-serif" fill="#e5e8df" font-size="13">{label}{dim}
    <text x="39" y="35" font-size="23" font-weight="bold">10 / OBSERVATORY</text>
    <text x="882" y="35" text-anchor="end" fill="#4cffa9">{title}</text>
    <text x="39" y="67" fill="#b8c2be">{html.escape(caption)}</text>
    <text x="39" y="681" fill="#b8c2be">SPAWN / FAMILY SCHEMATIC · REPLACEMENT PROPOSAL · METRES · NOT FOR CONSTRUCTION</text></g></svg>'''
    (out/'views'/f'{name}.svg').write_text(svg+'\n')
(out/'views').mkdir(parents=True,exist_ok=True)
for name,info in SHEETS.items():
    viz(name,info)
# Give the editable file a deliberate opening view and compact, exact model settings.
sc.render.engine='BLENDER_WORKBENCH'
sc.display.shading.light='STUDIO';sc.display.shading.color_type='MATERIAL'
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.region_3d.view_distance=15.3
            area.spaces.active.region_3d.view_location=(0,0,2)
            area.spaces.active.region_3d.view_rotation=Vector((10,-15,9)).to_track_quat('Z','Y')
sc['publication']='Unapproved replacement proposal; not production or installed.'
bpy.ops.wm.save_as_mainfile(filepath=str(out/'observatory-schematic.blend'),compress=True)

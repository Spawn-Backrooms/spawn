"""Editable Arena replacement geometry; Blender 4.3.2 or Python 3 (SVG)."""
import html,json,math,sys
from pathlib import Path
HERE=Path(__file__).resolve().parents[1]
PALETTE={'stone':'#b9b2a6','veil':'#e0d7c8','carbon':'#252e2b','mint':'#4CFFA9',
         'copper':'#a46e54','pitch':'#162b26','screen':'#305647','paper':'#eee6d8',
         'personA':'#516979','personB':'#8f564b','cut':'#9c7762'}
FACES=((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7))
objects=[]
def box(name,at,dim,mat,group='work',fall=0):
    x,y,z=at; w,d,h=(i/2 for i in dim)
    points=[(x+i*w,y+j*d,z+k*h+(fall if j==1 else 0)) for k in (-1,1)
            for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))]
    objects.append((name,points,mat,group))
def beam(name,a,b,width,mat,group='work'):
    dx=b[0]-a[0];dy=b[1]-a[1]; l=math.hypot(dx,dy); s=width/2
    ox,oy=((-dy/l*s,dx/l*s) if l>1e-6 else (s,0))
    points=[(p[0]+sx*ox,p[1]+sx*oy+(sy*s if l<1e-6 else 0),p[2]+sz*s)
            for sz in (-1,1) for p,sx,sy in ((a,-1,-1),(b,-1,1),(b,1,1),(a,1,-1))]
    objects.append((name,points,mat,group))
def staff(name,x,y,suit,seat=False):
    h=1.33 if seat else 1.72
    box(name+'_torso',(x,y,h-.52),(.32,.21,.51),suit,'people')
    box(name+'_head',(x,y,h-.13),(.2,.19,.24),'veil','people')
    for i in (-1,1):
        box(name+'_leg_'+str(i),(x+.09*i,y,h-.96 if seat else .46),(.13,.15,.32 if seat else .68),'carbon','people')
        box(name+'_shoe_'+str(i),(x+.09*i,y-.055,.31),(.13,.25,.11),'carbon','people')
box('Continuous_plinth',(0,0,.12),(9.6,7.2,.24),'stone','shell')
box('Rear_service_spine',(0,3.43,1.88),(8.9,.28,3.25),'stone','back')
for i in (-1,1):
    box('Rear_service_hatch_'+str(i),(i*2.44,3.577,1.22),(1.22,.02,1.85),'carbon','back')
    box('Rear_service_hatch_pull_'+str(i),(i*2.10,3.5875,1.28),(.035,.025,.21),'copper','back')
for i in (-1,1):
    s='west' if i<0 else 'east'
    box(s+'_raked_pier',(i*4.48,2.73,2.17),(.47,.56,3.86),'stone','structure')
    box(s+'_canopy_plate',(i*3.05,.34,4.03),(3.5,6.05,.18),'veil','roof',fall=.56)
    box(s+'_roof_edge_fascia',(i*4.61,.34,3.93),(.2,6.05,.33),'carbon','roof',fall=.56)
    beam(s+'_truss_lower',(i*3.85,-2.68,3.68),(i*3.85,3.21,3.8),.12,'copper','roof')
    for j in range(5):
        a=-2.7+j*1.11
        beam(s+'_truss_diagonal_'+str(j),(i*3.85,a,3.66),(i*3.85,a+1.01,3.86+(a+1.01+2.7)*.074),.085,'copper','roof')
    box(s+'_lintel_marker',(i*3.45,-2.70,3.80),(1.22,.05,.035),'mint','roof')
for x in (-2.7,0,2.7):
    box('Rear_roof_tie_'+str(x),(x,2.96,4.42),(.14,.37,.25),'carbon','roof')
box('Separated_rear_roof_spine',(0,3.03,4.865),(2.54,.56,.27),'veil','roof')
box('Telemetry_well_bottom',(0,-.37,.37),(4.28,2.38,.26),'carbon')
box('Telemetry_inset_screen',(0,-.37,.53),(4.02,2.12,.03),'pitch')
for i in (-1,1):
    box('Telemetry_long_rim_'+str(i),(0,-.37+i*1.155,.65),(4.28,.15,.27),'copper')
    box('Telemetry_end_rim_'+str(i),(i*2.07,-.37,.65),(.14,2.17,.27),'copper')
    box('Touchline_'+str(i),(0,-.37+i*.86,.553),(3.64,.02,.008),'mint')
    box('GoalBoundary_'+str(i),(i*1.80,-.37,.553),(.02,1.72,.008),'mint')
    box('GoalArea_'+str(i),(i*1.55,-.37,.553),(.014,.63,.009),'mint')
box('Halfway_line',(0,-.37,.553),(.018,1.72,.008),'mint')
for i,(x,y) in enumerate(((-1.3,-.1),(-.81,-.79),(-.53,.22),(.32,-.34),(.98,.12),(1.2,-.52))):
    box('Telemetry_marker_'+str(i),(x,y,.577),(.09,.09,.05),'paper' if i<3 else 'mint')
box('Replay_review_display',(0,2.68,2.64),(3.14,.18,1.27),'carbon')
box('Replay_display_face',(0,2.575,2.64),(2.91,.028,1.06),'screen')
for i in range(8):
    box('Replay_cue_'+str(i),(-1.2+i*.34,2.553,2.26),(.18,.012,.052),'mint' if i in (2,5,7) else 'paper')
for i in range(3):
    box('Replay_frame_'+str(i),(-.92+i*.92,2.552,2.77),(.78,.012,.64),'carbon')
    box('Replay_motion_'+str(i),(-1.02+i*.99,2.541,2.78),(.18,.01,.37),'mint')
def desk(name,x,y,w,d=.88):
    box(name+'_deck',(x,y,1.06),(w,d,.12),'copper')
    for i in (-1,1): box(name+'_support_'+str(i),(x+i*(w/2-.16),y,.63),(.19,d*.74,.70),'carbon')
def terminal(name,x,y,z,w=.58):
    box(name+'_body',(x,y,z),(w,.08,.42),'carbon')
    box(name+'_screen',(x,y-.05,z),(w*.86,.018,.32),'screen')
    for i in range(3):
        box(name+'_indicator_'+str(i),(x-w*.28+i*w*.26,y-.065,z-.10),(w*.10,.01,.023),'mint')
desk('Roundbell_timecode_bench',-2.70,1.83,2.08)
terminal('Roundbell_timestamp_console',-3.16,2.06,1.36)
terminal('Roundbell_reflection_console',-2.14,2.06,1.36)
box('Roundbell_attendance_slate',(-2.73,1.57,1.145),(.42,.26,.04),'paper')
desk('Sightline_atlas_bench',2.22,1.87,1.75)
box('Sightline_redacted_map',(1.85,1.70,1.16),(.60,.50,.08),'pitch')
for i in range(6):
    box('Sightline_row_'+str(i),(1.75+i*.065,1.68,1.208),(.021,.38,.012),'mint')
terminal('Sightline_obstruction_comparison',2.65,2.09,1.36,.62)
box('Steward_private_wing_west',(2.94,-1.0,1.53),(.13,1.79,2.38),'stone','private')
box('Steward_private_wing_front',(3.64,-2.13,1.53),(1.39,.13,2.38),'veil','private')
desk('Ticket_holder_private_review',3.85,-1.22,1.09,.71)
terminal('Ticket_holder_packet',3.86,-.98,1.35,.65)
box('Ticket_holder_archive_slot',(4.23,-1.46,1.15),(.24,.29,.06),'carbon')
for x,n in ((-3.80,'memory'),(3.80,'resources')):
    box(n+'_lockers',(x,2.96,1.23),(1.04,.42,1.75),'carbon')
    for z in (.70,1.08,1.46,1.84):
        box(n+'_drawer_grip_'+str(z),(x,2.72,z),(.5,.07,.055),'copper')
ports=json.loads((HERE/'requirements.json').read_text())['portFrames']
for p in ports:
    x,z,dy=p['position']
    y=-dy
    k=p['name']
    if k=='Anchor_GOV':
        box(k+'_spine_support',(x,y+1.08,z-.04),(.17,2.20,.13),'carbon','roof')
    else:
        box(k+'_mount',(x,y,(.24+z)/2),(.14,.13,z-.24),'carbon','port')
    box(k+'_face',(x,y,z),(.32,.21,.30),'copper','port')
    box(k+'_indicator',(x,y-.114,z),(.18,.017,.045),'mint','port')
staff('Athlete',-2.91,1.08,'personA')
staff('Coach',-.94,1.68,'personB')
staff('Venue_mapper',2.22,1.07,'personA')
staff('Ticket_holder',3.90,-1.77,'personB',True)
box('Ticket_holder_seat',(3.90,-1.81,.54),(.40,.42,.35),'carbon','people')
def dot(a,b): return sum(x*y for x,y in zip(a,b))
def unit(a):
    n=math.sqrt(dot(a,a)); return tuple(i/n for i in a)
def cross(a,b): return (a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])
def sub(a,b): return tuple(x-y for x,y in zip(a,b))
def shade(hex_,factor):
    return '#'+''.join(f'{min(255,int(int(hex_[i:i+2],16)*factor)):02x}' for i in (1,3,5))
def tx(x,y,t,size=18,color='#c5ccc2',weight=400,font='sans-serif'):
    return f'<text x="{x}" y="{y}" fill="{color}" font-family="{font}" font-size="{size}" font-weight="{weight}">{html.escape(t)}</text>'
def sheet(kind,title,v,right,scale,cx,cy,selection,notes,marks=(),dimension=''):
    v=unit(v); up=unit(cross(v,right))
    def proj(p): return cx+scale*dot(right,p),cy-scale*dot(up,p)
    body=['<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1000" viewBox="0 0 1400 1000">']
    body+=['<rect width="1400" height="1000" fill="#101915"/>',
           '<rect x="47" y="142" width="963" height="746" fill="#16211c" stroke="#303e35"/>',
           '<rect x="1032" y="142" width="320" height="746" fill="#131e18" stroke="#303e35"/>']
    for x in range(67,1009,45): body.append(f'<path d="M{x} 144V888" stroke="#253128" opacity=".58"/>')
    for y in range(161,886,45): body.append(f'<path d="M48 {y}H1010" stroke="#253128" opacity=".58"/>')
    body += [tx(48,53,'SPAWN / OBSERVATORY   [ FAMILY DESIGN PACKET ]',20,'#4CFFA9',600,'monospace'),
             tx(43,115,title,48,'#f0e8db',600),
             tx(1166,53,'ARENA / '+kind.upper(),19,'#a9b8aa',500,'monospace')]
    faces=[]
    for name,p,m,g in objects:
        if not selection(name,g) or (name.startswith("Rear_service_hatch") and v[1]<-.02): continue
        for f in FACES:
            verts=[p[i] for i in f]
            n=unit(cross(sub(verts[1],verts[0]),sub(verts[2],verts[0]))) if dot(cross(sub(verts[1],verts[0]),sub(verts[2],verts[0])),cross(sub(verts[1],verts[0]),sub(verts[2],verts[0])))>1e-14 else (0,0,0)
            if dot(n,v)<1e-7: continue
            depth=sum(dot(x,v) for x in verts)/len(verts)
            if name=='Continuous_plinth': depth-=100
            if name.startswith(('Touchline','GoalBoundary','GoalArea','Halfway_line','Telemetry_marker')) and v[2]>.2: depth+=10
            faces.append((depth,verts,m,n))
    for _,pts,m,n in sorted(faces,key=lambda x:x[0]):
        factor=1. if m=='mint' else .74+.26*max(0,dot(n,unit((-.35,-.45,.9))))
        polygon=' '.join(f'{x:.2f},{y:.2f}' for x,y in map(proj,pts))
        body.append(f'<polygon points="{polygon}" fill="{shade(PALETTE[m],factor)}" stroke="#17221c" stroke-opacity=".7" stroke-width=".6"/>')
    for i,coord in enumerate(marks):
        x,y=proj(coord)
        body += [f'<circle cx="{x:.1f}" cy="{y:.1f}" r="14" fill="#101915" stroke="#4CFFA9" stroke-width="2"/>',
                 tx(round(x)-5,round(y)+6,str(i+1),17,'#4CFFA9',650,'monospace')]
    if dimension:
        span=7.2 if kind=='side' else 9.6
        left=cx-span*scale/2; right_edge=cx+span*scale/2
        if kind in ('front','rear','side','top'):
            vertical=7.2 if kind=='top' else 5.
            bottom=cy+7.2*scale/2 if kind=='top' else cy
            high=bottom-vertical*scale
            xline=left-35
            vertical_label=('7.20 m Y' if kind=='top' else '5.00 m Z')
            body += [f'<path d="M{xline} {bottom:.1f}V{high:.1f} M{xline-8} {bottom:.1f}H{xline+8} M{xline-8} {high:.1f}H{xline+8}" fill="none" stroke="#a0bcaa"/>',
                     f'<g transform="rotate(-90 {xline-10:.1f} {(high+bottom)/2:.1f})">'+tx(xline-10,(high+bottom)/2,vertical_label,15,'#d2e2d2',600,'monospace')+'</g>']
            body += [f'<path d="M{left:.1f} 801H{right_edge:.1f} M{left:.1f} 793V811 M{right_edge:.1f} 793V811" fill="none" stroke="#a0bcaa"/>']
        body.extend([tx(218,856,dimension,17,'#d2e2d2',650,'monospace')])
    body.append(tx(1052,183,'DRAWING NOTES',18,'#4CFFA9',650,'monospace'))
    import textwrap
    yy=228
    for label,paragraph in notes:
        body.append(tx(1052,yy,label,19,'#f0e8db',650));yy+=31
        for line in textwrap.wrap(paragraph,width=32): body.append(tx(1052,yy,line,17));yy+=25
        yy+=26
    body += ['<path d="M48 926H1350" stroke="#354539"/>',tx(50,965,'A-11   /   PROPOSED   /   METRES   /   NOT FOR CONSTRUCTION',17,'#9cad9e',600,'monospace'),
        tx(1080,965,'WIDTH × HEIGHT × DEPTH',17,'#9cad9e',600,'monospace'),'</svg>']
    (HERE/'views'/f'{kind}.svg').write_text('\n'.join(body)+'\n')
def svg():
    dims='9.60 m X  ×  5.00 m Z  ×  7.20 m Y'
    shell=lambda n,g:g not in ('people',)
    cut=lambda n,g:g not in ('roof','structure','private')
    note=[('Source envelope','9.60 m width × 5.00 m height × 7.20 m depth. Bottom-centre datum, ground plane Z=0.'),('Material logic','Concrete carries the silhouette. Dark inset trim and natural copper remain nonemissive. Mint is reserved for active surfaces.'),('Status','Replacement schematic. Open circulation and apparent visibility are design intentions, not certified claims.')]
    sheet('front','Front elevation',(0,-1,0),(1,0,0),64,525,724,shell,note,dimension=dims)
    sheet('rear','Rear elevation',(0,1,0),(-1,0,0),64,525,724,shell,note,dimension=dims)
    sheet('side','West side elevation',(-1,0,0),(0,-1,0),76,525,724,shell,note,dimension=dims)
    sheet('top','Roof plan',(0,0,1),(1,0,0),64,525,512,shell,note,dimension=dims)
    a=unit((.86,.51,0))
    sheet('isometric','Canopy & pavilion',(.46,-.78,.64),a,54,525,664,shell,
      [('Two roof wings','Rear concrete piers carry a sloped paired canopy. A central open strip admits a visible top-down view of the telemetry area.'),('Muted structure','Unlit copper trusses define the raked silhouette; tiny mint strips mark the canopy edge.'),('Service edge','A thick rear wall bounds equipment and retained material. The east-side screen conceals the private review surface from the front.')],dimension=dims)
    sheet('cutaway','Resources, work & review',(.38,-.73,.92),unit((.887,.462,0)),59,529,609,cut,
      [('1 / Recessed pitch','A continuous thin rim surrounds an inset screen. Mint touchlines and six movable markers remain in view.'),
       ('2 / Training review','ROUNDBELL-75: replay cues above the timecode and athlete reflection stations, plus a separate attendance slate.'),
       ('3 / Venue evidence','SIGHTLINE-73: a redacted bay map and obstruction comparison sit at the open observation desk.'),
       ('4 / Private packet','Holder reviews in the east-side nook. Wing panels are hidden in this drawing only.')],
       [(0,-.25,.80),(-2.67,1.82,1.75),(2.20,1.89,1.76),(3.96,-1.24,1.66)])
    sheet('detail','Telemetry / private review',(.18,-.82,.84),unit((.977,.214,0)),106,525,590,
      lambda n,g:g in ('work','people','private') and
        not (n.startswith(('Roundbell','Sightline','Replay','Venue_mapper','Coach','Athlete','memory','resources','Steward_private_wing_front'))),
      [('1 / Inset section','Screen face at Z=0.545 m, rim top at Z=0.785 m. Open center: no solid basin lid hides the display.'),
       ('2 / Privacy wing','West-side baffle is shown; front return is cut away. The pod does not imply real access control.'),
       ('3 / Holder surface','A separate review display and archive slot never share the redacted public comparison surface.')],
       [(0,-.25,.8),(2.94,-1,2.75),(3.8,-1.12,1.70)])
def blend():
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.unit_settings.system='METRIC'
    scene.unit_settings.length_unit='METERS'
    scene.name='Arena / proposed reference schematic'
    root=bpy.data.objects.new('Root_backroom_11_arena',None);scene.collection.objects.link(root)
    root['sourceAssetId']='backroom_11_arena';root['candidateAssetId']='catalog-v1/backroom_11_arena'
    root['status']='replacement-schematic-unapproved'
    collections={}
    for group in ('shell','back','structure','roof','private','port','work','people'):
        c=bpy.data.collections.new(group.upper());scene.collection.children.link(c);collections[group]=c
    mats={}
    def srgb(t): return t/12.92 if t<=.04045 else ((t+.055)/1.055)**2.4
    for k,h in PALETTE.items():
        c=tuple(srgb(int(h[i:i+2],16)/255) for i in (1,3,5))+(1.,)
        m=bpy.data.materials.new(k);m.diffuse_color=c;m.use_nodes=True
        bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=c
        bs.inputs['Roughness'].default_value=.46 if k=='copper' else .72
        if k=='copper': bs.inputs['Metallic'].default_value=.62
        if k=='mint':
            bs.inputs['Emission Color'].default_value=c
            bs.inputs['Emission Strength'].default_value=.65
        mats[k]=m
    for name,p,m,g in objects:
        mesh=bpy.data.meshes.new(name);mesh.from_pydata(p,[],FACES);mesh.update()
        o=bpy.data.objects.new(name,mesh);collections[g].objects.link(o);o.parent=root;o.data.materials.append(mats[m])
    for p in ports:
        x,z,dy=p['position'];o=bpy.data.objects.new(p['name'],None);collections['port'].objects.link(o)
        o.parent=root;o.location=(x,-dy,z);o.empty_display_size=.18;o.empty_display_type='ARROWS'
        o['sourceGltfFrame']=json.dumps(p,separators=(',',':'))
    scene['cutaway']='Toggle ROOF, STRUCTURE and PRIVATE in the Outliner for the occupied cutaway.'
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE/'arena.blend'),compress=True)
if __name__=='__main__':
    if '--blend' in sys.argv: blend()
    else: svg()

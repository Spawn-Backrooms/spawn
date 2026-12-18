"""Rebuild the Acoustic schematic proposal (pure Python SVG; Blender for .blend).

In this author's frame x = width, z = height, -y = front; all dimensions m.
Drawing and editable solid model use one geometry definition.
"""
from pathlib import Path
from math import cos, sin, radians, sqrt
import html
import json
import sys

HERE = Path(__file__).resolve().parent
PAL = dict(concrete="#aba59a", roof="#bdb6a9", floor="#69675f", edge="#433f39",
           copper="#ad785c", dark="#343c3c", glass="#547175", ink="#262d30",
           mint="#4cffa9", paper="#ece2d0", person="#d59779", felt="#555a54")
W, H, D = 8.4, 5.2, 6.8
A = []
def mesh(name, points, faces, material, group):
    A.append((name, points, faces, material, group))
def box(name, xyz, dims, mat, group="interior", angle=0):
    x,y,z=xyz
    a,b,c=(v/2 for v in dims)
    s,t=sin(radians(angle)),cos(radians(angle))
    pts=[(x+i*t-j*s,y+i*s+j*t,z+k) for k in (-c,c)
         for i,j in [(-a,-b),(a,-b),(a,b),(-a,b)]]
    mesh(name,pts,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat,group)

box("Floor slab / scale datum",(0,0,.13),(W,D,.26),"floor","base")
box("Rear concrete spine",(0,3.28,2.17),(W,.24,3.82),"concrete","rear")
for s in (-1,1):
    grp="west" if s<0 else "east"
    box("Isolation cheek "+grp,(s*4.07,.13,2.12),(.26,6.30,3.72),"concrete",grp)
    box("Door jamb "+grp,(s*3.85,-3.26,2.06),(.45,.26,3.60),"concrete","front")
    box("Baffle lining "+grp,(s*3.87,1.37,2.05),(.12,3.10,2.78),"felt",grp)
box("Portal header",(0,-3.26,3.72),(7.95,.27,.43),"roof","front")
box("Recessed blast shutter",(-1.46,-3.18,1.92),(2.17,.15,3.13),"dark","front")
box("Front acoustic reveal",(2.34,-3.20,1.92),(2.43,.17,3.13),"glass","front")
for z in (.61,1.22,1.83,2.44,3.05):
    box("Shutter batten",(-1.46,-3.28,z),(2.18,.05,.052),"copper","front")
box("Shutter guide light",(-.33,-3.29,1.34),(.035,.04,2.14),"mint","front")
for i in range(5):
    x0=-4.12+i*1.648; x1=x0+1.625; ym,yp=-3.14,3.15
    bottom,high=3.91,5.20
    pts=[(x0,ym,bottom),(x1,ym,bottom),(x1,ym,high),
         (x0,yp,bottom),(x1,yp,bottom),(x1,yp,high)]
    mesh(f"Sawtooth roof {1+i}",pts,[(2,1,0),(3,4,5),(0,1,4,3),(1,2,5,4),(2,0,3,5)],"roof","roof")
    box("Deep copper rain seam",(x1+.015,0,4.54),(.026,6.22,1.28),"copper","roof")
for i in range(11):
    x=-3.65+.73*i
    box(f"Absorber fin {i+1:02d}",(x,2.83,2.14),(.24,.56,2.95),"felt","rear",angle=24 if i%2==0 else -24)
    box(f"Fin carrier {i+1:02d}",(x,3.11,1.24),(.33,.11,.095),"copper","rear")
def desk(name,x,y,wide):
    box(name+" deck",(x,y,1.04),(wide,1.08,.12),"copper")
    box(name+" suspended trunnion L",(x-wide*.44,y+.40,.67),(.15,.14,.69),"dark")
    box(name+" suspended trunnion R",(x+wide*.44,y+.40,.67),(.15,.14,.69),"dark")
    box(name+" support spine",(x,y+.47,.29),(wide,.14,.15),"concrete")
    box(name+" screen upright",(x,y+.42,1.48),(wide*.94,.085,.75),"dark")
    box(name+" tactile rail",(x,y-.43,1.115),(wide*.91,.075,.033),"edge")
desk("BEND dual playback desk",-2.14,.67,2.95)
desk("DOGEAR editorial desk",2.14,.67,2.95)
# Layered authored records: dual take displays, pulse/note reference, private storage.
for j,z in enumerate((1.35,1.73)):
    box(f"BEND take A/B plane {j+1}",(-2.33,1.037,z),(2.12,.021,.27),"glass")
    for i in range(28):
        h=.022+.161*abs(sin(i*.64+j*.98)*cos(i*.27-j*.11))
        box(f"BEND take {j+1} waveform {i+1:02d}",(-3.31+.067*i,1.02,z),(.026,.024,h),"mint")
box("BEND target pulse reference",(-1.03,1.027,1.57),(.43,.045,.67),"ink")
for i in range(5):
    box(f"BEND beat/target tick {i+1}",(-1.16+i*.068,1.000,1.56),(.035,.016,.245 if i==3 else .091),"mint")
for i in range(5):
    box("BEND fader",(-3.18+.26*i,.34,1.113),(.105,.29,.019),"dark")
    box("BEND fader cap",(-3.18+.26*i,.30+.058*(i%3),1.142),(.093,.06,.042),"paper")
box("Learner-only archive drawer",(-.96,.43,.76),(.54,.86,.33),"dark")
box("Archive retention tab",(-.96,-.016,.76),(.28,.024,.063),"mint")
box("Microphone foot",(-.91,.08,.31),(.35,.37,.11),"dark")
box("Microphone stand",(-.91,.08,1.0),(.044,.044,1.38),"copper")
box("Microphone capsule",(-.91,.005,1.67),(.12,.19,.14),"dark")
# Two chapter folios are fixed on a raised comparison tray, not labels.
box("DOGEAR protected-line rail",(2.14,1.023,1.80),(2.56,.041,.16),"mint")
for i,x in enumerate((1.40,2.23)):
    box(f"DOGEAR manuscript folio {i+1}",(x,1.028,1.45),(.744,.035,.43),"paper")
    for j in range(4):
        box("DOGEAR manuscript line",(x-(j%2)*.055,1.004,1.32+j*.065),(.51-.1*(j%2),.017,.018),"ink")
box("DOGEAR author rationale folio",(3.08,.31,1.123),(.66,.57,.044),"paper",angle=-8)
for j in range(4):
    box("DOGEAR rationale ruled line",(3.08,.15+.087*j,1.148),(.43,.016,.012),"dark",angle=-8)
box("DOGEAR privacy wing",(3.70,.65,1.61),(.087,1.16,1.19),"felt")
# Rear memory cabinet and separate governance console, both readable from the aisle.
for j in range(3):
    box("Memory evidence compartment",(2.61+j*.41,2.34,.85),(.37,.47,.94),"dark")
    box("Memory copper pull",(2.61+j*.41,2.09,.95),(.22,.035,.039),"copper")
box("Steward console",(0,2.22,.71),(1.17,.56,.90),"dark")
box("Steward choice surface",(0,2.20,1.188),(.82,.46,.044),"mint")
for x in (-2.15,2.15):
    box("Seat bench",(x,-.55,.47),(.52,.48,.09),"dark")
    box("Seat pedestal",(x,-.55,.34),(.13,.13,.28),"copper")
    box("Occupancy figure / torso",(x,-.60,.95),(.37,.21,.53),"person","people")
    box("Occupancy figure / head",(x,-.56,1.35),(.229,.20,.24),"person","people")
    for s in (-1,1):
        box("Occupancy figure / arm",(x+s*.216,-.46,.99),(.085,.37,.092),"person","people")
        box("Occupancy figure / knee",(x+s*.116,-.36,.53),(.14,.36,.15),"edge","people")
        box("Occupancy figure / shin",(x+s*.116,-.26,.391),(.14,.11,.28),"edge","people")
# Mint hardware pinpoints are not the render/manifold or the port authority.
def ports():
    dd=json.loads((HERE/"requirements.json").read_text())
    return dd["portFrames"]
for p in ports():
    bx,bz,nby=p["position"]
    by=-nby
    role=p["name"].split("_")[-1]
    group={"IN":"west","OUT":"east","ECON":"front","GOV":"roof"}[role]
    if role in ("IN","OUT"):
        sign=-1 if role=="IN" else 1
        box(p["name"]+" isolated jamb carrier",(bx+sign*.16,by,bz),(.29,.29,.14),"dark",group)
    if role=="ECON":
        box("ECON floor-service stanchion",(bx,by,.455),(.26,.26,.40),"dark",group)
    if role=="GOV":
        box("GOV roof rib saddle",(bx,by,4.63),(.29,.29,.25),"dark",group)
    box(p["name"]+" visual collar (non-authoritative)",(bx,by,bz),(.23,.26,.19),"copper",group)
    box(p["name"]+" locator",(bx,by-.145,bz),(.1,.044,.082),"mint",group)

def svg(view,look,up,caption,hide=(),region=None,dimensions=(),notes=None):
    dot=lambda a,b:sum(x*y for x,y in zip(a,b))
    cross=lambda a,b:(a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])
    norm=lambda v:tuple(a/sqrt(dot(v,v)) for a in v)
    look=norm(look); r=norm(cross(up,look)); u=norm(cross(look,r))
    def xyz(p): return (dot(p,r),dot(p,u),dot(p,look))
    subset=[o for o in A if o[4] not in hide and (region is None or region(o))]
    pts=[xyz(p) for o in subset for p in o[1]]
    xx=[a[0] for a in pts]; yy=[a[1] for a in pts]
    scale=min(930/(max(xx)-min(xx)),505/(max(yy)-min(yy)))
    xc=(max(xx)+min(xx))/2; yc=(max(yy)+min(yy))/2
    def pic(p):
        x,y,_=xyz(p)
        return (600+(x-xc)*scale,408-(y-yc)*scale)
    def outp(p):return ','.join(f"{v:.1f}" for v in pic(p))
    F=[]
    sub=lambda a,b:tuple(x-y for x,y in zip(a,b))
    for name,verts,faces,mat,_ in subset:
        for f in faces:
            ps=[verts[j] for j in f]
            n=cross(sub(ps[1],ps[0]),sub(ps[2],ps[0]))
            if dot(n,look)<=1e-7:continue
            n=norm(n)
            light=.79+.21*max(0,dot(n,norm((-.35,-.45,1))))
            base=PAL[mat].lstrip('#')
            color=PAL[mat] if mat=="mint" else "#"+''.join(f"{int(int(base[j:j+2],16)*light):02x}" for j in (0,2,4))
            F.append((ps,n,color,name))
    # Orthographic BSP painter with exact plane clipping. Sorting whole faces
    # by centroids can incorrectly cover a desk with the large floor polygon.
    def bsp(fs):
        if not fs: return []
        if len(fs)==1:return fs
        nrm=fs[0][1]; plane=dot(nrm,fs[0][0][0])
        back=[]; along=[]; front=[]
        eps=1e-6
        for face in fs:
            vs,_,_,_=face
            ds=[dot(nrm,p)-plane for p in vs]
            lo=min(ds); hi=max(ds)
            if lo>=-eps and hi<=eps:along.append(face)
            elif lo>=-eps:front.append(face)
            elif hi<=eps:back.append(face)
            else:
                neg=[];pos=[]
                for i,p in enumerate(vs):
                    d=ds[i]; q=vs[(i+1)%len(vs)]; e=ds[(i+1)%len(vs)]
                    if d>=-eps: pos.append(p)
                    if d<=eps: neg.append(p)
                    if (d>eps and e<-eps) or (d<-eps and e>eps):
                        m=d/(d-e)
                        edge=tuple(x+m*(y-x) for x,y in zip(p,q))
                        pos.append(edge);neg.append(edge)
                if len(pos)>2:front.append((pos,*face[1:]))
                if len(neg)>2:back.append((neg,*face[1:]))
        return bsp(back)+along+bsp(front) if dot(nrm,look)>0 else bsp(front)+along+bsp(back)
    S=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 790" width="1200" height="790" role="img">',f'<title>Acoustic | {view} schematic</title>',
       '<rect width="1200" height="790" fill="#171f21"/>','<path d="M48 113H1152M48 696H1152" stroke="#44514f" fill="none"/>',
       '<text x="48" y="47" fill="#4cffa9" font-family="monospace" font-size="13" letter-spacing="4">SPAWN OBSERVATORY · PROPOSED FAMILY / 07</text>',
       f'<text x="48" y="87" fill="#eee7db" font-size="32" font-family="sans-serif">Acoustic / {view}</text>',
       '<text x="1152" y="84" text-anchor="end" font-family="monospace" font-size="12" fill="#9ca8a3">SCHEMATIC · METRES · NOT FOR CONSTRUCTION</text>']
    for ps,_,color,name in bsp(F):
        S.append(f'<polygon points="{" ".join(outp(p) for p in ps)}" fill="{color}" stroke="#242b2a" stroke-width=".55" stroke-linejoin="round"><title>{html.escape(name)}</title></polygon>')
    for p,q,label,dxy in dimensions:
        x,y=pic(p); a,b=pic(q); dx,dy=dxy
        ix,iy,jx,jy=x+dx,y+dy,a+dx,b+dy
        S+= [f'<path d="M{x:.1f} {y:.1f}L{ix:.1f} {iy:.1f}L{jx:.1f} {jy:.1f}L{a:.1f} {b:.1f}" fill="none" stroke="#c6d0c8" stroke-width="1"/>',
            f'<circle cx="{ix:.1f}" cy="{iy:.1f}" r="2.5" fill="#4cffa9"/><circle cx="{jx:.1f}" cy="{jy:.1f}" r="2.5" fill="#4cffa9"/>',
            f'<rect x="{(ix+jx)/2-71:.1f}" y="{(iy+jy)/2-10:.1f}" width="142" height="19" rx="3" fill="#171f21"/><text x="{(ix+jx)/2:.1f}" y="{(iy+jy)/2+4:.1f}" fill="#e8e6d9" text-anchor="middle" font-size="12" font-family="monospace">{label}</text>']
    if notes:
        for point,num in notes:
            x,y=pic(point)
            S.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="12" fill="#121a1b" stroke="#4cffa9" stroke-width="1.2"/><text x="{x:.1f}" y="{y+4:.1f}" fill="#e7eee8" text-anchor="middle" font-family="monospace" font-size="11">{num}</text>')
    S.extend([f'<text x="48" y="726" fill="#e3dfd1" font-size="16" font-family="sans-serif">{html.escape(caption)}</text>',
    '<text x="48" y="756" fill="#9ca8a3" font-size="12" font-family="monospace">8.4 m W · 5.2 m H · 6.8 m D  /  X width · Z height · −Y front  /  neutral concrete · nonemissive copper · #4CFFA9</text>','</svg>'])
    (HERE/(view.lower().replace(' ','-')+'.svg')).write_text('\n'.join(S)+'\n')

def draw_all():
    w=((-4.2,-3.4,0),(4.2,-3.4,0),'W · 8.40 m',(0,28))
    d=((4.2,-3.4,0),(4.2,3.4,0),'D · 6.80 m',(0,28))
    h=((4.2,-3.4,0),(4.2,-3.14,5.2),'H · 5.20 m',(48,0))
    svg('Front',(0,-1,0),(0,0,1),'Recessed shutter, copper battens and tall sawtooth rake. The portal is schematic.',dimensions=[w,h])
    rear_w=((-4.2,3.4,0),(4.2,3.4,0),'W · 8.40 m',(0,28))
    rear_h=((-4.2,3.4,0),(-4.2,3.15,5.2),'H · 5.20 m',(48,0))
    svg('Rear',(0,1,0),(0,0,1),'Closed acoustical spine and twin isolation cheeks.',dimensions=[rear_w,rear_h])
    side_h=((4.2,3.4,0),(4.2,3.4,5.2),'H · 5.20 m',(45,0))
    svg('Right side',(1,0,0),(0,0,1),'Extended side cheek protects the desk sightlines; copper remains nonemissive.',dimensions=[d,side_h])
    top_d=((4.2,-3.4,0),(4.2,3.4,0),'D · 6.80 m',(38,0))
    svg('Top',(0,0,1),(0,1,0),'Five steep-return roof bays, one repeatable span rhythm.',dimensions=[w,top_d])
    iso_d=((4.2,-3.4,0),(4.2,3.4,0),'D · 6.80 m',(15,31))
    svg('Isometric',(1,-1,.73),(0,0,1),'Closed-shell massing. Occupied and detail sheets expose actual proposed workstation geometry.',dimensions=[w,iso_d,h])
    svg('Occupied cutaway',(.58,-1,.8),(0,0,1),'01 Dual takes · 02 target cue · 03 paired chapters and protected line · 04 private rationale · 05 sound fins',
        hide=('roof','front','east'),notes=[((-2.46,.78,1.68),'01'),((-1.03,.93,1.52),'02'),((2.11,1.00,1.73),'03'),((3.08,.20,1.23),'04'),((-.70,2.65,3.42),'05')])
    for view,side,cap in [
        ('BEND desk detail',-1,'Separate waveforms, five beat ticks, input faders, mic and learner-controlled archive drawer.'),
        ('DOGEAR desk detail',1,'Protected-line rail, paired manuscript folios and screened author-rationale record.')]:
        svg(view,(.30,-1,.63),(0,0,1),cap,hide=('roof','front','rear','east','west','base','people','port'),
            region=lambda o:side*(sum(p[0] for p in o[1])/len(o[1]))>.41)
    svg('Service and material detail',(1,-1,.7),(0,0,1),'Replaceable felt absorber fins, indexed copper carriers and warm neutral concrete spine.',
        region=lambda o:o[0].startswith(('Absorber fin','Fin carrier','Rear concrete')))

def blend():
    import bpy
    from mathutils import Vector
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    scene=bpy.context.scene
    scene.unit_settings.system='METRIC'
    root=bpy.data.objects.new('Root_backroom_07_acoustic',None)
    scene.collection.objects.link(root)
    root['scope']='Editorial + audio schematic only / not a production shell'
    root['source_frame']='Blender Z-up, -Y front; glTF Y-up, +Z front'
    materials={}
    def linear(a):return a/12.92 if a<=.04045 else ((a+.055)/1.055)**2.4
    for k,hex_ in PAL.items():
        material=bpy.data.materials.new(k)
        rgb=[linear(int(hex_[i:i+2],16)/255) for i in (1,3,5)]
        material.diffuse_color=(*rgb,1)
        material.use_nodes=True
        node=material.node_tree.nodes.get('Principled BSDF')
        node.inputs['Base Color'].default_value=(*rgb,1)
        node.inputs['Metallic'].default_value=.52 if k=='copper' else .08 if k=='glass' else 0
        node.inputs['Roughness'].default_value={'copper':.49,'glass':.34}.get(k,.70)
        node.inputs['Emission Color'].default_value=(*rgb,1)
        node.inputs['Emission Strength'].default_value=.34 if k=='mint' else 0
        material['display_intent']=hex_
        materials[k]=material
    collections={}
    for name,vertices,faces,k,group in A:
        if group not in collections:
            c=bpy.data.collections.new(group.title())
            scene.collection.children.link(c)
            collections[group]=c
        m=bpy.data.meshes.new(name)
        m.from_pydata(vertices,[],faces)
        m.update()
        ob=bpy.data.objects.new(name,m)
        collections[group].objects.link(ob)
        ob.parent=root
        ob.data.materials.append(materials[k])
    for p in ports():
        q=bpy.data.objects.new(p['name'],None)
        scene.collection.objects.link(q)
        q.parent=root
        x,z,neg_y=p['position']
        q.location=x,-neg_y,z
        q.rotation_mode='QUATERNION'
        assert p['rotation']==[0.,0.,0.,1.]
        q.rotation_quaternion=(1,0,0,0)
        q.empty_display_type='ARROWS';q.empty_display_size=.19
        q['source_quaternion_xyzw']=p['rotation']
        q['authority']='Schematic pin: no transfer, governance or economic permission'
    for label,position in [('Exterior isometric',(11,-13,9)),('Occupied cutaway',(7,-13,11))]:
        setup=bpy.data.cameras.new(label)
        cam=bpy.data.objects.new(label,setup)
        scene.collection.objects.link(cam)
        cam.location=position
        cam.rotation_euler=(Vector((0,0,2.25))-cam.location).to_track_quat('-Z','Y').to_euler()
        setup.type='ORTHO'
        setup.ortho_scale=12.5
        if label=='Exterior isometric':scene.camera=cam
    cutaway=scene.view_layers.new("Occupied cutaway")
    for grp in ("roof","front","east"):
        cutaway.layer_collection.children[collections[grp].name].exclude=True
    scene['view_layers']='ViewLayer = all geometry; Occupied cutaway = front, east and roof removed.'
    scene.render.engine='BLENDER_WORKBENCH'
    scene.display.shading.light='STUDIO'
    scene.display.shading.color_type='MATERIAL'
    scene.display.shading.show_cavity=True
    scene.render.resolution_x=1200
    scene.render.resolution_y=790
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE/'backroom_07_acoustic.blend'),compress=True)

if __name__=='__main__':
    if '--blend' in sys.argv: blend()
    else: draw_all()

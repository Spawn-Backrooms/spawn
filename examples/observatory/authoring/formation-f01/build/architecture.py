"""Build the proposed Observatory's editable native campus fittings, in Blender metres.

add_campus(campus, collection) consumes a world-space campus frame and measured room
back faces. The landmark body stays within the supplied core. Rear brackets are the
only pieces permitted to reach toward a room.
"""
import math
import bpy
import bmesh
from mathutils import Matrix, Vector

TAU=2*math.pi
UP=Vector((0,0,1))
FACINGS=((0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7))
CAMPUS_MODULES={
    "central_native":("arrival_hub","public_directory","intercampus_interface","review_control"),
    "visual":("exposure_spine","assembly_gallery","showcase_reveal","material_handback"),
    "stage":("isolation_crown","listen_bridge","edition_drop","cue_clock"),
    "evidence":("provenance_spine","quarantine_gallery","correction_relief","intake_fork"),
    "learning":("witness_wedge","quiet_cell_bank","comparison_aisle","consent_notch"),
    "play":("rules_crown","branch_bay","mask_gallery","variant_dock"),
    "food":("thermal_spine","batch_court","blind_pass","yield_store"),
    "places":("visor_spine","terrain_exchange","access_compare","dated_observation"),
    "sport":("telemetry_canopy","timecode_spine","consent_suite","obstruction_rig"),
    "engineering":("fabrication_pier","service_hoist","isolation_wall","spec_dock"),
    "commerce":("ledger_spine","dispute_steps","retention_gallery","handoff_clamp"),
}

def linear(c):
    x=c/255
    return x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4

def colour(rgb):
    return tuple(linear(x) for x in rgb)+(1,)

def paint(key,title,rgb,rough,metal=0,emission=0,grain=False):
    name="Formation / "+title
    old=bpy.data.materials.get(name)
    if old:return old
    mat=bpy.data.materials.new(name)
    col=colour(rgb)
    mat.diffuse_color=col
    mat.use_nodes=True
    tree=mat.node_tree
    shader=tree.nodes.get("Principled BSDF")
    for socket,value in (("Base Color",col),("Metallic",metal),("Roughness",rough)):
        shader.inputs[socket].default_value=value
    if emission:
        shader.inputs["Emission Color"].default_value=col
        shader.inputs["Emission Strength"].default_value=emission
    if grain:
        # Position keeps both grains in metres across meshes with different extents.
        pos=tree.nodes.new("ShaderNodeNewGeometry");pos.location=(-720,50)
        coarse=tree.nodes.new("ShaderNodeTexNoise");coarse.label="Casting variation / metres";coarse.location=(-500,120)
        coarse.inputs["Scale"].default_value=1.95;coarse.inputs["Detail"].default_value=3.2
        tree.links.new(pos.outputs["Position"],coarse.inputs["Vector"])
        ramp=tree.nodes.new("ShaderNodeValToRGB");ramp.location=(-235,120)
        ramp.color_ramp.elements[0].position=.18;ramp.color_ramp.elements[1].position=.82
        ramp.color_ramp.elements[0].color=tuple(v*.69 for v in col[:3])+(1,)
        ramp.color_ramp.elements[1].color=tuple(v*1.26 for v in col[:3])+(1,)
        tree.links.new(coarse.outputs["Fac"],ramp.inputs[0]);tree.links.new(ramp.outputs[0],shader.inputs["Base Color"])
        fines=tree.nodes.new("ShaderNodeTexNoise");fines.location=(-490,-155);fines.label="Mineral grit / metres"
        fines.inputs["Scale"].default_value=48.;fines.inputs["Detail"].default_value=2.4
        tree.links.new(pos.outputs["Position"],fines.inputs["Vector"])
        bump=tree.nodes.new("ShaderNodeBump");bump.location=(-205,-150)
        bump.inputs["Strength"].default_value=.28;bump.inputs["Distance"].default_value=.024
        tree.links.new(fines.outputs["Fac"],bump.inputs["Height"]);tree.links.new(bump.outputs["Normal"],shader.inputs["Normal"])
    return mat

def palette():
    return {
        "cast":paint("cast","Natural formwork",(124,123,118),.82,grain=True),
        "light":paint("light","Pale cast arris",(150,149,143),.76,grain=True),
        "basalt":paint("basalt","Mineral graphite",(68,70,70),.84,grain=True),
        "steel":paint("steel","Blackened structural steel",(61,66,67),.51,.68),
        "lip":paint("lip","Machined graphite edge",(88,94,93),.42,.73),
        "void":paint("void","Deep service rebate",(30,33,33),.77,.16),
        "glass":paint("glass","Slate inspection glazing",(42,61,64),.22,.52),
        "copper":paint("copper","Weathered copper",(134,84,59),.59,.7),
        "mint":paint("mint","SPAWN mint / 4CFFA9",(76,255,169),.38,.12,1.65),
    }

class Part:
    def __init__(self,body,title,module):
        self.body=body;self.title=title;self.module=module
        self.points=[];self.faces=[];self.slots=[];self.materials=[];self.solids=0

    def solid(self,coords,faces,mat):
        if mat not in self.materials:self.materials.append(mat)
        offset=len(self.points);self.points.extend(Vector(p) for p in coords)
        self.faces.extend(tuple(offset+i for i in f) for f in faces)
        self.slots.extend([self.materials.index(mat)]*len(faces));self.solids+=1

    def block(self,lo,hi,mat):
        if min(hi[i]-lo[i] for i in range(3))<.001:return
        x,y,z=lo;X,Y,Z=hi
        self.solid([(x,y,z),(X,y,z),(X,Y,z),(x,Y,z),(x,y,Z),(X,y,Z),(X,Y,Z),(x,Y,Z)],FACINGS,mat)

    def beam(self,a,b,width,depth,mat):
        a=Vector(a);b=Vector(b);vec=b-a
        if vec.length<.005:return
        direction=vec.normalized()
        axis=direction.cross(UP)
        if axis.length<.02:axis=Vector((1,0,0))
        axis.normalize()
        cross=axis.cross(direction).normalized()
        u=axis*width*.5;v=cross*depth*.5
        self.solid([a-u-v,a+u-v,a+u+v,a-u+v,b-u-v,b+u-v,b+u+v,b-u+v],FACINGS,mat)

    def tube(self,a,b,radius,mat,sides=10):
        a,b=Vector(a),Vector(b)
        if (b-a).length<.001:return
        d=(b-a).normalized();axis=d.cross(UP)
        if axis.length<.02:axis=Vector((1,0,0))
        axis.normalize();axis2=d.cross(axis)
        rr=[(axis*math.cos(TAU*i/sides)+axis2*math.sin(TAU*i/sides))*radius for i in range(sides)]
        verts=[pos+r for pos in (a,b) for r in rr]
        faces=[tuple(reversed(range(sides))),tuple(range(sides,2*sides))]
        faces.extend((i,(i+1)%sides,(i+1)%sides+sides,i+sides) for i in range(sides));self.solid(verts,faces,mat)

    def profile(self,xz,y0,y1,mat):
        pts=[(x,y,z) for y in (y0,y1) for x,z in xz];n=len(xz)
        faces=[tuple(range(n)),tuple(reversed(range(n,2*n)))]
        faces.extend((j,(j+1)%n,(j+1)%n+n,j+n) for j in range(n))
        self.solid(pts,faces,mat)

    def ring(self,center,radius,width,thick,mat,normal=(0,1,0),sides=32):
        mid=Vector(center);n=Vector(normal).normalized();u=n.cross(UP)
        if u.length<.02:u=Vector((1,0,0))
        u.normalize();v=n.cross(u)
        orbit=[u*math.cos(j*TAU/sides)+v*math.sin(j*TAU/sides) for j in range(sides)]
        pts=[mid+n*y+d*r for y,r in [(-thick/2,radius),(thick/2,radius),(thick/2,radius-width),(-thick/2,radius-width)] for d in orbit]
        faces=[(s*sides+j,s*sides+(j+1)%sides,((s+1)%4)*sides+(j+1)%sides,((s+1)%4)*sides+j) for s in range(4) for j in range(sides)]
        self.solid(pts,faces,mat)

    def finish(self):
        if not self.points:return None
        b=self.body;prefix="F01 / "+b.key+" / "+self.title
        mesh=bpy.data.meshes.new(prefix)
        mesh.from_pydata(self.points,[],self.faces)
        mesh.materials.clear()
        for name in self.materials:mesh.materials.append(b.materials[name])
        mesh.polygons.foreach_set("material_index",self.slots)
        # Each solid is individually watertight; correcting the disconnected pieces
        # also handles mirrored bay orientations and concave section extrusions.
        bm=bmesh.new();bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:]);bm.to_mesh(mesh);bm.free();mesh.update()
        ob=bpy.data.objects.new(prefix,mesh);b.collection.objects.link(ob);ob.parent=b.root
        ob["formation_campus"]=b.key;ob["architecture_module"]=self.module
        ob["architecture_role"]=self.title;ob["component_solids"]=self.solids
        bevel=ob.modifiers.new("Cast and folded edge catches","BEVEL");bevel.width=.027;bevel.segments=1;bevel.limit_method="ANGLE"
        bevel.affect="EDGES";bevel.harden_normals=True
        return ob

class Campus:
    def __init__(self,spec,collection):
        self.spec=spec;self.key=spec["id"].split("/")[-1];self.collection=collection
        self.c=Vector(spec["center"]);self.right=Vector(spec["right"]).normalized();self.back=-Vector(spec["front"]).normalized()
        self.up=Vector(spec.get("up",(0,0,1))).normalized()
        self.frame=Matrix((self.right,self.back,self.up)).transposed().to_4x4();self.frame.translation=self.c
        self.inverse=self.frame.inverted()
        self.minimum,self.maximum=[Vector(v) for v in spec["core_bounds"]]
        self.size=self.maximum-self.minimum
        if min(self.size)<2:raise ValueError("Formation core has insufficient span: "+self.key)
        self.unit=min(self.size.x,self.size.y);self.parts=[];self.materials=palette()
        self.root=bpy.data.objects.new("F01 / "+self.key+" / support architecture",None);collection.objects.link(self.root)
        self.root.matrix_world=self.frame;self.root.empty_display_type="PLAIN_AXES";self.root.empty_display_size=.45
        self.root["formation_campus"]=self.key;self.root["role"]="Proposed support architecture"
        self.root["source_direction"]=spec.get("direction","")
        self.rooms=[]
        for r in spec.get("rooms",[]):
            outward=self.inverse.to_3x3()@Vector(r["outward"]);outward.z=0;outward.normalize()
            self.rooms.append((r,self.inverse@Vector(r["back"]),outward))
        self.connections=[]

    def p(self,x,y,z):
        return Vector((self.minimum.x+self.size.x*x,self.minimum.y+self.size.y*y,self.minimum.z+self.size.z*z))

    def part(self,title,module="shared/suspended_anchor_node"):
        o=Part(self,title,module);self.parts.append(o);return o

    def asset(self,idx,title):
        return self.part(title,"campus/"+self.key+"/"+CAMPUS_MODULES[self.key][idx])

    def box(self,s,xyz,XYZ,mat):
        s.block(self.p(*xyz),self.p(*XYZ),mat)

    def shape(self,s,xz,yrange,mat):
        s.profile([(self.p(x,0,z).x,self.p(x,0,z).z) for x,z in xz],self.p(0,yrange[0],0).y,self.p(0,yrange[1],0).y,mat)

    def beam(self,s,a,b,width,depth,mat):
        s.beam(self.p(*a),self.p(*b),width,depth,mat)

    def window(self,s,x0,x1,y,z0,z1,panes=3):
        """An actual pocket with projecting cheek and sill, slate and gaskets behind."""
        lo=self.p(x0,y,z0);hi=self.p(x1,y,z1);w=hi.x-lo.x;h=hi.z-lo.z
        t=min(.23,w*.10,h*.16);depth=min(.64,self.size.y*.07)
        s.block((lo.x,lo.y,lo.z),(hi.x,lo.y+depth,lo.z+t),"lip")
        s.block((lo.x,lo.y,hi.z-t*.7),(hi.x,lo.y+depth,hi.z),"steel")
        s.block((lo.x,lo.y,lo.z+t),(lo.x+t,lo.y+depth,hi.z-t*.7),"basalt")
        s.block((hi.x-t,lo.y,lo.z+t),(hi.x,lo.y+depth,hi.z-t*.7),"basalt")
        s.block((lo.x+t,lo.y+depth*.78,lo.z+t),(hi.x-t,lo.y+depth,hi.z-t*.7),"glass")
        for i in range(1,panes):
            x=lo.x+w*i/panes
            s.block((x-.045,lo.y+.06,lo.z+t),(x+.045,lo.y+depth,hi.z-t*.7),"steel")

    def louvres(self,s,x0,x1,y,z0,z1,n=5):
        a=self.p(x0,y,z0);b=self.p(x1,y,z1);h=b.z-a.z
        s.block((a.x,a.y+.055,a.z),(b.x,a.y+.13,b.z),"void")
        for i in range(n):
            z=a.z+h*(i+.5)/n
            s.block((a.x,a.y,z),(b.x,a.y+.09,z+min(.08,h/n*.4)),"lip")

    def strip(self,s,a,b,diam=.055,mat="mint"):
        s.tube(self.p(*a),self.p(*b),diam*.5,mat,6)

def backbone(b):
    s=b.part("Undercroft / load spine")
    b.shape(s,[(.07,.17),(.19,.10),(.65,.10),(.83,.13),(.94,.18),(.94,.235),(.07,.235)],(.39,.73),"basalt")
    b.box(s,(.075,.355,.225),(.945,.755,.251),"cast")
    b.box(s,(.143,.400,.135),(.775,.705,.153),"steel")
    # Three unequal walls and their battered bases make the connection to
    # the suspended keel legible in sections with tall or very low roofs.
    for j,(x,width,base,top) in enumerate([(.19,.15,.11,.665),(.47,.13,.135,.565),(.73,.12,.145,.607)]):
        b.shape(s,[(x,base+.05),(x+.025,base),(x+width-.016,base),(x+width,base+.045),(x+width,top),(x,top)],(.48,.72),"cast" if j!=1 else "basalt")
        b.box(s,(x+.012,.457,base+.075),(x+.044,.49,top-.025),"light")
        b.box(s,(x,.473,top-.05),(x+width,.75,top-.032),"steel")
    # Actual interrupted horizontal galleries leave legible negative space.
    for x0,x1,z,y0 in [(.083,.74,.325,.41),(.325,.925,.46,.398),(.157,.87,.564,.383)]:
        b.box(s,(x0,y0,z),(x1,.753,z+.025),"cast")
        b.box(s,(x0+.012,y0-.018,z+.021),(x1-.015,y0+.013,z+.029),"lip")
    carrier=b.part("Carrier rails / sectional copper returns","shared/campus_service_carrier")
    xs=[.138,.154]
    for x in xs:
        b.strip(carrier,(x,.475,.189),(x,.475,.505),.092,"copper")
        b.strip(carrier,(x,.475,.505),(x+.096,.475,.535),.092,"copper")
        for z in (.24,.315,.387,.46):
            b.strip(carrier,(x,.475,z),(x,.475,z+.007),.16,"steel")
    b.strip(carrier,(.33,.382,.478),(.68,.382,.478),.06)
    for i in range(6):
        x=.24+i*.069;b.box(carrier,(x,.340,.221),(x+.018,.401,.260),"steel")
    for t in [.24,.40,.58,.75]:
        b.beam(carrier,(t,.62,.187),(t+.08,.68,.098),.17,.22,"steel")
    return s

def visual(b):
    tower=b.asset(0,"Stepped optical spine")
    for x0,x1,y,z0,z1 in [(.13,.48,.37,.54,.97),(.42,.68,.42,.50,.88),(.65,.87,.48,.55,.78)]:
        b.shape(tower,[(x0,z0),(x1,z0),(x1,z1-.017),(x1-.024,z1),(x0,z1)],(y,.76),"basalt")
        b.box(tower,(x0+.012,y-.035,z1-.035),(x1-.013,.774,z1-.01),"cast")
        b.box(tower,(x0+.02,y-.012,z0+.028),(x0+.045,y+.015,z1-.05),"light")
    gallery=b.asset(1,"Suspended negative gallery")
    b.box(gallery,(.19,.210,.583),(.946,.59,.609),"cast")
    b.box(gallery,(.21,.225,.722),(.932,.59,.75),"cast")
    b.window(gallery,.238,.905,.247,.616,.716,5)
    lens=b.asset(2,"Recessed optical face and shutter")
    x,y,z=b.p(.336,.348,.812);r=min(b.size.x*.137,b.size.z*.102,b.size.y*.34)
    lens.tube((x,y+.025,z),(x,y+.17,z),r*.83,"glass",32)
    lens.ring((x,y-.05,z),r,r*.15,.28,"steel")
    lens.ring((x,y-.205,z),r*.99,r*.044,.065,"lip")
    for i in range(8):
        theta=TAU*i/8+.1
        p0=Vector((x+r*.85*math.cos(theta),y-.19,z+r*.85*math.sin(theta)))
        p1=Vector((x+r*.50*math.cos(theta+.42),y-.12,z+r*.50*math.sin(theta+.42)))
        lens.beam(p0,p1,r*.105,.10,"steel")
    keys=b.asset(3,"Paired swatch locks")
    for x in (.709,.792):
        b.box(keys,(x,.335,.503),(x+.068,.48,.568),"steel")
        b.louvres(keys,x+.009,x+.058,.322,.52,.55,3)
    b.strip(keys,(.718,.323,.56),(.749,.323,.56),.055)

def stage(b):
    roof=b.asset(0,"Acoustic sawtooth isolation crown")
    b.box(roof,(.088,.19,.625),(.91,.775,.655),"basalt")
    for i in range(6):
        x=.085+i*.134;height=.76+.035*math.sin(i*.94)
        b.shape(roof,[(x,.646),(x+.125,.646),(x+.099,height),(x+.071,height)],(.226+.025*(i%2),.76),"cast")
        b.beam(roof,(x+.063,.23,.716),(x+.075,.23,height-.003),.095,.08,"copper")
    bridge=b.asset(1,"Split listening bridge")
    b.box(bridge,(.10,.26,.469),(.90,.54,.506),"cast")
    b.box(bridge,(.13,.278,.563),(.871,.54,.582),"steel")
    b.window(bridge,.17,.49,.285,.51,.557,2);b.window(bridge,.54,.84,.285,.51,.557,3)
    b.window(bridge,.34,.80,.293,.589,.628,3)
    edition=b.asset(2,"Optical drop pair")
    for x in (.224,.295):
        b.box(edition,(x,.254,.392),(x+.06,.514,.465),"basalt")
        b.box(edition,(x+.008,.247,.42),(x+.05,.255,.435),"void")
    clock=b.asset(3,"Slotted timing mast")
    b.box(clock,(.818,.588,.638),(.864,.672,.865),"steel")
    for i in range(5):
        z=.753+i*.017;b.box(clock,(.826,.58,z),(.856,.592,z+.006),"copper" if i==0 else "lip")
    b.strip(clock,(.166,.24,.486),(.396,.24,.486),.06)

def evidence(b):
    vault=b.asset(0,"Overlapping source vaults")
    for i,(x0,x1,y,z0,z1) in enumerate([(.08,.76,.30,.54,.655),(.29,.92,.376,.652,.773),(.16,.70,.41,.77,.89)]):
        b.box(vault,(x0,y,z0),(x1,.78,z1),"basalt" if i==1 else "cast")
        b.box(vault,(x0-.014,y-.024,z0+.007),(x1+.008,.79,z0+.022),"light")
        b.box(vault,(x0+.028,y-.008,z1-.018),(x1-.03,y+.009,z1-.012),"void")
        for t in (.19,.55,.88):
            x=x0+(x1-x0)*t
            b.box(vault,(x,y-.025,z0+.025),(x+.012,y+.009,z1-.02),"steel")
    quarantine=b.asset(1,"Quarantine observation slit")
    b.box(quarantine,(.10,.224,.36),(.795,.537,.385),"cast")
    b.window(quarantine,.23,.775,.255,.388,.465,5)
    b.box(quarantine,(.1,.23,.387),(.218,.51,.485),"basalt")
    relief=b.asset(2,"Superseded plate relief")
    for i in range(4):
        z=.545+i*.021;b.box(relief,(.667+i*.009,.286-i*.008,z),(.814,.353,z+.012),"steel" if i%2 else "lip")
    split=b.asset(3,"Split evidence approach")
    for x in (.18,.44):
        b.beam(split,(x,.164,.317),(x+.12,.441,.335),.29,.18,"cast")
    b.strip(split,(.368,.303,.661),(.488,.303,.661),.06)

def learning(b):
    cheek=b.asset(0,"Witness wedge / stepped hearing lane")
    b.shape(cheek,[(.08,.51),(.85,.51),(.85,.58),(.19,.815),(.08,.807)],(.275,.39),"cast")
    b.shape(cheek,[(.12,.55),(.86,.55),(.86,.61),(.21,.837),(.12,.837)],(.61,.73),"basalt")
    for i in range(6):
        x=.195+i*.105;z=.738-i*.028
        b.box(cheek,(x,.371,z-.044),(x+.12,.638,z),"light" if i%3==0 else "cast")
        b.box(cheek,(x+.096,.369,z-.03),(x+.111,.642,z-.01),"steel")
    bank=b.asset(1,"Quiet cell bank")
    b.box(bank,(.28,.347,.356),(.922,.62,.532),"basalt")
    for i in range(4):
        x=.30+i*.146;b.window(bank,x,x+.121,.324,.416,.467,1)
    aisle=b.asset(2,"Twin arguments / separate rails")
    for y in (.233,.272):
        b.beam(aisle,(.11,y,.556),(.69,y,.556),.14,.16,"steel" if y<.25 else "copper")
    notch=b.asset(3,"Gated minority return")
    b.box(notch,(.088,.31,.37),(.22,.53,.52),"cast")
    b.louvres(notch,.111,.202,.3,.399,.483,4)
    b.strip(notch,(.115,.288,.49),(.171,.288,.49),.055)

def play(b):
    crowns=b.asset(0,"Pinned rule sleeves")
    b.box(crowns,(.11,.255,.576),(.897,.731,.608),"cast")
    for x,z in ((.158,.735),(.375,.783),(.628,.725)):
        b.box(crowns,(x,.33,.608),(x+.17,.653,z),"basalt")
        b.box(crowns,(x-.019,.298,z-.022),(x+.188,.673,z+.006),"cast")
        b.window(crowns,x+.025,x+.133,.314,.624,z-.035,2)
        cp=b.p(x+.14,.301,z-.042);crowns.tube(cp,cp+Vector((0,.09,0)),.085,"copper")
    branch=b.asset(1,"Offset replay bays")
    b.box(branch,(.258,.21,.398),(.939,.58,.433),"light")
    for j in range(3):
        x=.318+j*.192
        b.box(branch,(x,.238,.438),(x+.157,.548,.561),"cast" if j==1 else "steel")
        b.window(branch,x+.016,x+.136,.226,.466,.525,1)
    mask=b.asset(2,"Rights-separated shutter gallery")
    for j in range(8):
        x=.31+j*.064
        b.shape(mask,[(x,.475),(x+.026,.468),(x+.054,.551),(x+.026,.557)],(.191,.228),"steel")
    dock=b.asset(3,"Removable variant dock")
    b.box(dock,(.081,.384,.306),(.24,.65,.458),"basalt")
    for i in range(3):b.strip(dock,(.10,.375,.35+i*.023),(.205,.375,.35+i*.023),.044,"copper" if i else "mint")

def food(b):
    exhaust=b.asset(0,"Thermal manifold / separated flues")
    b.box(exhaust,(.068,.29,.497),(.88,.697,.627),"cast")
    b.shape(exhaust,[(.09,.625),(.692,.625),(.62,.70),(.206,.70)],(.292,.629),"basalt")
    for x,r,z in ((.25,.075,.85),(.43,.092,.93),(.635,.054,.789)):
        floor=b.p(x,.516,.608);cap=b.p(x,.516,z);radius=b.unit*r
        exhaust.tube(floor,cap,radius,"steel",16)
        for f in (.17,.53,.88):
            mid=floor+(cap-floor)*f
            exhaust.ring(mid,radius*1.13,radius*.23,.115,"copper" if f==.53 else "lip",normal=UP,sides=16)
        exhaust.ring(cap,radius*1.25,radius*.32,.165,"lip",normal=UP,sides=16)
    batch=b.asset(1,"Raised batch service court")
    b.box(batch,(.17,.219,.367),(.906,.646,.394),"basalt")
    for i in range(4):
        x=.205+i*.151;b.window(batch,x,x+.132,.244,.404,.492,1)
    hood=b.asset(2,"Blind pass hood")
    b.shape(hood,[(.37,.505),(.878,.505),(.878,.545),(.79,.573),(.397,.558)],(.175,.362),"steel")
    stores=b.asset(3,"Yield-store seal gates")
    for i in range(4):
        x=.13+i*.118;b.box(stores,(x,.264,.519),(x+.092,.298,.60),"cast")
        b.box(stores,(x+.009,.25,.531),(x+.079,.264,.539),"copper")
    b.strip(stores,(.681,.28,.603),(.793,.28,.603),.06)

def places(b):
    visor=b.asset(0,"Cartographic panoramic visor")
    b.shape(visor,[(.07,.673),(.832,.70),(.973,.769),(.932,.804),(.086,.741)],(.169,.73),"cast")
    b.shape(visor,[(.088,.661),(.835,.689),(.94,.744),(.928,.759),(.095,.707)],(.181,.505),"basalt")
    b.window(visor,.151,.826,.261,.552,.659,5)
    b.box(visor,(.132,.244,.524),(.872,.66,.551),"light")
    terrain=b.asset(1,"Contour sleeve landings")
    for i in range(4):
        x=.147+i*.039;z=.361+i*.027
        b.shape(terrain,[(x,z),(x+.53,z),(x+.64,z+.014),(x+.61,z+.03),(x,z+.025)],(.269-i*.019,.637),"cast" if i%2==0 else "basalt")
    gimbal=b.asset(2,"Cartographic gimbal / axial mount")
    c=b.p(.695,.589,.777);r=min(b.size.x*.115,b.size.z*.087,b.size.y*.16)
    gimbal.ring(c,r,r*.13,.104,"lip",normal=(0,-.9,.44))
    gimbal.ring(c,r*.86,r*.102,.115,"copper",normal=(.79,.43,.25))
    gimbal.beam(c-Vector((r,.03,.01)),c+Vector((r,.03,.01)),.115,.11,"steel")
    card=b.asset(3,"Observation docket strip")
    for i in range(5):
        x=.171+i*.116;b.box(card,(x,.215,.522),(x+.051,.247,.54),"steel")
    b.strip(card,(.307,.209,.533),(.425,.209,.533),.05)

def sport(b):
    wrap=b.asset(0,"Low suspension truss and protected canopy")
    b.shape(wrap,[(.07,.66),(.875,.617),(.945,.638),(.933,.69),(.13,.742),(.07,.724)],(.185,.718),"cast")
    for y in (.258,.651):
        b.beam(wrap,(.096,y,.547),(.907,y,.547),.19,.22,"steel")
        for i in range(6):
            x=.108+i*.128;top=.672-.009*i
            b.beam(wrap,(x,y,.552),(x+.123,y,top),.15,.16,"lip")
            b.beam(wrap,(x,y,top+.006),(x+.123,y,.552),.13,.14,"steel")
    time=b.asset(1,"Indexed telemetry spine")
    b.box(time,(.17,.339,.46),(.882,.647,.549),"basalt")
    for i in range(7):
        x=.21+i*.087;b.box(time,(x,.329,.49),(x+.044,.343,.518),"lip")
    suite=b.asset(2,"Shuttered consent suite")
    b.box(suite,(.16,.31,.38),(.792,.654,.407),"cast")
    b.window(suite,.198,.721,.354,.413,.463,3)
    rig=b.asset(3,"Pinned obstruction frame")
    for x in (.159,.814):
        b.beam(rig,(x,.237,.427),(x,.265,.623),.16,.155,"steel")
    b.strip(rig,(.526,.301,.458),(.71,.301,.458),.055)

def engineering(b):
    frame=b.asset(0,"Fabrication portal and underslung feed-through")
    for x0,x1,z in [( .142,.295,.914),(.667,.812,.834)]:
        b.shape(frame,[(x0,.519),(x1,.519),(x1,z-.03),(x1-.022,z),(x0,z)],(.295,.735),"cast")
        b.box(frame,(x0+.01,.278,.55),(x0+.035,.314,z-.034),"light")
    b.box(frame,(.177,.343,.758),(.771,.713,.797),"basalt")
    b.box(frame,(.183,.332,.799),(.806,.747,.820),"cast")
    hoist=b.asset(1,"Enclosed service lift and axial rails")
    for x in (.421,.576):
        b.box(hoist,(x,.572,.224),(x+.021,.62,.957),"lip")
        b.box(hoist,(x-.014,.553,.921),(x+.035,.642,.944),"copper")
    b.box(hoist,(.386,.448,.588),(.624,.665,.731),"steel")
    b.window(hoist,.411,.598,.431,.628,.704,2)
    wall=b.asset(2,"Isolation wall with cooling fins")
    for k in range(7):
        x=.157+k*.086;top=.529+.015*(k%3)
        b.shape(wall,[(x,.329),(x+.037,.329),(x+.047,top-.024),(x+.021,top)],(.247,.389),"basalt")
    dock=b.asset(3,"Dimensional inspection slot")
    b.box(dock,(.67,.254,.39),(.912,.507,.508),"cast")
    b.louvres(dock,.704,.881,.241,.422,.48,4)
    b.strip(dock,(.73,.231,.488),(.852,.231,.488),.055)

def commerce(b):
    ledger=b.asset(0,"Three-stream ledger channels")
    for i,(x,z) in enumerate([(.223,.83),(.396,.902),(.568,.852)]):
        b.box(ledger,(x,.357,.517),(x+.15,.713,z),"cast" if i!=1 else "basalt")
        b.box(ledger,(x+.036,.34,.537),(x+.069,.363,z-.037),"void")
        b.strip(ledger,(x+.053,.332,.541),(x+.053,.332,z-.052),.067,"copper")
        b.box(ledger,(x-.02,.333,z-.024),(x+.162,.731,z+.006),"light")
    steps=b.asset(1,"Stepped dispute archive")
    for i in range(4):
        x=.086+i*.085;z=.334+i*.052
        b.box(steps,(x,.235+i*.019,.325),(x+.179,.592,z+.053),"basalt" if i%2 else "cast")
        b.box(steps,(x-.013,.224+i*.019,z+.041),(x+.174,.59,z+.052),"lip")
    reserve=b.asset(2,"Opaque reserve gallery")
    b.box(reserve,(.55,.258,.371),(.924,.639,.539),"cast")
    b.window(reserve,.585,.891,.24,.442,.491,4)
    seal=b.asset(3,"Conditional receipt clamps")
    for x,mat in ((.70,"copper"),(.812,"steel")):
        b.box(seal,(x,.242,.52),(x+.027,.341,.58),mat)
    b.strip(seal,(.66,.23,.504),(.8,.23,.504),.05)

def central(b):
    arrival=b.asset(0,"Stacked public approach balconies")
    for i,(xa,xb,z,y) in enumerate([(.07,.88,.397,.187),(.165,.958,.545,.235),(.093,.781,.683,.264)]):
        b.shape(arrival,[(xa,z+.009),(xa+.038,z),(xb,z),(xb,z+.043),(xa,z+.043)],(y,.704),"light" if i==2 else "cast")
        b.box(arrival,(xa+.025,y-.012,z+.03),(xb-.023,y+.024,z+.04),"steel")
        for x in (xa+.085,xb-.073):
            b.beam(arrival,(x,y+.025,z-.001),(x,.446,z-.07),.20,.22,"steel")
    mast=b.asset(1,"Native directory / split mast")
    b.box(mast,(.276,.435,.543),(.419,.716,.954),"basalt")
    b.box(mast,(.447,.469,.632),(.513,.688,.991),"cast")
    for i in range(8):
        z=.712+i*.023
        b.box(mast,(.295,.416,z),(.401,.44,z+.012),"lip")
    b.strip(mast,(.426,.463,.693),(.426,.463,.926),.077)
    interface=b.asset(2,"Transfer sleeves")
    for k in range(3):
        x=.562+k*.105
        b.box(interface,(x,.247,.42),(x+.081,.493,.512),"steel")
        b.louvres(interface,x+.01,x+.065,.238,.448,.483,3)
    stack=b.asset(3,"Public and restricted review stack")
    b.box(stack,(.453,.374,.581),(.887,.688,.722),"basalt")
    b.window(stack,.50,.833,.352,.615,.679,4)
    b.box(stack,(.541,.431,.707),(.764,.672,.861),"cast")

LANDMARKS=dict(central_native=central,visual=visual,stage=stage,evidence=evidence,learning=learning,
               play=play,food=food,places=places,sport=sport,engineering=engineering,commerce=commerce)

def segment_hits(a,b,axes,origin,lower,upper,pad):
    lo,hi=0.,1.
    for i,axis in enumerate(axes):
        x=(a-origin).dot(axis);dx=(b-a).dot(axis)
        lb=lower[i]-pad;ub=upper[i]+pad
        if abs(dx)<1e-8:
            if x<lb or x>ub:return False
            continue
        t=(lb-x)/dx;T=(ub-x)/dx
        lo=max(lo,min(t,T));hi=min(hi,max(t,T))
        if lo>hi:return False
    return True

def obstacles(b):
    obs=[]
    for room,back,out in b.rooms:
        side=out.cross(UP).normalized()
        half=.5*room["width"]
        obs.append((room["id"],"envelope",(side,out,UP),back,(-half,0,0),(half,room["depth"],room["height"])))
        if "door" in room:
            door=b.inverse@Vector(room["door"])
            normal=b.inverse.to_3x3()@Vector(room.get("normal",room["outward"]))
            normal.z=0
            if normal.length<.01:continue
            normal.normalize();sd=normal.cross(UP).normalized()
            obs.append((room["id"],"public-entry",(sd,normal,UP),door,(-.9,-.18,-.07),(.9,1.82,2.15)))
    return obs

def clear(a,b,obs,pad,ignore_body=None):
    return not any(segment_hits(a,b,axes,o,lo,hi,pad)
                   for rid,kind,axes,o,lo,hi in obs if not (ignore_body==rid and kind=="envelope"))

def compact(points):
    out=[]
    for v in points:
        if not out or (out[-1]-v).length>.15:out.append(v)
    return out

def pick_route(b,room,rear,out,obs):
    side=out.cross(UP).normalized()
    x0=b.minimum.x;low_z=b.minimum.z
    span=min(1.22,room["width"]*.18)
    choices=[]
    for frac in (0.,-.20,.20,-.32,.32):
        at=rear+side*(frac*room["width"])
        heel=at-out*.45-UP*.38
        # Full bearing shoe and a 1.8 m door approach stay clear of adjacent rooms.
        if not all(clear(heel+side*j,at+out*.21+side*j-UP*.09,obs,.15,room["id"]) for j in (-span*.48,0,span*.48)):continue
        z_fraction=(heel.z-low_z)/b.size.z
        ranked=sorted(((.265,.643),(.535,.541),(.786,.585)),
                      key=lambda p:abs(b.p(p[0],.595,0).x-heel.x))
        for x,cap in ranked:
            z=max(.181,min(cap,z_fraction-.027))
            anchor=b.p(x,.597,z)
            # Prefer a direct, haunched underbeam. In a deeper stagger find a short
            # rear dogleg or a protected underslung route before changing attachment side.
            backtrack=min(2.24,max(.78,(heel-anchor).length*.21))
            aft=heel-out*backtrack
            under=heel.z-min(1.,max(.60,(heel-anchor).length*.08))
            paths=[[anchor,heel],[anchor,aft,heel],
                   [anchor,Vector((aft.x,aft.y,under)),heel],
                   [anchor,Vector((anchor.x,anchor.y,under)),Vector((aft.x,aft.y,under)),heel],
                   [anchor,Vector((anchor.x,anchor.y,heel.z)),Vector((aft.x,aft.y,heel.z)),heel]]
            for mode,path in enumerate(paths):
                path=compact(path)
                if len(path)<2:continue
                if all(clear(a,p,obs,.31) for a,p in zip(path,path[1:])):
                    length=sum((p-a).length for a,p in zip(path,path[1:]))
                    choices.append((length+abs(frac)*1.2+mode*.75,path,at,span,side))
    return min(choices,key=lambda it:it[0]) if choices else None


# Five vertical probes per foot confirmed flat receiving surfaces on the frozen room libraries.
# Measurements are (inboard metres, lateral metres, soffit rise, receiving native mesh).
SEAT_PROFILES=(
    ((0.1, -0.4697, 0.0, 'Foundation_Chamfered'), (0.1, 0.4697, 0.0, 'Foundation_Chamfered')),
    ((0.1, -0.4293, -0.0, 'Fractured edge | closed gallery slab'), (0.1, 0.4293, -0.0, 'Fractured edge | closed gallery slab')),
    ((0.1, -0.4431, -0.0, 'Foundation_Chamfered'), (0.1, 0.4431, -0.0, 'Foundation_Chamfered')),
    ((0.1, -0.4697, 0.0, 'Segmented radial foundation.009'), (0.1, 0.4697, 0.0, 'Segmented radial foundation.009')),
    ((0.1, -0.4389, 0.2704, 'Cartographic_Rear_Prow'), (0.1, 0.4389, 0.2704, 'Cartographic_Rear_Prow')),
    ((0.1, -0.4697, 0.0, 'Recessed joint at stepped public floor.001'), (0.1, 0.4697, 0.0, 'Recessed joint at stepped public floor')),
    ((0.19, -0.6297, 0.2037, 'Seminar_Backwall'), (0.65, 0.4697, 0.2037, 'Seminar_Backwall')),
    ((0.1, -0.3996, 0.0, 'Foundation_Chamfered'), (0.1, 0.3996, 0.0, 'Foundation_Chamfered')),
    ((0.1, -0.4697, 0.0, 'Raised loading gallery floor'), (0.1, 0.4697, 0.0, 'Raised loading gallery floor')),
    ((0.1, -0.4697, 0.0, 'Structure | simulation foundation'), (0.1, 0.4697, 0.0, 'Structure | simulation foundation')),
    ((0.1, -0.4431, 0.2704, 'Cartographic_Rear_Prow'), (0.1, 0.4431, 0.2704, 'Cartographic_Rear_Prow')),
    ((0.1, -0.7839, 0.2181, 'Isolation_Cheek_1'), (0.19, 0.4539, 0.2442, 'Sound_Rear')),
    ((0.1, -0.4327, 0.2181, 'Rear_Plate'), (0.1, 0.4327, 0.2181, 'Rear_Plate')),
    ((0.1, -0.3097, -0.0, 'Segmental cast lower plinth.005'), (0.1, 0.3097, -0.0, 'Segmental cast lower plinth.005')),
    ((0.28, -0.4697, 0.5902, 'Privacy core | threshold'), (0.28, 0.4697, 1.5652, 'West record reading room | exposed slab')),
    ((0.19, -0.4354, 0.0, 'Excavated route bed | lower slab'), (0.19, 0.4354, 0.0, 'Excavated route bed | lower slab')),
    ((0.1, -0.4697, 0.0001, 'Foundation_Chamfered'), (0.1, 0.4697, 0.0001, 'Foundation_Chamfered')),
    ((0.1, -0.4697, 0.0001, 'Fractured edge | closed gallery slab'), (0.1, 0.4697, 0.0001, 'Fractured edge | closed gallery slab')),
    ((0.39, -0.3097, 0.8765, 'Private floor bearer'), (0.39, 0.4697, 0.8765, 'Private floor bearer')),
    ((0.19, -0.3403, -0.0, 'Chamfered monolithic entrance slab'), (0.19, 0.3403, -0.0, 'Chamfered monolithic entrance slab')),
    ((0.1, -0.4331, 0.2181, 'Rear_Plate'), (0.1, 0.4331, 0.2181, 'Rear_Plate')),
    ((0.19, -0.5745, 0.12, 'Lower correction desk | exposed slab'), (0.39, 0.2445, -0.0, 'Lower correction desk | bearing shadow')),
    ((0.19, -0.4697, -0.0, 'Segmental cast lower plinth'), (0.19, 0.4697, -0.0, 'Segmental cast lower plinth')),
    ((0.1, -0.4697, -0.0001, 'Foundation_Chamfered'), (0.1, 0.4697, -0.0, 'Foundation_Chamfered')),
    ((0.1, -0.4697, 0.0, 'Fractured edge | closed gallery slab'), (0.1, 0.4697, 0.0, 'Fractured edge | closed gallery slab')),
    ((0.28, -0.4697, -0.0, 'Faceted chamber floor band.006'), (0.19, 0.4697, -0.0, 'Faceted chamber floor band.006')),
    ((0.1, -0.4666, 0.0, 'Foundation_Chamfered'), (0.1, 0.4666, 0.0, 'Foundation_Chamfered')),
)
SEAT_ASSIGNMENTS={
    'AL1C3-00': 0,
    'BACKLABEL-84': 0,
    'BAROMETER-96': 1,
    'BEATMAP-21': 0,
    'BEND-19': 0,
    'BLINDSTAIR-42': 2,
    'BLUEICE-72': 0,
    'BOTTLECAP-85': 0,
    'BREADBOARD-78': 0,
    'CALIPER-10': 0,
    'CARRY-34': 0,
    'CASTING-80': 0,
    'CATGPT-00': 3,
    'CHALKMARK-65': 4,
    'CHAR-67': 0,
    'CHILANGO-60': 5,
    'CHIMERA-00': 0,
    'CLIPS-00': 0,
    'COINOP-40': 0,
    'CONTRARY-33': 6,
    'COUNTERFOIL-29': 0,
    'COVERS-53': 7,
    'CRISPER-54': 0,
    'CROSSING-49': 0,
    'CURBSIDE-88': 8,
    'CURFEW-23': 0,
    'CUTDECK-46': 0,
    'DAYBREAK-58': 0,
    'DERMIS-05': 0,
    'DICEWELL-38': 9,
    'DOCKET-28': 0,
    'DOGEAR-13': 0,
    'DRAFTLOT-71': 0,
    'DRUMHOUR-55': 0,
    'DYELOT-92': 0,
    'EARWORM-20': 0,
    'ECHO-19': 0,
    'ELSEWHERE-16': 0,
    'EMBER-51': 0,
    'FALSEWALL-66': 0,
    'FIELDNOTE-26': 0,
    'FLIGHTCASE-63': 0,
    'FLYPOST-22': 10,
    'FOURTRACK-17': 11,
    'GHOSTBOX-67': 0,
    'GLOSS-47': 0,
    'GRAFT-98': 0,
    'GROUNDLEVEL-68': 0,
    'GUTTER-07': 12,
    'HALFROLL-11': 0,
    'HOTMIC-15': 0,
    'INDEX-09': 13,
    'KEDAI-35': 0,
    'KERF-82': 0,
    'KINLOOM-27': 14,
    'LANDING-62': 0,
    'LASTEGG-57': 0,
    'LATCH-03': 0,
    'LAYOVER-59': 15,
    'LIVERY-83': 0,
    'LOOPBACK-69': 0,
    'LOTMARK-31': 0,
    'MAGPIE-77': 0,
    'MARGIN-14': 16,
    'MOTH-07': 0,
    'NAMEPLATE-87': 17,
    'NEEDLEDROP-18': 0,
    'NIB-09': 0,
    'NIGHTJAR-48': 18,
    'NIGHTWIRE-32': 0,
    'ODDLIGHT-99': 19,
    'ODDWEEK-95': 0,
    'PARALLAX-37': 0,
    'PARCEL-90': 20,
    'PARVALUE-94': 0,
    'PETTY-25': 0,
    'PINCH-52': 0,
    'PORTAGE-79': 0,
    'PRESSBOX-74': 21,
    'RAVEL-12': 22,
    'RELIEF-04': 0,
    'RESERVE-64': 0,
    'RIGBAY-91': 0,
    'ROUNDBELL-75': 0,
    'RUSHES-03': 0,
    'SALON-06': 0,
    'SCENESHOP-44': 0,
    'SHELFTEST-93': 0,
    'SHOEBOX-36': 0,
    'SIDECANON-45': 0,
    'SIDECAR-08': 0,
    'SIEVE-50': 0,
    'SIGHTLINE-73': 0,
    'SIXTOP-56': 0,
    'SNAGLIST-86': 0,
    'SPLICE-01': 0,
    'SPLITSHEET-24': 0,
    'SPLITTIME-70': 23,
    'SWITCHYARD-76': 24,
    'THIRDPLACE-61': 0,
    'THUMBPRINT-81': 0,
    'TIEBREAK-97': 25,
    'TOPLINE-30': 26,
    'TOUCHLINE-41': 0,
    'TURNAROUND-12': 0,
    'TWENTY-43': 0,
    'The Backrooms': 0,
    'VARIANT-89': 0,
    'VESPER-04': 0,
    'WAYBILL-39': 0,
}

def rear_bearing(b,room,back,out,obs):
    rid=room["id"]
    if rid=="GRAIN-02":
        b.connections.append({"room_id":rid,"status":"original-registered-support"});return
    route=pick_route(b,room,back,out,obs)
    if route is None:
        b.connections.append({"room_id":rid,"status":"clearance-unresolved"});return
    _,path,at,span,side=route
    s=b.part("Room rear bearing / "+rid,"shared/suspended_anchor_node")
    s.room=rid
    for part,(a,q) in enumerate(zip(path,path[1:])):
        vec=q-a
        if vec.length<.06:continue
        s.beam(a,q,.48,.33,"steel")
        s.beam(a+UP*.17,q+UP*.17,.55,.066,"lip")
        # The undercut web is detailed only in the measured free volume.
        drop=.24 if vec.length<4 else min(.78,vec.length*.08)
        bot=UP*drop
        if clear(a-bot,q-bot,obs,.15):
            s.beam(a-bot,q-bot,.29,.145,"steel")
            panels=max(1,min(4,round(vec.length/2.3)))
            for i in range(panels):
                top=a+vec*((i+.06)/panels)-UP*.06
                lower=a+vec*((i+.85)/panels)-bot
                s.beam(top,lower,.105,.135,"lip")
        if vec.length>1.7:
            left=vec.cross(UP)
            if left.length>.01:
                left.normalize();offset=left*.275
                pa=a+vec*.10+offset;pb=q-vec*.09+offset
                if clear(pa,pb,obs,.058):s.tube(pa,pb,.042,"copper",8)
        if part<len(path)-2:s.tube(q-UP*.15,q+UP*.17,.20,"steel",10)
    heel=path[-1];toe=at+out*.14
    s.beam(heel-side*span*.5,heel+side*span*.5,.36,.26,"steel")
    measured=SEAT_PROFILES[SEAT_ASSIGNMENTS[rid]] if rid in SEAT_ASSIGNMENTS else [
        (.1,sign*span*.385,0,"Unsurveyed mock fixture") for sign in (-1,1)]
    measured_points=[]
    for advance,lateral,rise,receiver in measured:
        base=at+out*advance+side*lateral
        upper=base+UP*rise
        axis=side*lateral
        s.beam(heel+axis,base-UP*.195,.31,.20,"basalt")
        s.beam(base-out*.17-UP*.183,base+out*.1-UP*.183,.34,.15,"lip")
        # A local bearing post reaches the room's actual underside, where an
        # irregular room is elevated above the global envelope datum.
        if rise>.085:
            s.tube(base-UP*.12,upper-UP*.048,.123,"steel",12)
            s.tube(upper-UP*.133,upper-UP*.052,.155,"copper",12)
        s.tube(base-UP*.135,upper-UP*.035,.11,"steel",12)
        # This small tolerance deliberately keys into the receiving solid.
        s.beam(upper-out*.105-UP*.022,upper+out*.105-UP*.022,.228,.100,"lip")
        measured_points.append({"mesh":receiver,"underside_world":[round(float(v),4) for v in b.frame@upper],
                                "key_depth_m":.028})
    conv=lambda v:[round(float(a),4) for a in b.frame@v]
    b.connections.append({"room_id":rid,"status":"connected","structure":s.title,"bearing_center_world":conv(at),
                          "rear_keepout":"1.8 m measured door corridor; other room envelopes expanded by 0.31 m for carrier",
                          "core_to_rear_polyline_world":[conv(p) for p in path],"rear_spreader_m":round(span,3),"evaluated_room_seats":measured_points})

def add_campus(campus,collection):
    """Create editable structure in the supplied collection and return a JSON receipt."""
    b=Campus(campus,collection)
    if b.key not in LANDMARKS:raise ValueError("Unknown production-map campus: "+b.key)
    backbone(b);LANDMARKS[b.key](b)
    for s in b.parts:
        for p in s.points:
            if any(p[i]<b.minimum[i]-.001 or p[i]>b.maximum[i]+.001 for i in range(3)):
                raise ValueError(f"{b.key} {s.title} exceeds reserved core at {list(p)}")
    obs=obstacles(b)
    for r,rear,out in b.rooms:rear_bearing(b,r,rear,out,obs)
    world_min=Vector((1e8,1e8,1e8));world_max=-world_min
    for s in b.parts:
        mesh_object=s.finish()
        if not mesh_object:continue
        if hasattr(s,"room"):
            mesh_object["room_id"]=s.room;mesh_object["attachment_role"]="rear_load_bearing"
        for local in s.points:
            world=b.frame@local
            for i in range(3):
                world_min[i]=min(world_min[i],world[i]);world_max[i]=max(world_max[i],world[i])
    def rounded(v):return [round(float(a),4) for a in v]
    return {"campus_id":b.key,"source_modules":["campus/"+b.key+"/"+x for x in CAMPUS_MODULES[b.key]],
            "parts":len(b.parts),"solids":sum(s.solids for s in b.parts),
            "vertices":sum(len(s.points) for s in b.parts),"architecture_bounds_world":[rounded(world_min),rounded(world_max)],
            "core_meshes_inside_reserved_bounds":True,"room_connections":b.connections}

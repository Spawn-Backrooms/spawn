import bpy, math, random, json, os, sys, argparse
import numpy as np
from mathutils import Vector, Matrix
from pathlib import Path
ROOT_DIR = Path(__file__).resolve().parent
OUT = ROOT_DIR.parent / 'spawn-asset-master'
OUT.mkdir(exist_ok=True)
TEX = OUT / 'textures'
TEX.mkdir(exist_ok=True)
sys.path.insert(0,str(ROOT_DIR))
rng = random.Random(1492)

def srgb(v):
    return v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4
def hexcol(s):
    return tuple(srgb(int(s[i:i+2],16)/255) for i in (1,3,5))
GREEN=hexcol('#4CFFA9')

def reset():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for data in list(bpy.data.materials): bpy.data.materials.remove(data)
    for data in list(bpy.data.images):
        if data.name not in ('Render Result','Viewer Node'): bpy.data.images.remove(data)

def noise_field(n, cells, seed):
    r=np.random.default_rng(seed)
    grid=r.random((cells,cells)).astype(np.float32)
    axis=np.arange(n,dtype=np.float32)*cells/n
    ix=np.floor(axis).astype(int)
    t=axis-ix
    t=t*t*(3-2*t)
    a=grid[ix[:,None]%cells,ix[None,:]%cells]
    b=grid[(ix[:,None]+1)%cells,ix[None,:]%cells]
    c=grid[ix[:,None]%cells,(ix[None,:]+1)%cells]
    d=grid[(ix[:,None]+1)%cells,(ix[None,:]+1)%cells]
    return (a*(1-t[:,None])+b*t[:,None])*(1-t[None,:])+(c*(1-t[:,None])+d*t[:,None])*t[None,:]

def image_map(name, rgb, noncolor=False):
    h,w=rgb.shape[:2]
    rgba=np.ones((h,w,4),dtype=np.float32)
    rgba[:,:,:3]=rgb if rgb.ndim==3 else rgb[:,:,None]
    im=bpy.data.images.new(name,width=w,height=h,alpha=False,float_buffer=False)
    if noncolor: im.colorspace_settings.name='Non-Color'
    im.pixels.foreach_set(rgba.ravel())
    im.filepath_raw=str(TEX/(name+'.png'))
    im.file_format='PNG'
    im.save()
    im.pack()
    return im

def generate_maps():
    n=1536
    coarse=noise_field(n,8,312)
    medium=noise_field(n,37,815)
    fine=noise_field(n,280,314)
    grain=np.random.default_rng(419).random((n,n)).astype(np.float32)
    height=.26*coarse+.26*medium+.16*fine+.045*grain
    pits=np.clip((grain-.965)*28,0,1)*np.clip((fine-.28)*3,0,1)
    height-=pits*.08
    value=np.clip(.38+(coarse-.5)*.11+(medium-.5)*.08+(fine-.5)*.055+(grain-.5)*.035-pits*.055,.20,.53)
    concrete=image_map('concrete_base',np.stack([value*1.012,value*1.0,value*.97],2))
    rough=image_map('concrete_rough',np.repeat((.76+.18*medium)[:,:,None],3,2),True)
    dx=np.roll(height,-1,axis=1)-np.roll(height,1,axis=1)
    dy=np.roll(height,-1,axis=0)-np.roll(height,1,axis=0)
    norm=np.stack([-dx*2.1,-dy*2.1,np.ones_like(height)],2)
    norm/=np.sqrt((norm**2).sum(2,keepdims=True))
    normal=image_map('concrete_normal',(norm+1)*.5,True)
    yy,xx=np.mgrid[0:n,0:n].astype(np.float32)/n
    woodgrain=(np.sin((xx*120+medium*1.2)*math.pi*2)+1)*.5
    wval=.32+(coarse-.5)*.06+(medium-.5)*.04+(woodgrain-.5)*.055
    wood=image_map('ash_timber_base',np.stack([wval*1.08,wval*.98,wval*.84],2))
    return {'concrete':concrete,'rough':rough,'normal':normal,'wood':wood}

def material(name, color, metallic=0, rough=.5, emission=0):
    m=bpy.data.materials.new(name);m.use_nodes=True
    b=m.node_tree.nodes.get('Principled BSDF')
    c=hexcol(color) if isinstance(color,str) else color
    b.inputs['Base Color'].default_value=(*c,1)
    b.inputs['Metallic'].default_value=metallic
    b.inputs['Roughness'].default_value=rough
    if emission:
        b.inputs['Emission Color'].default_value=(*c,1)
        b.inputs['Emission Strength'].default_value=emission
        m['emission_srgb']='#4CFFA9'
    m.diffuse_color=(*c,1)
    return m

def make_mats(maps):
    mats={
        'concrete':material('MAT_Concrete_Natural','#666760',0,.84),
        'metal':material('MAT_Gunmetal','#45494a',.78,.38),
        'dark':material('MAT_BlackenedSteel','#15191a',.68,.4),
        'steel':material('MAT_BrushedSteel','#787c79',.83,.48),
        'copper':material('MAT_Copper_NonEmissive','#ab6b43',.93,.29),
        'green':material('MAT_SPAWN_4CFFA9_Emitter','#4CFFA9',0,.3,1.0),
        'glass':material('MAT_DarkGlass','#263a32',.08,.12),
        'ink':material('MAT_CharcoalInk','#202523',0,.8),
        'paper':material('MAT_WarmGrayPaper','#bdbdb0',0,.88),
        'wood':material('MAT_AshTimber','#676253',0,.66),
        'fabric':material('MAT_GraphiteUpholstery','#343734',0,.96),
    }
    for key in ['concrete','wood']:
        m=mats[key]; nt=m.node_tree; bs=nt.nodes.get('Principled BSDF')
        t=nt.nodes.new('ShaderNodeTexImage');t.image=maps[key];t.interpolation='Linear'
        nt.links.new(t.outputs['Color'],bs.inputs['Base Color'])
        if key=='concrete':
            rt=nt.nodes.new('ShaderNodeTexImage');rt.image=maps['rough']
            nt.links.new(rt.outputs['Color'],bs.inputs['Roughness'])
            nm=nt.nodes.new('ShaderNodeTexImage');nm.image=maps['normal']
            ns=nt.nodes.new('ShaderNodeNormalMap');ns.inputs['Strength'].default_value=.48
            nt.links.new(nm.outputs['Color'],ns.inputs['Color'])
            nt.links.new(ns.outputs['Normal'],bs.inputs['Normal'])
    glass=mats['glass'].node_tree.nodes.get('Principled BSDF')
    glass.inputs['Transmission Weight'].default_value=.32
    glass.inputs['IOR'].default_value=1.45
    return mats

class API:
    def __init__(self,mats):
        self.mat=mats
        self.root=None
        candidates=[ROOT_DIR/'fonts'/'DejaVuSansMono.ttf',Path('/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf')]
        font_path=next((p for p in candidates if p.exists()),None)
        self.font=bpy.data.fonts.load(str(font_path)) if font_path else bpy.data.fonts.get('Bfont')
        self.root=self.group('SPAWN_SPLICE_01')
        self.root['asset_id']='spawn.splice-01.master.v1'
        self.root['asset_status']='reference reconstruction; fidelity under review'
    def parent(self,obj,p):
        def current_world(o):
            if o.parent is None:return o.matrix_basis.copy()
            return current_world(o.parent) @ o.matrix_parent_inverse @ o.matrix_basis
        matrix=current_world(obj)
        parent_matrix=current_world(p) if p is not None else Matrix.Identity(4)
        obj.parent=p
        obj.matrix_parent_inverse=parent_matrix.inverted()
        obj.matrix_basis=matrix
        return obj
    def group(self,name):
        o=bpy.data.objects.new(name,None);bpy.context.collection.objects.link(o)
        if self.root is not None:o.parent=self.root
        o.empty_display_size=.18
        return o
    def assign(self,obj,mat):
        if isinstance(mat,str):mat=self.mat[mat]
        obj.data.materials.append(mat)
        if self.root:self.parent(obj,self.root)
        return obj
    def box(self,name,loc,dims,mat,bevel=.04):
        x,y,z=(d/2 for d in dims)
        verts=[(-x,-y,-z),(x,-y,-z),(x,y,-z),(-x,y,-z),(-x,-y,z),(x,-y,z),(x,y,z),(-x,y,z)]
        faces=[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
        me=bpy.data.meshes.new(name);me.from_pydata(verts,[],faces);me.update()
        o=bpy.data.objects.new(name,me);bpy.context.collection.objects.link(o);o.location=loc
        self.assign(o,mat); self.uv(o)
        if bevel and min(dims)>.006:
            b=o.modifiers.new('MachinedEdge','BEVEL');b.width=min(bevel,min(dims)*.20);b.segments=3
            b.affect='EDGES'
            n=o.modifiers.new('FaceNormals','WEIGHTED_NORMAL');n.keep_sharp=True;n.weight=50
        return o
    def uv(self,obj,scale=2.5):
        mesh=obj.data
        if not mesh.uv_layers:mesh.uv_layers.new(name='UVMap')
        uv=mesh.uv_layers.active.data
        for poly in mesh.polygons:
            n=poly.normal
            axis=max(range(3),key=lambda a:abs(n[a]))
            axes=[i for i in range(3) if i!=axis]
            for li in poly.loop_indices:
                v=mesh.vertices[mesh.loops[li].vertex_index].co
                uv[li].uv=(v[axes[0]]/scale,v[axes[1]]/scale)
    def cyl(self,name,loc,radius,depth,mat,axis='Z',vertices=32):
        n=vertices
        verts=[(radius*math.cos(i*2*math.pi/n),radius*math.sin(i*2*math.pi/n),z) for z in [-depth/2,depth/2] for i in range(n)]
        faces=[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]+[tuple(reversed(range(n))),tuple(range(n,2*n))]
        me=bpy.data.meshes.new(name);me.from_pydata(verts,[],faces);me.update()
        o=bpy.data.objects.new(name,me);bpy.context.collection.objects.link(o);o.location=loc
        if axis.upper()=='X':o.rotation_euler[1]=math.pi/2
        elif axis.upper()=='Y':o.rotation_euler[0]=math.pi/2
        self.assign(o,mat);self.uv(o)
        b=o.modifiers.new('RimBevel','BEVEL');b.width=min(.012,radius*.12,depth*.13);b.segments=2
        n=o.modifiers.new('FaceNormals','WEIGHTED_NORMAL');n.keep_sharp=True
        return o
    def pipe(self,name,points,radius,mat):
        c=bpy.data.curves.new(name,'CURVE');c.dimensions='3D';c.resolution_u=14
        if len(points)>12:
            s=c.splines.new('POLY');s.points.add(len(points)-1)
            for p,co in zip(s.points,points):p.co=(*co,1)
        else:
            s=c.splines.new('BEZIER');s.bezier_points.add(len(points)-1)
            for p,co in zip(s.bezier_points,points):
                p.co=co;p.handle_left_type='AUTO';p.handle_right_type='AUTO'
        c.bevel_depth=radius;c.bevel_resolution=3;c.use_fill_caps=True
        o=bpy.data.objects.new(name,c);bpy.context.collection.objects.link(o)
        self.assign(o,mat);return o
    def text(self,name,body,loc,size,mat,rotation=(math.pi/2,0,0)):
        c=bpy.data.curves.new(name,'FONT');c.body=body;c.size=size;c.extrude=.0018;c.bevel_depth=.0006;c.font=self.font
        c.align_y='CENTER';c.space_character=1.10
        o=bpy.data.objects.new(name,c);bpy.context.collection.objects.link(o);o.location=loc;o.rotation_euler=rotation
        self.assign(o,mat);return o
    def mesh(self,name,verts,faces,mat,bevel=.02):
        me=bpy.data.meshes.new(name);me.from_pydata(verts,[],faces);me.update()
        o=bpy.data.objects.new(name,me);bpy.context.collection.objects.link(o);self.assign(o,mat);self.uv(o)
        if bevel:
            b=o.modifiers.new('CastEdge','BEVEL');b.width=bevel;b.segments=3
            n=o.modifiers.new('FaceNormals','WEIGHTED_NORMAL');n.keep_sharp=True
        return o

def ring_frame(api,name,outer,inner,yfront,yback,mat):
    verts=[(x,y,z) for y in [yfront,yback] for loop in [outer,inner] for x,z in loop]
    n=len(outer); faces=[]
    for i in range(n):
        j=(i+1)%n
        faces.extend([(i,j,n+j,n+i),(2*n+i,3*n+i,3*n+j,2*n+j),(i,2*n+i,2*n+j,j),(n+i,n+j,3*n+j,3*n+i)])
    return api.mesh(name,verts,faces,mat,.025)

def make_shell(api):
    g=api.group('01_ARCHITECTURE')
    def box(name,loc,dims,mat='concrete',bevel=.035):
        return api.parent(api.box('ARCH_'+name,loc,dims,api.mat[mat],bevel),g)
    box('Foundation',(0,-.1,.0),(10.85,6.25,.48))
    box('BaseLowerFlange',(0,-.05,-.3),(10.55,6.05,.16),'dark',.025)
    # Deliberately asymmetrical, broad cutaway facade with cast-concrete shoulders.
    outer=[(-5.43,.0),(4.78,.0),(5.45,.67),(5.45,3.79),(4.58,4.65),(-4.74,4.65),(-5.43,3.95),(-5.43,.0)]
    inner=[(-4.96,.43),(4.44,.43),(4.98,.90),(4.98,3.63),(4.35,4.19),(-4.51,4.19),(-4.96,3.73),(-4.96,.43)]
    # Remove repeated corner for clean non-degenerate frame topology.
    outer=outer[:-1];inner=inner[:-1]
    frame=ring_frame(api,'ARCH_FrontCastFrame',outer,inner,-3.27,-2.91,api.mat['concrete']);api.parent(frame,g)
    inner2=[(x*.989,(z-2.3)*.985+2.3) for x,z in inner]
    trim=ring_frame(api,'ARCH_InnerSteelReveal',inner,inner2,-3.18,-2.66,api.mat['dark']);api.parent(trim,g)
    box('RoofMain',(0,.0,4.57),(10.40,5.60,.30))
    box('RoofRaised',(0,1.15,4.79),(8.45,2.8,.22))
    # The reference has a heavy shoulder and a raised left foreground parapet,
    # not a single uniform shoebox. These remain separate, editable cast pieces.
    box('LeftServiceShoulder',(-5.22,-.52,3.46),(.72,3.95,2.18))
    box('LeftServiceShoulderTop',(-5.19,-.51,4.60),(.87,4.06,.16),'concrete',.018)
    box('LeftThresholdParapet',(-4.12,-3.35,.56),(1.75,.58,.70),'concrete',.028)
    box('LeftThresholdParapetCap',(-4.12,-3.34,.94),(1.79,.61,.09),'metal',.012)
    for x in [-4.77,-4.22,-3.60]:
        for z in [.41,.74]:
            api.parent(api.cyl('ARCH_ParapetTie',(x,-3.65,z),.029,.015,api.mat['dark'],'Y',16),g)
    for side in [-1,1]:
        for j in range(3):
            box(f'Wall_{side}_{j}',(side*5.12,-1.88+j*1.99,2.35),(.40,1.96,4.25))
        box(f'FootingRail_{side}',(side*5.30,.12,-.08),(.30,5.90,.65),'concrete')
        box(f'InnerSideTrim_{side}',(side*4.88,.15,4.14),(.16,5.50,.14),'metal')
    for ix in range(6):
        for iz in range(2):
            x=-4.32+ix*1.72; z=1.34+iz*2.04
            box(f'BackCastPanel_{ix}_{iz}',(x,2.71,z),(1.695,.25,2.015))
            for sx in [-.62,.62]:
                for sz in [-.78,.78]:
                    o=api.cyl(f'ARCH_TieHole_{ix}_{iz}_{sx}_{sz}',(x+sx,2.574,z+sz),.026,.008,api.mat['dark'],'Y',16);api.parent(o,g)
    # Individual timber strips with staggered joins, under a cast-concrete perimeter.
    for i in range(38):
        x=-4.81+i*.26; split=-.9+(i%3)*.70
        for j,(ya,yb) in enumerate([(-2.94,split),(split+.025,2.49)]):
            box(f'Timber_{i}_{j}',(x,(ya+yb)/2,.284),(.247,yb-ya,.075),'wood',.006)
    box('FrontThreshold',(0,-2.98,.30),(9.7,.24,.14),'metal',.015)
    # Cast seams, recessed fasteners, plates and physically layered structure.
    for x in [-4.95,-3.65,-2.4,-.8,.9,2.8,4.1,4.94]:
        for z in [.16,4.43]:
            o=api.cyl('ARCH_FacadeTie',(x,-3.282,z),.040,.012,api.mat['dark'],'Y',20);api.parent(o,g)
            o=api.cyl('ARCH_FacadeTieCore',(x,-3.292,z),.020,.014,api.mat['metal'],'Y',12);api.parent(o,g)
    for side in [-1,1]:
        for z in [.72,1.18,2.0,2.95,3.55]:
            box(f'CornerPlate_{side}_{z}',(side*5.35,-3.32,z),(.13,.04,.28),'metal',.008)
            for dz in [-.085,.085]:
                api.parent(api.cyl('ARCH_CornerBolt',(side*5.35,-3.35,z+dz),.026,.018,api.mat['steel'],'Y',6),g)
    # Sign belongs to the front upper-left frame; geometry is independent of lighting.
    box('Nameplate',(-2.90,-3.32,4.42),(3.60,.115,.66),'dark',.04)
    api.parent(api.text('ARCH_Name','SPLICE-01',(-4.48,-3.385,4.40),.48,api.mat['green']),g)
    for x in [-4.56,-1.24]:
        box('NameCornerH',(x+(.08 if x<0 else -.08),-3.388,4.65),(.14,.02,.027),'green',.004)
    box('NameCornerV',(-4.56,-3.388,4.58),(.025,.02,.16),'green',.004)
    api.parent(api.text('ARCH_Serial','BACKROOM / FILM & VISUAL',(-.74,-3.300,4.39),.085,api.mat['paper']),g)
    # Embedded cable runs in the ceiling. The visible emitters stay canonical green.
    for j,x in enumerate([-3.6,-1.8,0,1.8,3.6]):
        box(f'CeilingChannel_{j}',(x,-.25,4.33),(.055,5.0,.065),'dark',.008)
        box(f'LuminaireHousing_{j}',(x,-.6,4.22),(.12,2.7,.10),'metal',.014)
        box(f'LuminaireGreen_{j}',(x,-.6,4.163),(.075,2.58,.012),'green',.003)
    return g

def make_roof(api):
    g=api.group('02_ROOF_SERVICES')
    def box(n,l,d,m='metal',b=.025):return api.parent(api.box('ROOF_'+n,l,d,api.mat[m],b),g)
    # A stepped, left-heavy concrete service crown controls the silhouette.
    # Deck plates and conduits occupy distinct levels instead of a row of HVAC boxes.
    blocks=[(-4.06,-.30,1.96,3.65,.84,4.72),
            (-3.81,1.09,1.48,1.43,.48,5.56),
            (-2.51,1.34,1.02,1.77,.30,4.92),
            (2.82,1.49,1.67,1.61,.43,4.92),
            (4.21,.40,.68,2.02,.68,4.72)]
    for i,(x,y,w,d,h,base) in enumerate(blocks):
        box(f'UtilityBlock_{i}',(x,y,base+h/2),(w,d,h),'concrete',.022)
        box(f'Lid_{i}',(x,y,base+h+.034),(w+.07,d+.07,.068),'dark',.012)
        # Panel seams, recessed ties and a service label articulate actual construction.
        if i==0:
            box('LeftCrownSeam',(x-.10,y-d/2-.008,base+h/2),(.014,.012,h-.08),'dark',.002)
        for sx in [-.35,.35]:
            for zz in [base+.14,base+h-.14]:
                api.parent(api.cyl('ROOF_CastTie',(x+sx*w,y-d/2-.016,zz),.026,.014,api.mat['dark'],'Y',16),g)
        if i in [1,2,3,4]:
            for k in range(7):
                box(f'Vent_{i}_{k}',(x-w*.36+k*w*.12,y-d/2-.025,base+h*.51),(.026,.025,h*.54),'dark',.002)
    # Ribbed low utility trays fill the near roof without competing with the sign.
    for i,(x,y,w,d) in enumerate([(-1.52,-.95,1.82,1.23),(.54,-1.14,1.52,1.25),(2.40,-.93,1.12,1.47)]):
        box(f'TrayBase_{i}',(x,y,4.78),(w,d,.10),'dark',.014)
        for j in range(9):
            box(f'TrayFin_{i}_{j}',(x-w*.43+j*w*.108,y,4.86),(.032,d-.08,.13),'metal',.005)
    # Bundled square-bend conduits track the crown and then step down to the trays.
    for j in range(3):
        x=-4.72+j*.15
        pts=[(x,-1.87,4.82),(x,-1.87,5.75),(x,-.04,5.75),(-2.86+j*.15,-.04,5.75),(-2.86+j*.15,-.04,5.07),(-1.68+j*.15,-.04,5.07)]
        api.parent(api.pipe('ROOF_LeftSteppedConduit',pts,.027,api.mat['metal']),g)
    for j in range(3):
        y=.17+j*.14
        pts=[(-2.68,y,5.06),(-1.64,y,5.06),(1.50,y,4.99),(3.58,y,4.99),(3.86,y,5.28)]
        api.parent(api.pipe('ROOF_CrossDeckConduit',pts,.025,api.mat['metal']),g)
    for x in [-4.86,4.81]:
        for y in [-1.75,.1,2.04]:
            api.parent(api.cyl('ROOF_RailBracket',(x,y,4.83),.026,.24,api.mat['metal']),g)
        api.parent(api.pipe('ROOF_LowPerimeterPipe',[(x,-1.92,4.96),(x,2.22,4.96)],.028,api.mat['metal']),g)
    for x,y,base,h in [(-3.72,1.20,6.08,.81),(3.05,1.58,5.42,.62)]:
        box('AntennaShoe',(x,y,base-.045),(.22,.22,.09),'metal',.012)
        api.parent(api.cyl('ROOF_AntennaMast',(x,y,base+h/2),.015,h,api.mat['metal']),g)
        for z in [base+h*.45,base+h*.82]:
            api.parent(api.pipe('ROOF_AntennaCross',[(x-.12,y,z),(x+.12,y,z)],.008,api.mat['metal']),g)
    # Deliberate underslung structural depth and rear connectors.
    for x in [-4.2,-2.25,.4,2.65,4.3]:
        box('UnderSpar',(x,.1,-.60),(.32,4.6,.55),'dark')
    for x in [-4.5,3.8]:
        box('UnderUtility',(x,-.4,-.90),(1.0,1.55,.75),'metal')
        for j in range(4):
            box('UnderVent',(x-.32+j*.20,-1.19,-.9),(.035,.027,.35),'dark',.003)
        box('UnderServiceFace',(x,-1.22,-.91),(.72,.06,.56),'dark',.012)
        for j in range(3):
            box('UnderStatusLamp',(x-.23+j*.11,-1.26,-.76),(.04,.025,.07),'green',.004)
    return g

def point_light(name,loc,color,energy,parent=None):
    d=bpy.data.lights.new(name,'POINT');d.color=color;d.energy=energy;d.shadow_soft_size=.28
    o=bpy.data.objects.new(name,d);bpy.context.collection.objects.link(o);o.location=loc
    if parent:o.parent=parent
    return o

def make_plant(api):
    g=api.group('INT_FICUS_PROP')
    leafmat=material('MAT_FicusNatural','#647249',0,.82)
    soil=material('MAT_Soil','#302b24',0,.99)
    base=(-4.20,-1.40)
    api.parent(api.cyl('INT_FicusPot',(base[0],base[1],.53),.245,.46,api.mat['dark'],vertices=32),g)
    api.parent(api.cyl('INT_FicusSoil',(base[0],base[1],.762),.218,.018,soil,vertices=24),g)
    api.parent(api.pipe('INT_FicusTrunk',[(base[0],base[1],.77),(base[0]+.04,base[1],1.45),(base[0]-.02,base[1]+.06,2.17)],.022,api.mat['wood']),g)
    for i in range(21):
        a=i*2.399;z=1.05+(i%7)*.18;spread=.25+.12*((i*3)%5)/4
        end=Vector((base[0]+math.cos(a)*spread,base[1]+math.sin(a)*spread,z+.16))
        start=Vector((base[0],base[1],z-.04))
        api.parent(api.pipe('INT_FicusBranch',[tuple(start),tuple((start+end)/2+Vector((0,0,.06))),tuple(end)],.0075,api.mat['wood']),g)
        for j in range(3):
            p=end+Vector((math.cos(a+.6*j)*.08,math.sin(a+.6*j)*.08,.055*j))
            along=Vector((math.cos(a+.4*j),math.sin(a+.4*j),.55+.16*(j%2))).normalized()*.32
            across=Vector((-math.sin(a+.4*j),math.cos(a+.4*j),.15*math.sin(i))).normalized()*.085
            verts=[tuple(p-along*.20),tuple(p+along*.30+across),tuple(p+along),tuple(p+along*.30-across),tuple(p+along*.36+Vector((0,0,.035)))]
            o=api.mesh('INT_FicusLeaf',verts,[(0,1,4),(1,2,4),(2,3,4),(3,0,4)],leafmat,0);api.parent(o,g)
    return g
def area_light(name,loc,target,energy,size,color=(1,1,1)):
    d=bpy.data.lights.new(name,'AREA');d.energy=energy;d.shape='DISK';d.size=size;d.color=color
    o=bpy.data.objects.new(name,d);bpy.context.collection.objects.link(o);o.location=loc
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
    return o

def camera(name,loc,target,lens=56,ortho=None):
    d=bpy.data.cameras.new(name);o=bpy.data.objects.new(name,d);bpy.context.collection.objects.link(o)
    o.location=loc;o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
    d.lens=lens;d.clip_end=500
    if ortho:d.type='ORTHO';d.ortho_scale=ortho
    return o

def configure_scene(api):
    s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.device='CPU';s.cycles.samples=24
    s.cycles.use_denoising=False;s.cycles.max_bounces=6;s.cycles.transparent_max_bounces=4
    s.render.threads_mode='FIXED';s.render.threads=6
    s.world.use_nodes=True;s.world.node_tree.nodes['Background'].inputs['Color'].default_value=(.055,.06,.058,1)
    s.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.35
    s.view_settings.view_transform='Standard';s.view_settings.look='None';s.view_settings.exposure=-.12
    s.render.image_settings.file_format='PNG';s.render.image_settings.color_mode='RGBA';s.render.film_transparent=False
    s.render.resolution_x=1800;s.render.resolution_y=1300;s.render.resolution_percentage=100
    s.render.image_settings.color_depth='8'
    area_light('STUDIO_Key',(-8,-10,13),(0,0,2),1600,8)
    area_light('STUDIO_Fill',(8,-7,8),(0,0,2),1000,7)
    area_light('STUDIO_Rim',(2,6,10),(0,0,2),1700,6)
    area_light('STUDIO_Interior',(-1,-9,4),(0,1,2),750,7)
    lights=api.group('09_PRACTICAL_LIGHTS')
    for x in [-3.5,-1.5,.6,2.7]:
        point_light('PRACTICAL_SPAWN_GREEN',(x,-.5,4.0),GREEN,8,lights)
    cams={
        'hero':camera('CAM_Hero',(9.4,-30.5,7.8),(-.5,-.2,2.05),62),
        'front':camera('CAM_Front',(0,-29,4.0),(0,0,2.1),50,17.0),
        'rear':camera('CAM_Rear',(12,24,11),(0,0,1.7),56),
        'interior':camera('CAM_Interior',(1.8,-13,3.8),(-.2,.4,2.0),49),
        'ports':camera('CAM_Ports',(-12.5,-15,6.2),(-3.9,-1.4,1.6),60),
    }
    s.camera=cams['hero'];return cams

def descendants(obj):
    out=[obj]
    for child in obj.children:out+=descendants(child)
    return out

def manifest(api,ports):
    pts=[]
    dg=bpy.context.evaluated_depsgraph_get();tris=0;meshes=0
    for o in descendants(api.root):
        if o.type in ('MESH','CURVE','FONT'):
            e=o.evaluated_get(dg)
            me=e.to_mesh();me.calc_loop_triangles();tris+=len(me.loop_triangles);meshes+=1
            pts.extend([o.matrix_world @ v.co for v in me.vertices]);e.to_mesh_clear()
    v=np.array(pts)
    data={'asset_id':'spawn.splice-01.master.v1','revision':'reference_master_02','status':'reference reconstruction; not pixel-identical certification','units':'meters','authoring_coordinates':'Blender Z-up; front faces -Y','export_coordinates':'glTF +Y-up; front faces +Z','origin':'center of main base slab; slab underside is Z=-0.24 m','source_reference':'desktop concept plate / selected SPLICE-01 room','intentional_reference_changes':['Every visible practical/emissive light uses SPAWN #4CFFA9','No surrounding hive or product UI','People are omitted from the static environment asset'],'unseen_geometry':'rear and concealed construction inferred from visible architectural language','bounds_blender':{'min':v.min(0).tolist(),'max':v.max(0).tolist()},'evaluated_triangles':tris,'renderable_objects':meshes,'materials':len(bpy.data.materials),'emission_srgb':'#4CFFA9','copper_emissive':False,'texel_maps':[p.name for p in TEX.glob('*.png')],'ports':{k:list(o.location) if hasattr(o,'location') else o for k,o in (ports.get('anchors',{}) if isinstance(ports,dict) else {}).items()},'validation':{}}
    return data

def export_model(api,parts,data):
    # Save editable source before converting font/curve objects for portable export.
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'splice-01-master.blend'))
    # Evaluate every curve once before mutating the scene. Operator-based per-object
    # conversion repeatedly recomputes the full scene and obscures real failures.
    dg=bpy.context.evaluated_depsgraph_get()
    replacements=[]
    for o in list(descendants(api.root)):
        if o.type in ('CURVE','FONT'):
            me=bpy.data.meshes.new_from_object(o.evaluated_get(dg),preserve_all_data_layers=True,depsgraph=dg)
            replacements.append((o,me))
    for o,me in replacements:
        name=o.name;o.name=name+'_SOURCE_CONVERTED'
        new=bpy.data.objects.new(name,me)
        for collection in o.users_collection:collection.objects.link(new)
        new.parent=o.parent;new.matrix_parent_inverse=o.matrix_parent_inverse.copy();new.matrix_basis=o.matrix_basis.copy()
        for key in o.keys():new[key]=o[key]
        for child in list(o.children):child.parent=new
        bpy.data.objects.remove(o,do_unlink=True)
    bpy.context.view_layer.update()
    def exp(path,obs):
        bpy.ops.object.select_all(action='DESELECT')
        for o in obs:o.select_set(True)
        bpy.context.view_layer.objects.active=api.root
        bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',use_selection=True,export_yup=True,export_apply=True,export_animations=False,export_cameras=False,export_lights=True,export_extras=True,export_materials='EXPORT',export_image_format='AUTO')
    exp(OUT/'splice-01.glb',descendants(api.root))
    for k,g in parts.items():
        if isinstance(g,bpy.types.Object):
            original=g.location.copy()
            socket=data['ports'].get(k.replace('port-','').upper())
            if socket:g.location-=Vector(socket)
            bpy.context.view_layer.update()
            exp(OUT/(k.lower().replace('_','-')+'.glb'),descendants(g))
            g.location=original
            bpy.context.view_layer.update()
    (OUT/'asset-manifest.json').write_text(json.dumps(data,indent=2))
    print('ASSET_EXPORT_COMPLETE',json.dumps({'triangles':data['evaluated_triangles'],'objects':data['renderable_objects']}),flush=True)

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--render',default='hero');parser.add_argument('--samples',type=int,default=24);parser.add_argument('--width',type=int,default=1400);parser.add_argument('--export',action='store_true')
    args=parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    reset();print('TEXTURES_START',flush=True)
    maps=generate_maps();api=API(make_mats(maps));print('SHELL_START',flush=True)
    shell=make_shell(api);print('SHELL_DONE',flush=True)
    roof=make_roof(api);print('ROOF_DONE',flush=True)
    from interior import build_interior
    from ports import build_ports
    interior=build_interior(api);print('INTERIOR_DONE',flush=True)
    ports=build_ports(api);print('PORTS_DONE',flush=True)
    plant=make_plant(api)
    # Socket empties make integration deterministic without granting any authority.
    for key,co in ports['anchors'].items():
        n='Anchor_'+key
        o=api.group(n);o.location=co;api.parent(o,ports[key]);o['semantic']=n.replace('Anchor_','');o['direction_is_visual_only']=True
    cams=configure_scene(api);bpy.context.view_layer.update()
    s=bpy.context.scene;s.cycles.samples=args.samples;s.render.resolution_x=args.width;s.render.resolution_y=round(args.width*1300/1800)
    data=manifest(api,ports)
    if args.export:
        parts={}
        for key,value in ports.items():
            if isinstance(value,bpy.types.Object):parts['port-'+key.lower()]=value
        export_model(api,parts,data)
    else:
        bpy.ops.file.pack_all()
        bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'splice-01-master.blend'))
    for name in args.render.split(','):
        if name=='none':continue
        s.camera=cams[name];s.render.filepath=str(OUT/('splice-01-'+name+'.png'))
        print('RENDER_BEGIN',name,flush=True);bpy.ops.render.render(write_still=True);print('RENDER_DONE',name,flush=True)

if __name__=='__main__':main()


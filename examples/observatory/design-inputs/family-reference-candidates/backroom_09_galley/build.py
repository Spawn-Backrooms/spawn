"""Editable, metre-scale Galley concept. Run with Blender 4.3.2.
blender -b -t 2 -P build.py -- /path/to/backroom_09_galley
"""
import bpy
import json
import math
from pathlib import Path
from mathutils import Vector
import sys

out = Path(sys.argv[sys.argv.index("--") + 1]).resolve() if "--" in sys.argv else Path(__file__).resolve().parent
out.mkdir(exist_ok=True, parents=True)
(out / "views").mkdir(exist_ok=True)
req = json.loads((out / "requirements.json").read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene
s.unit_settings.system = "METRIC"
s.unit_settings.length_unit = "METERS"

def color(hex):
    c = [int(hex[i:i+2],16)/255 for i in (0,2,4)]
    return tuple(v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4 for v in c)

def mat(name, hex, metal=0, rough=.55, emit=0):
    m=bpy.data.materials.new(name)
    c=color(hex)
    m.diffuse_color=(*c, 1)
    m.use_nodes=True
    n=m.node_tree.nodes.get("Principled BSDF")
    for k,v in {"Base Color":(*c,1),"Metallic":metal,"Roughness":rough,"Emission Color":(*c,1),"Emission Strength":emit}.items():
        n.inputs[k].default_value=v
    return m
con=mat("Galley | natural neutral concrete","9D9990",0,.82)
copper=mat("Galley | natural copper, nonemissive","A67351",.58,.44)
iron=mat("Galley | charcoal hardware","25302D",.25,.54)
mint=mat("Galley | SPAWN practical #4CFFA9","4CFFA9",0,.48,1.15)
cream=mat("Galley | evidence cards","DCD2AD",0,.8)
dark=mat("Galley | oven glazing","303D3A",.33,.32)
heat=mat("Galley | pan and baked evidence","87573C",0,.8)
people=mat("Galley | scale models","647C72",0,.75)
people2=mat("Galley | scale models, alternate","777464",0,.75)

root=bpy.data.objects.new(req["rootNode"],None)
s.collection.objects.link(root)
root["authority"]="Schematic proposal only; no runtime or installation authority"
root["axis"]="Blender X width, Y depth, Z height; glTF (X, Z, -Y)"
groups={}
for name in ("Foundation","Outer shell","Cutaway removals","Extraction","Workstations","Evidence surfaces","Occupants","Exact source ports"):
    g=bpy.data.collections.new(name); s.collection.children.link(g); groups[name]=g
def put(o,n,m,g):
    o.name=n
    if m:o.data.materials.append(m)
    for c in list(o.users_collection):c.objects.unlink(o)
    groups[g].objects.link(o)
    o.parent=root
    return o

def box(n,x,y,z,w,d,h,m,g="Workstations",r=0,bevel=.025):
    bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z))
    o=bpy.context.object
    o.scale=(w,d,h)
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.rotation_euler.z=r
    if bevel:
        b=o.modifiers.new("Editable edge radius","BEVEL"); b.width=bevel;b.segments=2
    return put(o,n,m,g)
def rod(n,a,b,wd,dp,m,g):
    a,b=Vector(a),Vector(b)
    o=box(n,*((a+b)/2),wd,dp,(b-a).length,m,g)
    o.rotation_euler=(b-a).to_track_quat("Z","Y").to_euler()
    return o
def disk(n,x,y,z,r,h,m,g="Evidence surfaces",rotation=(0,0,0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=24,radius=r,depth=h,location=(x,y,z),rotation=rotation)
    return put(bpy.context.object,n,m,g)
def mark(n, x,y,z,w,d,h, m=mint):return box(n,x,y,z,w,d,h,m,"Evidence surfaces",bevel=.004)

# The front is open between structural piers in the shell; roofs expose views in the cutaway.
box("Concrete plinth",0,0,.20,8.20,6.60,.40,con,"Foundation",bevel=.045)
box("Graphite plinth shadow",0,0,.060,7.95,6.34,.12,iron,"Foundation")
for x in (-4.00,4.00):
    box("Outer rear return",x,1.62,1.93,.20,3.16,3.10,con,"Outer shell")
    box("Removable front return",x,-1.59,1.90,.20,3.18,3.02,con,"Cutaway removals")
for x in (-3.94,3.94):
    box("Front bearing pier",x,-3.10,1.72,.32,.32,2.64,con,"Cutaway removals")
box("Service spine shear wall",0,3.18,2.33,8.16,.24,3.86,con,"Outer shell")
box("Roof, aft service lantern",0,1.72,4.56,8.20,3.14,.48,con,"Cutaway removals",bevel=.045)
box("Roof, low front edge",0,-1.63,3.38,8.20,3.32,.58,con,"Cutaway removals",bevel=.045)
# Rear spine panel, louvers and wing support express the extractor's service access.
for x in (-3.82,3.82):
    box("Clerestory | upper roof bearing",x,1.57,3.86,.19,3.11,1.03,iron,"Cutaway removals")
for x in (-2.60,0,2.60):
    box("Rear service cassette | housing",x,3.213,2.64,1.87,.16,1.71,iron,"Outer shell")
    box("Rear service cassette | concrete infill",x,3.286,2.61,1.71,.022,1.48,con,"Outer shell")
    for j in range(5):
        box("Rear high exhaust louver",x,3.295,3.12+j*.086,1.49,.010,.034,copper,"Outer shell",bevel=.004)
for x in (-4.074,4.074):
    for y in (-2.47,-.83,.83,2.47):
        group="Outer shell" if y>0 else "Cutaway removals"
        box("Return wing | graphite reveal",x,y,1.72,.049,1.41,.028,iron,group,bevel=.004)
    box("Return wing | vertical edge trim",x,-.04,1.83,.04,.055,2.58,copper,"Cutaway removals",bevel=.025)
box("Graphite clerestory frame",0,-.02,3.99,7.70,.15,.74,iron,"Cutaway removals")
for x in (-3.07,-1.54,0,1.54,3.07):
    box("Copper clerestory mullion",x,-.14,3.98,.040,.09,.65,copper,"Cutaway removals")
box("Mint reveal under forward roof",0,-2.85,3.064,6.95,.10,.035,mint,"Cutaway removals")
box("Open blast shutter header",0,-3.11,2.96,7.60,.28,.22,iron,"Cutaway removals")
for x in (-3.72,3.72):
    box("Open blast shutter track",x,-3.08,1.67,.09,.12,2.30,copper,"Cutaway removals")

# Anchors are separate immutable empties; visual witness collars never change frames.
for a in req["ports"]:
    x,y,z=a["position"]
    o=bpy.data.objects.new(a["name"],None)
    groups["Exact source ports"].objects.link(o);o.parent=root
    o.location=(x,-z,y)
    assert a["rotation"] == [0,0,0,1]
    o.rotation_mode='QUATERNION';o.rotation_quaternion=(1,0,0,0)
    o.empty_display_size=.14
    o["source_glTF_position"]=a["position"]
    o["source_glTF_quaternion_xyzw"]=a["rotation"]
    o["role"]=a["name"].split("_",1)[1]
    rot=(0,math.pi/2,0) if o["role"] in ("IN","OUT") else (math.pi/2,0,0)
    disk(o["role"]+" witness collar",x,-z,y,.22,.12,iron,"Exact source ports",rot)
    disk(o["role"]+" witness face",x,-z,y,.145,.14,copper,"Exact source ports",rot)
    disk(o["role"]+" witness inset",x,-z,y,.055,.158,mint,"Exact source ports",rot)

# A broad extractor mass with brackets and a duct visibly joining the service spine.
box("Extractor aft header into service spine",.12,2.28,3.31,4.82,1.65,.38,iron,"Extraction",bevel=.06)
box("Extractor forward suction fascia",.12,1.45,3.24,5.32,.66,.36,copper,"Extraction",bevel=.07)
box("Collector duct into service spine",.12,2.62,3.66,1.05,1.03,.48,iron,"Extraction")
for x in (-2.08,2.29):
    rod("Extractor structural brace | wall to leading edge",(x,3.08,3.93),(x,1.31,3.25),.15,.15,copper,"Extraction")
    rod("Extractor shear transfer | rear plate",(x,3.02,2.97),(x,3.02,4.00),.24,.16,iron,"Extraction")
for x in (-1.80,-.83,.14,1.11,2.08):
    box("Extractor baffle",x,1.70,3.025,.68,.34,.026,iron,"Extraction")
box("Mint task light under copper hood",.12,1.18,3.034,4.42,.05,.032,mint,"Extraction")

# Thermal bays are separate bodies; each has a pan, its own panel and handle.
for i,x in enumerate((-2.75,-.96,.85,2.66),1):
    box(f"Thermal Bay {i} | cabinet",x,2.50,1.05,1.58,1.00,1.30,iron)
    box(f"Thermal Bay {i} | door",x,1.985,1.02,1.34,.072,.58,dark)
    box(f"Thermal Bay {i} | copper handle",x,1.927,1.31,1.03,.085,.068,copper)
    mark(f"Thermal Bay {i} | own status bar",x+.37,1.929,1.54,.24,.055,.026)
    box(f"Thermal Bay {i} | pan deck",x,2.25,1.74,1.43,.72,.085,con)
    box(f"Thermal Bay {i} | source pan",x,2.20,1.81,.71,.43,.062,copper)
    box(f"Thermal Bay {i} | pan well",x,2.20,1.84,.63,.35,.022,iron)

# DAYBREAK is a pair of dated photographic and measured-yield surfaces beside oven timings.
box("DAYBREAK | distinct evidence wall",0,3.012,2.33,5.20,.15,.99,iron,"Evidence surfaces")
for i,x in enumerate((-1.74,-.57,.60,1.77),1):
    mark(f"DAYBREAK | oven-specific timing board {i}",x,2.909,2.49,.90,.037,.48,cream)
    for j in range(3):
        mark(f"DAYBREAK | oven {i} timing row {j+1}",x-.22+j*.20,2.879,2.37+j*.092,.165,.019,.028,mint if j==2 else dark)
box("DAYBREAK | tray and photo desk",-2.89,-1.13,.90,1.77,1.52,1.01,iron)
box("DAYBREAK | tray and photo worktop",-2.89,-1.13,1.445,1.85,1.60,.10,con)
for x in (-3.39,-2.40):
    mark("DAYBREAK | reusable yield tray",x,-1.44,1.532,.75,.45,.065,copper)
    for n in range(3): disk("DAYBREAK | counted test portion",x-.20+n*.20,-1.44,1.586,.067,.075,heat)
mark("DAYBREAK | deck-mounted accepted bake display",-2.89,-.59,1.81,1.59,.14,.57,iron)
mark("DAYBREAK | accepted bake photo field",-2.89,-.682,1.85,1.40,.028,.39,cream)
for n in range(4): mark("DAYBREAK | illustrative bake photo silhouettes",-3.30+n*.25,-.702,1.81+(n%2)*.06,.17,.018,.15,heat)
mark("DAYBREAK | next shift acceptance slot",-2.89,-1.83,1.51,.67,.16,.04)

# EMBER island: three physically separated privacy bays with isolated card pockets and pans.
box("EMBER | prep island body",.45,-.88,.91,3.68,1.55,1.02,iron)
box("EMBER | prep island top",.45,-.88,1.455,3.90,1.69,.13,con)
for i,x in enumerate((-.74,.47,1.68),1):
    tag=f"EMBER | blind bay {i}"
    box(tag+" triage rail",x,-.87,1.54,1.08,1.47,.046,copper)
    mark(tag+" independent anonymous record",x,-1.34,1.598,.48,.29,.035,cream)
    mark(tag+" opaque record pocket",x,-1.02,1.649,.53,.30,.10,iron)
    mark(tag+" independent note and vote slot",x,-1.01,1.708,.32,.035,.024)
    disk(tag+" matched pan",x,-.49,1.624,.25,.11,copper)
    disk(tag+" sealed trial evidence",x,-.49,1.696,.197,.05,heat)
    mark(tag+" measurement token",x+.39,-.53,1.61,.13,.26,.045,cream)
for x in (-.13,1.08):
    box("EMBER | individual blind divider",x,-.88,1.805,.084,1.54,.57,iron)
box("EMBER | editor post-trial station",2.98,-.91,.98,.98,1.59,1.15,iron)
box("EMBER | post-trial station deck",2.98,-.91,1.585,1.1,1.69,.09,con)
mark("EMBER | retained minority note drawer",3.01,-1.24,1.68,.75,.37,.10,copper)
mark("EMBER | independent disclosure-choice key",3.01,-.72,1.68,.54,.24,.11,cream)
box("Memory | sealed edition cabinet",3.68,.64,.87,.56,.69,.94,iron)
box("Stewardship | release control shelf",-3.63,.59,.87,.62,.74,.94,iron)
mark("Stewardship | accepted tray review rail",-3.63,.59,1.36,.48,.54,.034)
box("Resources | dated measured-volume ledger",3.07,-2.15,.82,1.06,.18,.84,iron)
mark("Resources | batch and consumption strips",3.07,-2.04,1.09,.79,.02,.12,cream)

# Occupied scale proxies are separately removable; no representation of assigned participants.
def person(n,x,y,m):
    z=.40
    def ell(p,sc):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=8,radius=1,location=p)
        o=bpy.context.object;o.scale=sc;put(o,n,m,"Occupants")
    ell((x,y,z+1.14),(.20,.145,.29))
    ell((x,y,z+1.57),(.106,.105,.123))
    for i in (-1,1):
        rod(n,(x+i*.09,y,z+.06),(x+i*.09,y,z+.87),.11,.12,m,"Occupants")
        rod(n,(x+i*.185,y,z+1.28),(x+i*.21,y-.10,z+.93),.083,.09,m,"Occupants")
person("Scale proxy | baker",-2.65,-2.54,people)
person("Scale proxy | test cook",.62,-2.23,people2)
person("Scale proxy | editor",3.03,.44,people)
s.world=bpy.data.worlds.new("Galley | graphite review background")
bpy.ops.object.camera_add()
cam=bpy.context.object; cam.name="Galley | editable orthographic review camera"
s.camera=cam
s.render.engine="BLENDER_WORKBENCH"
shade=s.display.shading
shade.type='SOLID';shade.light='STUDIO';shade.studio_light='paint.sl'
shade.color_type='MATERIAL';shade.show_shadows=True;shade.show_cavity=True
shade.cavity_type='BOTH';shade.show_specular_highlight=True;shade.show_object_outline=False
shade.background_type='WORLD';s.world.color=(.032,.037,.035)
s.view_settings.view_transform="Standard"
s.render.image_settings.file_format='JPEG';s.render.image_settings.quality=89
s.render.resolution_x=900;s.render.resolution_y=630;s.render.resolution_percentage=100
camera_views={
 "front":((0,-16,2.40),(0,0,2.40),10.0,False,False),
 "rear":((0,16,2.40),(0,0,2.40),10.0,False,False),
 "side":((16,0,2.40),(0,0,2.40),8.3,False,False),
 "top":((0,0,18),(0,0,0),10.4,False,False),
 "isometric":((12,-16,10),(0,0,2.05),13.7,False,False),
 "occupied-cutaway":((10,-15,10.4),(0,.0,1.70),12.6,True,True),
 "hood-detail":((7,-9,6.2),(.12,2.04,2.54),7.1,True,False),
 "evidence-detail":((6,-9,9),(0,-1.06,1.31),7.5,True,False),
}
def camera(name):
    eye,target,span,cut,occupy=camera_views[name]
    cam.location=eye
    cam.rotation_euler=(Vector(target)-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.type="ORTHO";cam.data.ortho_scale=span
    groups["Cutaway removals"].hide_render=cut
    groups["Occupants"].hide_render=not occupy
camera("occupied-cutaway")
bpy.ops.wm.save_as_mainfile(filepath=str(out/"galley.blend"),compress=True)
for name in camera_views:
    camera(name);s.render.filepath=str(out/"views"/(name+".jpg"))
    bpy.ops.render.render(write_still=True)

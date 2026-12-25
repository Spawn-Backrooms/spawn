"""F02 paired visual bearing adapters. Stock Blender 4.3.2; dimensions in metres."""
import hashlib
import math
import struct
import bpy
from mathutils import Vector
UP=Vector((0,0,1))
SCHEMA='f02-measured-truss-1'
SADDLE='f02-profiled-spacer-1'


def norm(q):
    return Vector(q).normalized()


class RayMesh:
    def __init__(self,obj,world):
        self.obj=obj
        self.world=world.copy()
        self.inv=world.inverted()
        self.direction=self.inv.to_3x3()
        self.normal=self.direction.transposed()

    def hit(self,p,d):
        ok,x,n,face=self.obj.ray_cast(self.inv@p,(self.direction@d).normalized())
        if not ok:
            return None
        return self.world@x,(self.normal@n).normalized(),face,self.obj.name


def earliest(meshes,p,d):
    hits=[hit for obj in meshes if (hit:=obj.hit(p,d))]
    return min(hits,key=lambda hit:(hit[0]-p).dot(d)) if hits else None


def axes(row):
    f=norm(row['outward'])
    return UP.cross(f),f,Vector(row['back'])


def pad_frame(normal,right):
    n=norm(normal)
    t=(right-n*right.dot(n)).normalized()
    return t,n.cross(t).normalized()


def physical_geometry(d):
    """Generate identical world-space vertices/faces for private and public playback."""
    if d['schema']==SADDLE:
        size=d['grid_size']; n=size*size
        vertices=[Vector(v)-UP*d['shoe_key'] for v in d['grid_shoe']]+[Vector(v)+UP*.004 for v in d['grid_housing']]
        faces=[]
        for j in range(size-1):
            for i in range(size-1):
                k=j*size+i
                q=(k,k+1,k+size+1,k+size)
                faces.extend([tuple(reversed(q)),tuple(x+n for x in q)])
        boundary=list(range(size))+[i*size+size-1 for i in range(1,size)]+list(range(n-2,n-size-1,-1))+[i*size for i in reversed(range(1,size-1))]
        for k,j in zip(boundary,boundary[1:]+boundary[:1]):faces.append((k,j,j+n,k+n))
        return vertices,[tuple(reversed(face)) for face in faces]
    s,q=Vector(d['shoe']),Vector(d['housing'])
    front,right,n=norm(d['front']),norm(d['right']),norm(d['normal'])
    vertices,faces=[],[]
    def box(center,x,y,z):
        k=len(vertices)
        vertices.extend(center+x*a+y*b+z*c for a,b,c in
          [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)])
        winding=[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
        if x.cross(y).dot(z)<0:winding=[tuple(reversed(face)) for face in winding]
        faces.extend(tuple(k+j for j in face) for face in winding)
    def tube(a,b,width,height):
        along=(b-a).normalized()
        x=(right-along*along.dot(right)).normalized()
        z=x.cross(along).normalized()
        box((a+b)*.5,x*width*.5,(b-a)*.5,z*height*.5)
    # Outermost pad face penetrates the measured surface by 12 mm for an 18 mm total block.
    # Foot is keyed into the original shoe by 4 mm (or to the original floor boundary).
    key=d['shoe_key']
    box(s+UP*((.055-key)*.5),right*.074,front*.055,UP*((.055+key)*.5))
    t,l=pad_frame(n,right)
    box(q+n*.008,t*.067,l*.060,n*.020)
    # Terminal nodes remain outside the housing; final short tapered links meet the plane.
    a=s+UP*.045
    b=q+n*.060
    run=(b-a).length
    depth=min(.42,max(.115,run/9.5))
    # Distribute the chord depth upward so the main beam stays above the inherited base.
    nbay=max(2,math.ceil(run/.53))
    def upper_node(f):
        # A low shoe end preserves the inherited contact-axis clearance.
        # The higher midspan supplies depth where a long suspended adapter needs it.
        low_start=min(.19,depth)
        low_end=min(.075,depth*.46)
        rise=max(0.,depth-(low_start+low_end)*.5)*math.sin(math.pi*f)
        return a.lerp(b,f)+UP*(low_start*(1-f)+low_end*f+rise)
    m=upper_node(1.)
    tube(a,b,.075,.052)
    for j in range(nbay+1):
        f=j/nbay
        lower=a.lerp(b,f); upper=upper_node(f)
        tube(lower,upper,.055,.040)
        if j<nbay:
            fn=(j+1)/nbay
            next_lower=a.lerp(b,fn); next_upper=upper_node(fn)
            tube(upper,next_upper,.073,.052)
            if j%2: tube(upper,next_lower,.046,.035)
            else: tube(lower,next_upper,.046,.035)
    tube(b,q+n*.009,.071,.040)
    tube(m,q+n*.009,.054,.038)
    return vertices,faces


def digest(d):
    verts,faces=physical_geometry(d);h=hashlib.sha256()
    for v in verts:h.update(struct.pack('<3i',*(round(k*100000) for k in v)))
    for f in faces:h.update(struct.pack('<4I',*f))
    return h.hexdigest()


def replay_arm(row,arm,owner):
    d=arm['f02_recipe']
    if d.get('schema') not in (SCHEMA,SADDLE) or digest(d)!=arm['geometry_sha256']:
        raise ValueError('Unknown or inconsistent bearing recipe')
    vs,fs=physical_geometry(d);s=Vector(d['shoe'])
    if bpy.data.objects.get(arm['object']):
        raise ValueError('Bearing already exists: '+arm['object'])
    mesh=bpy.data.meshes.new(arm['object'])
    mesh.from_pydata([v-s for v in vs],[],fs);mesh.update()
    ob=bpy.data.objects.new(arm['object'],mesh);owner.objects.link(ob);ob.location=s
    ob['room_id']=row['id'];ob['site_id']=row['site_id'];ob['role']='Shell rear bearing extension'
    ob['bearing_recipe']=d['schema'];ob['geometry_sha256']=arm['geometry_sha256']
    return ob


def replay_public(scene,row,arms):
    return [replay_arm(row,arm,scene.objects[arm['source_shoe_object']].users_collection[0]) for arm in arms]


def envelope(d,row,r,f,base):
    verts,_=physical_geometry(d)
    door=Vector(row['door'])
    margin=1.e6;clear=1.e6
    for v in verts:
        q=v-base; x,y,z=q.dot(r),q.dot(f),q.z
        margin=min(margin,row['width']*.5-abs(x),y,row['depth']-y,z,row['height']-z)
        clear=min(clear,math.hypot(v.x-door.x,v.y-door.y))
    return margin,clear


def obstruction(meshes,recipe):
    # Recheck actual geometry along representative chord centrelines and projected
    # longitudinal edges. The last 15 cm is the intentionally connected end zone.
    q=Vector(recipe['housing']);vv,ff=physical_geometry(recipe)
    for k in range(16,len(vv),8):
        for i,j in [(0,3),(1,2),(4,7),(5,6)]:
            a,b=vv[k+i],vv[k+j];length=(b-a).length
            if length<.09:continue
            d=(b-a).normalized()
            hit=earliest(meshes,a+d*.004,d)
            if hit and (hit[0]-a).length<length-.004 and (hit[0]-q).length>.15:
                return True
    return False


def verify_direct(row,record,surfaces,world):
    meshes=[RayMesh(o,world@m) for o,m in surfaces]
    h=bpy.context.scene.objects[record['source_shoe_object']];host=RayMesh(h,h.matrix_world)
    if record['schema']!='f02-existing-contact-1' or len(record['grid_samples'])!=63:raise ValueError('Incomplete direct-contact footprint')
    residual=0.
    for s,t,sf,tf in record['grid_samples']:
        p,q=Vector(s),Vector(t);a=host.hit(p+UP*.28,-UP);b=earliest(meshes,p-UP*.4,UP)
        if not (a and b and a[2]==sf and b[2]==tf and b[3]==record['housing_mesh'] and a[1].z>=.90
                and b[1].z<=-.48 and -.016<=b[0].z-a[0].z<=.0003):
            raise ValueError(row['id']+' direct seat no longer in contact')
        residual=max(residual,(a[0]-p).length,(b[0]-q).length)
    if residual>.00015:raise ValueError('Direct-contact witnesses moved')
    return {'grid_rays':126,'max_surface_error_m':residual,'area_m2':record['area_m2']}


def verify_arm(row,arm,ob,surfaces,world):
    """Verify one freshly reopened F02 arm against both actual sources and native geometry.

    surfaces: list of (mesh object, collection-local matrix); world maps collection
    coordinates to scene coordinates. Raises ValueError on any failed witness.
    """
    def check(p,message):
        if not p:raise ValueError(row['id']+' / '+arm['object']+': '+message)
    d=arm['f02_recipe'];right,front,origin=axes(row)
    check(d['schema'] in (SCHEMA,SADDLE) and digest(d)==arm['geometry_sha256'],'receipt geometry checksum differs')
    check(ob.name==arm['object'] and ob.get('site_id')==row['site_id'] and ob.get('room_id')==row['id'],'incorrect mesh owner')
    expected,faces=physical_geometry(d)
    mw=ob.matrix_world
    check(len(ob.data.vertices)==len(expected) and len(ob.data.polygons)==len(faces),'incorrect mesh topology')
    geometrical_error=max((mw@v.co-p).length for v,p in zip(ob.data.vertices,expected))
    check(geometrical_error<=.00004 and all(tuple(p.vertices)==f for p,f in zip(ob.data.polygons,faces)),'authored native surfaces differ')
    own=RayMesh(ob,mw)
    shoe=Vector(d['shoe']);housing=Vector(d['housing']);normal=norm(d['normal'])
    host=bpy.context.scene.objects[arm['source_shoe_object']]
    native=RayMesh(host,host.matrix_world)
    if d['schema']==SADDLE:
        return verify_spacer(row,arm,ob,surfaces,world,geometrical_error)
    residuals=[]
    for dx,dy in [(0,0),(-.068,-.049),(-.068,.049),(.068,-.049),(.068,.049)]:
        sample=shoe+right*dx+front*dy
        hit=native.hit(sample+UP*.2,-UP)
        check(hit and hit[1].z>=.82 and abs(hit[0].z-sample.z)<.0061,'original shoe lacks bearing patch')
        if dx==dy==0:check(hit[2]==arm['source_shoe_polygon'],'registered shoe face changed')
        v=own.hit(sample-UP*.22,UP)
        check(v and -.013<=v[0].z-hit[0].z<=.006,'foot does not physically meet sampled shoe')
        residuals.append(v[0].z-hit[0].z)
    meshes=[RayMesh(o,world@m) for o,m in surfaces]
    t,l=pad_frame(normal,right);housing_res=[]
    for dx,dy in [(0,0),(-.058,-.050),(-.058,.050),(.058,-.050),(.058,.050)]:
        sample=housing+t*dx+l*dy
        h=earliest(meshes,sample+normal*.08,-normal)
        check(h and h[3]==arm['housing_mesh'] and h[1].dot(normal)>=.67,'housing contact missing')
        if dx==dy==0:check(h[2]==arm['housing_polygon'],'housing face identity changed')
        deviation=(h[0]-sample).dot(normal)
        check(abs(deviation)<=.0081,'housing face too irregular for bearing plate')
        v=own.hit(sample-normal*.045,normal)
        check(v and -.025<=(v[0]-h[0]).dot(normal)<=.001,'adapter plate does not intersect housing at witness')
        housing_res.append((v[0]-h[0]).dot(normal))
    margin,entry=envelope(d,row,right,front,origin)
    check(margin>=-.002 and entry>=.92,'violates retained envelope or entry footprint')
    check(not obstruction(meshes,d),'intermediate truss member penetrates shell')
    for point,limit in [(shoe,.04),(housing,.16)]:
        upper=own.hit(point+UP*.50,-UP);lower=own.hit(point-UP*.45,UP)
        check(upper and lower and -.025<=upper[0].z-point.z<.35 and -.20<=lower[0].z-point.z<limit,
              'original vertical contact test failed')
    return {'vertices':len(expected),'quad_faces':len(faces),'geometry_max_error_m':geometrical_error,
            'shoe_patch_offsets_m':residuals,'housing_patch_offsets_m':housing_res,
            'shoe_face':arm['source_shoe_polygon'],'housing_face':arm['housing_polygon'],
            'slot_min_clearance_m':margin,'entry_horizontal_clearance_m':entry,'legacy_vertical_contact_rays':4}


def verify_spacer(row,arm,ob,surfaces,world,geometry_error):
    d=arm['f02_recipe'];native=bpy.context.scene.objects[arm['source_shoe_object']]
    host=RayMesh(native,native.matrix_world);own=RayMesh(ob,ob.matrix_world)
    meshes=[RayMesh(o,world@m) for o,m in surfaces]
    residuals=[]
    for idx,(a,b) in enumerate(zip(d['grid_shoe'],d['grid_housing'])):
        s,w=Vector(a),Vector(b)
        # 0.5% inward moves edge witnesses inside the polygon for the emitted pad.
        q=s.lerp(Vector(d['shoe']),.005)
        h=earliest(meshes,s-UP*.45,UP);f=host.hit(s+UP*.26,-UP)
        top=own.hit(q+UP*.32,-UP);bottom=own.hit(q-UP*.16,UP)
        if not (h and f and top and bottom and h[3]==arm['housing_mesh'] and h[1].z<-.47 and f[1].z>.89
                and (h[0]-w).length<.00015 and (f[0]-s).length<.00015
                and .001<top[0].z-h[0].z<.009 and -.009<bottom[0].z-f[0].z<.001):
            raise ValueError(row['id']+' profiled spacer misses native patch at node '+str(idx))
        residuals.append([bottom[0].z-s.z,top[0].z-w.z])
    right,front,base=axes(row);margin,entry=envelope(d,row,right,front,base)
    if margin<-.002 or entry<.92:raise ValueError(row['id']+' spacer outside F01 envelope/entry clearance')
    return {'vertices':len(ob.data.vertices),'quad_faces':len(ob.data.polygons),'geometry_max_error_m':geometry_error,
            'two_surface_grid_nodes':len(residuals),'contact_offsets_m':residuals,
            'slot_min_clearance_m':margin,'entry_horizontal_clearance_m':entry}

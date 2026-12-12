"""Optional F01-02-14 foundation. All plan coordinates use the recorded site frame in metres."""
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import numpy as np

NAME = 'F03 | GRAIN-02 | Rear transfer frame'
UP = Vector((0, 0, 1))
CUBE = [(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]

def point(p,x,y,z):
    f=Vector(p['outward'])
    return Vector(p['origin'])+UP.cross(f)*x+f*y+UP*z

def parts(p):
    # Four-sided steel sections. Polygon rings are ordered in a right-handed site frame.
    out=[]
    def prism(tag, a, b, half_w, half_h):
        a,b=Vector(a),Vector(b)
        d=(b-a).normalized()
        s=UP.cross(d)
        if s.length<.01: s=Vector((1,0,0))
        s.normalize()
        t=d.cross(s).normalized()
        v=[q+s*u*half_w+t*w*half_h for q in (a,b) for u,w in ((-1,-1),(1,-1),(1,1),(-1,1))]
        out.append((tag,v,CUBE))
    def pad(tag,x,y,z,l,h):
        hw=.15; hd=.10
        v=[point(p,x+dx,y+dy,Z) for Z in (l,h) for dx,dy in ((-hw,hd),(hw,hd),(hw,-hd),(-hw,-hd))]
        out.append((tag,v,CUBE))
    for i,row in enumerate(p['girders']):
        x,fy,hy,fz,hz=row
        foot='foot'+str(i);head='head'+str(i)
        pad(foot,x,fy,fz,fz-.005,fz+.049)
        pad(head,x,hy,hz,hz-.049,hz+.005)
        low=point(p,x,fy,fz+.094);hi=point(p,x,hy,hz-.14)
        # Welded transfer girder with distinct flanges, web and end bearing blocks.
        for z,hw,hh in ((-.065,.09,.014),(0,.014,.067),(.065,.09,.014)):
            prism('girder',low+UP*z,hi+UP*z,hw,hh)
        prism('bearing',point(p,x,fy,fz+.038),point(p,x,fy,fz+.12),.067,.07)
        prism('bearing',point(p,x,hy,hz-.16),point(p,x,hy,hz-.035),.067,.07)
    if len(p['girders'])==2:
        for t in (.33,.72):
            ends=[]
            for x,fy,hy,fz,hz in p['girders']:
                ends.append(point(p,x,fy*(1-t)+hy*t,(fz+.094)*(1-t)+(hz-.14)*t))
            prism('tie',*ends,.034,.036)
    return out

def fresh_mesh(p):
    vs=[];fs=[]
    for tag,pts,faces in parts(p):
        off=len(vs);vs.extend(pts);fs.extend(tuple(x+off for x in f) for f in faces)
    return vs,fs

def install(scene,plan):
    if bpy.data.objects.get(NAME) or bpy.data.collections.get(NAME):
        raise ValueError('Foundation already exists. Verify it or remove its dedicated collection before replay.')
    if plan['site_id']!='F01-02-14': raise ValueError('Wrong site')
    root=bpy.data.objects[plan['root']]
    if max(abs(root.matrix_world[a][b]-plan['site_matrix'][a][b]) for a in range(4) for b in range(4))>.00001:
        raise ValueError('Unexpected site transform')
    vs,fs=fresh_mesh(plan)
    m=bpy.data.meshes.new(NAME);m.from_pydata(vs,[],fs);m.update()
    o=bpy.data.objects.new(NAME,m);c=bpy.data.collections.new(NAME)
    scene.collection.children.link(c);c.objects.link(o)
    o.color=(.20,.23,.25,1);o['site_id']=plan['site_id'];o['foundation_revision']=plan['schema']
    material=bpy.data.materials.new(NAME+' | graphite');material.diffuse_color=(.15,.18,.19,1)
    material.use_nodes=True
    node=material.node_tree.nodes.get('Principled BSDF')
    node.inputs['Base Color'].default_value=material.diffuse_color
    node.inputs['Metallic'].default_value=.68;node.inputs['Roughness'].default_value=.48
    m.materials.append(material)
    return o

replay=install

def tree(v,f):
    return BVHTree.FromPolygons(v,f,all_triangles=False)

class Neighbor:
    def __init__(self,src,m,bb,is_shell):
        self.src=src;self.pose=m;self.inv=m.inverted_safe();self.name=src.name;self.bb=bb;self.is_shell=is_shell;self.bvh=None
    def get(self):
        if self.bvh is not None:return self.bvh
        obj=self.src.evaluated_get(bpy.context.evaluated_depsgraph_get())
        mesh=obj.to_mesh()
        if mesh is None:return None
        try:
            mesh.calc_loop_triangles()
            co=np.empty(len(mesh.vertices)*3,dtype='f');mesh.vertices.foreach_get('co',co);co=co.reshape(-1,3)
            idx=np.empty(len(mesh.loop_triangles)*3,dtype='i');mesh.loop_triangles.foreach_get('vertices',idx)
            mat=np.asarray(self.pose);co=co@mat[:3,:3].T+mat[:3,3]
            self.bvh=tree(co.tolist(),idx.reshape(-1,3).tolist()) if len(idx) else None
        finally:obj.to_mesh_clear()
        return self.bvh
    def hit(self,p,d):
        b=self.get()
        return b.ray_cast(p,d) if b else (None,None,None,None)

def box(pts):
    a=np.asarray(pts);return a.min(axis=0),a.max(axis=0)
def overlaps(a,b):
    return np.all(a[0]<=b[1]+.0001) and np.all(b[0]<=a[1]+.0001)

def neighbors(p):
    ctx=bpy.context.evaluated_depsgraph_get();holder=bpy.data.objects[p['holder']];lib=holder.instance_collection.library
    zone=box([point(p,x,y,z) for x in (-7,7) for y in (-3.6,2.5) for z in (-7,1)])
    found=[]
    for instance in ctx.object_instances:
        ev=instance.object;src=ev.original
        if src.name==NAME or src.hide_render or ev.type not in ('MESH','CURVE','SURFACE','FONT','META'): continue
        m=instance.matrix_world.copy();bb=box([m@Vector(x) for x in ev.bound_box])
        if overlaps(bb,zone):
            found.append(Neighbor(src,m,bb,instance.is_instance and src.library==lib))
    return found

def patch(p,n,x,y,reference,side):
    rows=[]
    for dx in (-.15,-.075,0,.075,.15):
        for dy in (-.1,-.05,0,.05,.1):
            v=point(p,x+dx,y+dy,reference)
            pos,norm,idx,dist=n.hit(v+UP*side*.12,-UP*side)
            if pos is None or dist>.24 or norm.z*side<.86:return None
            rows.append((float(pos.z-p['origin'][2]),float(norm.z),idx))
    heights=[q[0] for q in rows]
    if max(heights)-min(heights)>.009:return None
    return dict(min_z=min(heights),max_z=max(heights),normal_z=[min(q[1] for q in rows),max(q[1] for q in rows)],faces=sorted(set(q[2] for q in rows)),rays=25)

def collisions(p,ns):
    out=[];contacts=[]
    for tag,vs,fs in parts(p):
        bb=box(vs); a=tree(vs,fs)
        for n in ns:
            if not overlaps(bb,n.bb):continue
            b=n.get()
            if b is None: continue
            hits=a.overlap(b)
            if not hits:continue
            obj=n.name
            if tag.startswith('foot') and obj==p['substrate'] or tag.startswith('head') and n.is_shell and n.name==p['shell_mesh']:contacts.append([tag,obj,len(hits)])
            else:out.append([tag,obj,len(hits)])
    return out,contacts

def verify(scene,p):
    ob=bpy.data.objects[NAME];vs,fs=fresh_mesh(p)
    if len(ob.data.vertices)!=len(vs) or len(ob.data.polygons)!=len(fs):raise ValueError('Mesh topology differs')
    error=max((ob.matrix_world@v.co-vs[i]).length for i,v in enumerate(ob.data.vertices))
    if error>.00001 or any(tuple(poly.vertices)!=f for poly,f in zip(ob.data.polygons,fs)):raise ValueError('Mesh geometry differs')
    root=bpy.data.objects[p['root']]
    if max(abs(root.matrix_world[i][j]-p['site_matrix'][i][j]) for i in range(4) for j in range(4))>1e-5:raise ValueError('Site transform changed')
    ns=neighbors(p);fo=next(n for n in ns if n.name==p['substrate']);ho=next(n for n in ns if n.is_shell and n.name==p['shell_mesh'])
    checks=[]
    for x,fy,hy,fz,hz in p['girders']:
        for n,y,z,side in ((fo,fy,fz,1),(ho,hy,hz,-1)):
            a=patch(p,n,x,y,z,side)
            if not a or max(abs(a[k]-z) for k in ('min_z','max_z'))>.005:raise ValueError('Contact patch has drifted')
            checks.append(a)
    hits,contacts=collisions(p,ns)
    if hits or len({x[0] for x in contacts})!=4:raise ValueError(('Unexpected contacts',hits,contacts))
    # Nearest Euclidean distance to the new actual mesh at each registered port and door witness.
    geom=tree(vs,fs)
    for name,w in p['protected'].items():
        q=bpy.data.objects[name]
        if max(abs(q.matrix_world[i][j]-w['matrix'][i][j]) for i in range(4) for j in range(4))>1e-4 or q.hide_render!=w['hide_render'] or q.hide_viewport!=w['hide_viewport']:raise ValueError('Protected object differs: '+name)
    socket_clearance={n:geom.find_nearest(bpy.data.objects[n].matrix_world.translation)[3] for n in p['sockets']}
    return dict(site=p['site_id'],contacts=contacts,pads=checks,unintended_triangle_intersections=hits,nearby_evaluated_shapes=len(ns),registered_objects_checked=len(p['protected']),socket_clearance_m=socket_clearance,door_witness_clearance_m=geom.find_nearest(Vector(p['door']))[3],mesh_world_position_max_error_m=error,vertices=len(vs),faces=len(fs))

def remove(scene, plan):
    """Remove this unshared installation and only the data blocks that it owns."""
    ob = bpy.data.objects.get(NAME)
    collection = bpy.data.collections.get(NAME)
    if not ob or not collection or ob.get('foundation_revision') != plan['schema']:
        raise ValueError('Expected a generated GRAIN-02 foundation')
    if collection.name not in scene.collection.children or list(collection.objects) != [ob]:
        raise ValueError('Foundation collection was reorganized')
    if len(collection.children) or len(ob.users_collection) != 1 or collection.users != 1:
        raise ValueError('Foundation collection has additional users or children')
    mesh = ob.data
    materials = list(mesh.materials)
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.collections.remove(collection)
    if not mesh.users:
        bpy.data.meshes.remove(mesh)
    for material in materials:
        if material and not material.users and material.name.startswith(NAME):
            bpy.data.materials.remove(material)

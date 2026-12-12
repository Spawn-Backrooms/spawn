"""Extract native F01 curve centerlines and verify their documented endpoints.

From examples/observatory:
  blender -b authoring/shells-f01/Observatory-Review.blend --offline-mode \
    --disable-autoexec --python-exit-code 1 -P scripts/constellation-paths.py

The public review assembly, structure download, original placement measurements,
authored R3 topology and campus service specifications must be present.
"""
from collections import Counter, defaultdict
import hashlib
import json
import math
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Vector, geometry
from mathutils.bvhtree import BVHTree
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / 'web/constellation'
ASSEMBLY = ROOT / 'authoring/shells-f01/Observatory-Review.blend'
TRAFFIC = ROOT / 'web/reference/scene-r3.json'
TIES = ROOT / 'authoring/formation-f01/layout/service-ties.json'
LAYOUT = ROOT / 'authoring/formation-f01/layout/formation.json'


def load(path):
    return json.loads(path.read_text())


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def point(v):
    return [round(float(x), 8) for x in v]


def yup(v):
    return Vector((v[0], v[2], -v[1]))


def glb(path):
    binary = path.read_bytes()
    assert binary[:4] == b'glTF' and struct.unpack_from('<I',binary,4)[0] == 2
    end = 20 + struct.unpack_from('<I',binary,12)[0]
    return json.loads(binary[20:end]), memoryview(binary)[end+8:]


class Surface:
    def __init__(self, name, vertices, triangles):
        self.name = name
        self.vertices = vertices
        self.triangles = triangles
        self.tree = BVHTree.FromPolygons(vertices.tolist(), triangles.tolist(), all_triangles=True)

    @classmethod
    def native(cls, obj, graph):
        ev = obj.evaluated_get(graph)
        mesh = ev.to_mesh()
        try:
            vertices = np.empty((len(mesh.vertices),3), 'f')
            mesh.vertices.foreach_get('co',vertices.ravel())
            m = np.asarray(ev.matrix_world)
            xyz = vertices @ m[:3,:3].T + m[:3,3]
            xyz = xyz[:,[0,2,1]].copy()
            xyz[:,2] *= -1
            mesh.calc_loop_triangles()
            faces = np.empty((len(mesh.loop_triangles),3),'i')
            mesh.loop_triangles.foreach_get('vertices', faces.ravel())
            return cls(obj.name,xyz,faces)
        finally:
            ev.to_mesh_clear()

    def triangle(self, number):
        return [Vector(p) for p in self.vertices[self.triangles[number]]]


def edges_against_triangle(a,b):
    for i in range(3):
        start = a[i]
        edge = a[(i+1)%3]-start
        if edge.length_squared <= 1e-16:
            continue
        hit = geometry.intersect_ray_tri(*b, edge, start, True)
        if hit is not None and (hit-start).length <= edge.length+1e-6:
            yield hit


def contact(endpoint, tube, receivers, search_radius):
    """Return an actual surface witness. A nearby hull alone establishes no contact."""
    nearest = None
    crossing = None
    for receiver in receivers:
        surface, _, idx, distance = receiver.tree.find_nearest(endpoint)
        if surface is None:
            continue
        if nearest is None or distance < nearest[0]:
            nearest = distance, receiver.name, surface, idx
        if distance > search_radius:
            continue
        for a,b in tube.tree.overlap(receiver.tree):
            va, vb = tube.triangle(a), receiver.triangle(b)
            for hit in (*edges_against_triangle(va,vb), *edges_against_triangle(vb,va)):
                dist = (hit-endpoint).length
                if dist <= search_radius and (crossing is None or dist < crossing[0]):
                    crossing = dist, receiver.name, hit
    result = {'triangleCrossingWithinWindow': crossing is not None,
              'crossingWindowMetres':round(search_radius,5)}
    if nearest is not None:
        distance,name,p,idx = nearest
        result.update(nearestSurface=name,endpointSurfaceDistanceMetres=round(distance,8),
                      nearestSurfacePoint=point(p))
    if crossing is not None:
        distance,name,p = crossing
        result.update(crossedSurface=name,crossingPoint=point(p),
                      crossingDistanceFromEndpointMetres=round(distance,8))
    return result


def overview_surfaces(placements):
    doc, bin_data = glb(WEB/'overview-geometry.glb')
    def accessor(i, width):
        a=doc['accessors'][i]
        view=doc['bufferViews'][a['bufferView']]
        assert not view.get('byteStride') and not view.get('extensions')
        dtype={5126:'<f4',5123:'<u2',5125:'<u4'}[a['componentType']]
        return np.frombuffer(bin_data,dtype=dtype,count=a['count']*width,
                offset=view.get('byteOffset',0)+a.get('byteOffset',0)).reshape(-1,width)
    surfaces={}
    for node in doc['nodes']:
        name=node['extras']['roomId']
        prim,=doc['meshes'][node['mesh']]['primitives']
        matrix=np.array(placements[name]['matrix']).reshape(4,4).T
        assert not any(k in node for k in ('matrix','translation','rotation','scale'))
        vertices=accessor(prim['attributes']['POSITION'],3)
        pos=vertices@matrix[:3,:3].T+matrix[:3,3]
        faces=accessor(prim['indices'],1).reshape(-1,3)
        surfaces[name]=Surface(name,pos,faces)
    return surfaces


def box_distance(p, bounds):
    q = [max(lo,min(hi,x)) for x,lo,hi in zip(p,bounds['min'],bounds['max'])]
    return math.dist(p,q)


def main():
    assert Path(bpy.data.filepath).resolve()==ASSEMBLY
    assert sha(ASSEMBLY)==load(ASSEMBLY.with_name('readback.json'))['assembly_sha256']
    structure_doc,_ = glb(WEB/'structure.glb')
    expected_counts = structure_doc['scenes'][0]['extras']['routes']
    traffic = {r['id']:r for r in load(TRAFFIC)['routes']}
    services = {r['conduit']:r for r in load(TIES)}
    placements = {r['id']:r for r in load(WEB/'placements.json')['rooms']}
    campus_rooms = {}
    for campus in load(LAYOUT)['campuses']:
        for r in campus['rooms']:
            if '::' in r.get('instance',''):
                registered_instance=r['instance'].split('::',1)[0]
                assert registered_instance not in campus_rooms
                campus_rooms[registered_instance] = (r['id'],campus['id'])
    graph = bpy.context.evaluated_depsgraph_get()
    all_objects = bpy.context.scene.objects
    by_instance = defaultdict(list)
    sockets = {}
    for o in all_objects:
        if '::' not in o.name:
            continue
        instance = o.name.split('::',1)[0]
        if o.type=='MESH' and not o.hide_render:
            by_instance[instance].append(o)
        if o.type=='EMPTY' and 'attachment_role' in o:
            sockets[instance,str(o['attachment_role']).upper()] = o
    surface_cache={}
    def native_surface(obj):
        if obj.name not in surface_cache:
            surface_cache[obj.name]=Surface.native(obj,graph)
        return surface_cache[obj.name]
    overview=overview_surfaces(placements)
    paths=[]
    for curve in sorted(all_objects,key=lambda o:o.name):
        if curve.hide_render or curve.type!='CURVE':
            continue
        collection=curve.users_collection[0].name
        mat=curve.data.materials[0].name
        if collection=='REFERENCE_R3_COMPOSITION' and 'event_outline' in mat:
            continue
        native=curve.evaluated_get(graph)
        spline,=native.data.splines
        assert spline.type=='POLY' and not spline.use_cyclic_u
        pts=[yup(native.matrix_world @ p.co.xyz) for p in spline.points]
        radius=float(native.data.bevel_depth)
        assert max(abs(x-1) for x in native.matrix_world.to_scale()) < 1e-5
        tube = native_surface(curve)
        endpoints=[]
        if collection=='REFERENCE_R3_COMPOSITION':
            r=traffic[curve.name]
            layer='work' if 'green' in mat else 'economy'
            assert r['kind']==layer
            rid=r['id']
            expected_points=r['points']
            for p,binding in zip((pts[0],pts[-1]),r['attachments'],strict=True):
                instance, role=binding['instanceId'],binding['socket']
                anchor_role='ECON' if role=='economy' else role.upper()
                anchor=sockets[instance,anchor_role]
                center=yup(anchor.evaluated_get(graph).matrix_world.translation)
                delta=(p-center).length
                if layer=='work':
                    assert delta<.00003,(rid,delta)
                end={'kind':'registered-instance','instanceId':instance,'socket':role,
                     'nativeSocket':anchor.name,'socketPosition':point(center),
                     'endpointToSocketMetres':round(delta,8)}
                if instance in campus_rooms:
                    end['roomId'],end['campusId']=campus_rooms[instance]
                # GRAIN's preserved service plates live on the site, outside the isolated room library.
                if instance=='grain-restoration-primary':
                    receiver_objs=[all_objects['GRAIN_R3_'+anchor_role+'_'+suffix] for suffix in ['backplate','collar']]
                else:
                    receiver_objs=by_instance[instance]
                assert receiver_objs,(rid,instance)
                end['receiverContact']=contact(p,tube,[native_surface(o) for o in receiver_objs],max(.35,3*radius))
                endpoints.append(end)
        else:
            r=services[curve.name]
            layer='service'
            rid='service-'+r['campus_id']
            expected_points=[yup(p) for p in r['points']]
            assert curve.parent['formation_campus']==r['campus_id']
            assert curve.parent['target_instance']==r['registered_instance_id']
            for i,(p,kind,name) in enumerate(zip((pts[0],pts[-1]),('campus-core','registered-instance'),
                                                (r['core_surface'],r['target_surface']),strict=True)):
                gland=all_objects[r['glands'][i]]
                assert gland['receiver_object']==name
                c=contact(p,tube,[native_surface(all_objects[name])],max(.35,3*radius))
                # The published review mesh and the high-resolution formation survey may have
                # slightly different surface distances. Keep the actual measurements in the record.
                g=contact(p,native_surface(gland),[native_surface(all_objects[name])],max(.35,3*radius))
                end={'kind':kind,'nativeReceiver':name,'gland':gland.name,
                     'receiverContact':c,'glandContact':g}
                if i==0:end['campusId']=r['campus_id']
                else:end['instanceId']=r['registered_instance_id']
                endpoints.append(end)
        for p,e in zip((pts[0],pts[-1]),endpoints,strict=True):
            e['roomHullChecks']=[]
            for room,site in placements.items():
                if box_distance(p,site['worldBounds'])>radius+0.00005:
                    continue
                c=contact(p,tube,[overview[room]],max(radius,0.00005))
                e['roomHullChecks'].append({'roomId':room,**c})
        assert len(pts)==len(expected_points)
        residual=max(math.dist(p,q) for p,q in zip(pts,expected_points,strict=True))
        assert residual<.00005,(rid,residual)
        paths.append({'id':rid,'layer':layer,'nativeCurve':curve.name,'nativeMaterial':mat,
            'radiusMetres':round(radius,7),'lengthMetres':round(sum((b-a).length for a,b in zip(pts,pts[1:])),7),
            'points':[point(p) for p in pts],'endpoints':endpoints,'sourcePolylineMaxErrorMetres':round(residual,9)})
    counts=Counter(p['layer'] for p in paths)
    assert counts==expected_counts and len({p['id'] for p in paths})==len(paths)
    sources=[ASSEMBLY,WEB/'structure.glb',WEB/'placements.json',WEB/'overview-geometry.glb',TRAFFIC,TIES,LAYOUT]
    result={'schema':1,'coordinateSystem':'glTF Y up, world metres','counts':dict(counts),
            'sources':{str(p.relative_to(ROOT)):sha(p) for p in sources},
            'method':'Each path is the ordered evaluated POLY spline of the native curve whose beveled mesh supplied structure.glb. All points were checked against the authoring manifest. Endpoints are in the same order as points.',
            'membership':'Explicit endpoint mappings come from R3 socket bindings, the named F01 service receiver and campus service core, or the formation register. Physical contact does not create a roster or workflow relationship.',
            'contactScope':'receiverContact measures the actual route tube against meshes of the documented receiver in the native structure. A reported crossing has a triangle intersection witness in the stated window. roomHullChecks tests the displayed overview hull triangles of rooms whose measured original bounds come within one tube radius of that endpoint. An empty list means all 111 were outside that endpoint test. These checks concern endpoints, not midspan crossings.',
            'paths':paths}
    path=WEB/'paths.json'
    text=json.dumps(result,indent=2,ensure_ascii=False,allow_nan=False)+'\n'
    if '--check' in sys.argv:
        if path.read_text()!=text:raise ValueError('Native path replay differs from the committed artifact')
    else:
        path.write_text(text)
    print('Verified native curves:',dict(counts))
if __name__=='__main__':
    main()

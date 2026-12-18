"""Replay measured, service-only connections. Original receiver objects are never edited."""
from pathlib import Path
import json
import hashlib
import math

import bpy
from mathutils import Vector


def layout_key(campuses):
    """Hash only the measured placement geometry, independent of editorial metadata."""
    measured=[]
    for c in campuses:
        measured.append([c['id'],c['center'],c['right'],c['front'],c['core_bounds'],
                         [[r['id'],r['matrix'],r['door'],r['normal'],r['bounds']] for r in c['rooms']]])
    return hashlib.sha256(json.dumps(measured,separators=(',',':')).encode()).hexdigest()


def finish(name,rgb,rough,metal):
    mat=bpy.data.materials.get(name)
    if mat is None:
        mat=bpy.data.materials.new(name)
        col=(*rgb,1)
        mat.diffuse_color=col;mat.metallic=metal;mat.roughness=rough;mat.use_nodes=True
        bs=mat.node_tree.nodes.get('Principled BSDF')
        bs.inputs['Base Color'].default_value=col
        bs.inputs['Roughness'].default_value=rough
        bs.inputs['Metallic'].default_value=metal
    return mat


def fittings(name,collection,point,normal,mats,parent):
    # Axially stacked sockets are closed solids. Their sealing faces sit on the measured receiver plane.
    center=Vector(point);axis=Vector(normal).normalized()
    tang=axis.cross(Vector((0,0,1)) if abs(axis.z)<.92 else Vector((0,1,0))).normalized();side=axis.cross(tang).normalized()
    verts=[];faces=[];material_ids=[]
    def tapered(c,profile,material,radial=24):
        base=len(verts)
        for depth,radius in profile:
            for j in range(radial):
                angle=j*math.tau/radial
                verts.append(tuple(c+axis*depth+radius*(tang*math.cos(angle)+side*math.sin(angle))))
        for k in range(len(profile)-1):
            i=base+k*radial
            for j in range(radial):
                n=(j+1)%radial
                faces.append((i+j,i+n,i+radial+n,i+radial+j));material_ids.append(material)
        faces.append(tuple(base+i for i in reversed(range(radial))));material_ids.append(material)
        last=base+(len(profile)-1)*radial
        faces.append(tuple(last+i for i in range(radial)));material_ids.append(material)
    tapered(center,[(0,.187),(.009,.215),(.043,.215),(.053,.188)],0)
    tapered(center,[(.050,.126),(.062,.150),(.087,.15),(.100,.132)],1)
    tapered(center,[(.100,.118),(.128,.121),(.144,.096),(.194,.096),(.209,.082)],0)
    for z in [.118,.154,.187]:tapered(center,[(z,.099),(z+.004,.108),(z+.013,.108),(z+.017,.095)],1)
    for j in range(4):
        t=(j+.5)*math.tau/4;p=center+.165*(tang*math.cos(t)+side*math.sin(t));tapered(p,[(.046,.018),(.062,.018)],2,6)
    mesh=bpy.data.meshes.new(name);mesh.from_pydata(verts,[],faces);mesh.update()
    ob=bpy.data.objects.new(name,mesh);collection.objects.link(ob);ob.parent=parent
    for m in mats:mesh.materials.append(m)
    for poly,mi in zip(mesh.polygons,material_ids):poly.material_index=mi
    return ob


def add_couplers(campuses,collection):
    plan=json.loads(Path(__file__).with_name('coupler-sites.json').read_text())
    if layout_key(campuses)!=plan['geometry_layout_sha256']:
        raise ValueError('Service endpoints were measured for a different site geometry. Re-run the local surface survey.')
    target_ids={c['id'] for c in campuses}
    if {r['campus_id'] for r in plan['connections']}!=target_ids:
        raise ValueError('Incomplete service connection plan')
    mats=[finish('F01 service | dark graphite jacket',(.045,.052,.056),.38,.68),
          finish('F01 service | rubbed copper',(.405,.160,.076),.37,.83),
          finish('F01 service | brushed steel bolts',(.225,.237,.232),.4,.78)]
    output=[]
    for row in plan['connections']:
        record=dict(row);output.append(record)
        if row['status']!='Proposed':continue
        target=bpy.data.objects.get(row['target_surface'])
        source=bpy.data.objects.get(row['core_surface'])
        if target is None or source is None or source.get('formation_campus')!=row['campus_id']:
            raise ValueError('Missing measured service receiving surface for '+row['campus_id'])
        name='Service | '+row['campus_id'];group=bpy.data.objects.new(name,None);collection.objects.link(group)
        group.empty_display_type='PLAIN_AXES';group.empty_display_size=.16
        group['formation_campus']=row['campus_id'];group['target_instance']=row['registered_instance_id']
        group['connection_role']='Non-traversable service umbilical';group['original_traffic_edges_added']=0
        cr=bpy.data.curves.new(name+' / tensioned copper service','CURVE');cr.dimensions='3D'
        cr.resolution_u=1;cr.bevel_depth=row['outer_pipe_radius_m'];cr.bevel_resolution=3;cr.use_fill_caps=True
        spline=cr.splines.new('POLY');spline.points.add(len(row['points'])-1)
        for p,co in zip(spline.points,row['points']):p.co=(*co,1)
        cable=bpy.data.objects.new(cr.name,cr);collection.objects.link(cable);cable.parent=group
        cr.materials.append(mats[1]);cable['role']='Shielded stranded service, no traffic route'
        sockets=[]
        for side in ('core','target'):
            sleeve=fittings(name+' / '+side+' gland',collection,row[side+'_point'],row[side+'_normal'],mats,group)
            sleeve['receiver_object']=row[side+'_surface'];sleeve['receiver_position']=row[side+'_point'];sockets.append(sleeve.name)
        record.update(root=group.name,conduit=cable.name,glands=sockets)
    return output

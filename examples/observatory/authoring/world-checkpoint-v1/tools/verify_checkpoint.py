"""Verify geometry/projection, asset record coverage and pixel exclusion in freshly reopened native copies."""
import argparse
from array import array
import hashlib
import json
from pathlib import Path
import sys
import bpy


def stable(value):
    return hashlib.sha256(json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()


def strings(x):
    return [getattr(v,'name','') for v in x]


def packed_values(seq, field, n, typ):
    v=array(typ,[0])*(len(seq)*n)
    if v:
        seq.foreach_get(field,v)
    return v.tobytes()


def mesh_signature(mesh):
    h=hashlib.sha256()
    for members,field,k,typ in [(mesh.vertices,'co',3,'f'),(mesh.edges,'vertices',2,'i'),(mesh.loops,'vertex_index',1,'i'),
                                (mesh.polygons,'loop_total',1,'i'),(mesh.polygons,'material_index',1,'i'),(mesh.polygons,'use_smooth',1,'b')]:
        h.update(packed_values(members,field,k,typ))
    for uv in mesh.uv_layers:
        h.update(uv.name.encode())
        h.update(packed_values(uv.data,'uv',2,'f'))
    for attrib in mesh.attributes:
        if attrib.data_type=='FLOAT_VECTOR' and 'normal' in attrib.name.lower():
            h.update(packed_values(attrib.data,'vector',3,'f'))
    h.update(stable(strings(mesh.materials)).encode())
    return h.hexdigest()


def camera_signature(camera):
    return [camera.type,camera.lens,camera.sensor_fit,camera.sensor_width,camera.sensor_height,
            camera.shift_x,camera.shift_y,camera.ortho_scale,camera.clip_start,camera.clip_end]


def value(v):
    if isinstance(v,(bool,int,float,str)): return v
    if hasattr(v,'name'):return v.name
    try:return list(v)
    except TypeError:return None


def graph_signature(material):
    if not material or not material.node_tree:
        return None
    t=material.node_tree
    nodes={}
    for node in t.nodes:
        sockets=[(s.identifier,value(s.default_value)) for s in node.inputs if hasattr(s,'default_value')]
        nodes[node.name]=[node.bl_idname,sockets]
    links=sorted((l.from_node.name,l.from_socket.identifier,l.to_node.name,l.to_socket.identifier) for l in t.links)
    return stable([nodes,links])


def digest_scene(path):
    bpy.ops.wm.open_mainfile(filepath=str(path),load_ui=False,use_scripts=False)
    excluded={o for s in bpy.data.scenes if s.name=='02 | Selected portrait' for o in s.objects}
    visible={o for s in bpy.data.scenes if s.name!='02 | Selected portrait' for o in s.objects}
    excluded-=visible
    objs=[o for o in bpy.data.objects if o not in excluded]
    # Graphs and resources on source-only reference objects are outside the editable world.
    models={o.data for o in objs if o.type=='MESH'}
    surfaces={m.material for o in objs for m in o.material_slots if m.material}
    matkey={m.name_full:graph_signature(m) for m in surfaces}
    objectkey={}
    for o in objs:
        data=o.data
        row=[o.type,getattr(data,'name_full',''),getattr(o.parent,'name_full',''),
             [v for col in o.matrix_local for v in col],o.hide_render,o.hide_viewport,sorted(c.name_full for c in o.users_collection)]
        if o.type=='CAMERA':row.append(camera_signature(o.data))
        if o.type=='FONT':row.extend([data.body,data.size,data.extrude,data.bevel_depth])
        if o.type=='CURVE':
            splines=[]
            for sp in data.splines:
                splines.append([sp.type,sp.use_cyclic_u,[list(p.co) for p in sp.points],
                                [[list(p.co),list(p.handle_left),list(p.handle_right)] for p in sp.bezier_points]])
            row.extend([splines,data.bevel_depth,data.extrude,data.resolution_u])
        objectkey[o.name_full]=stable(row)
    cameras={s.name_full:[getattr(s.camera,'name_full',''),s.render.resolution_x,s.render.resolution_y,s.render.resolution_percentage]
             for s in bpy.data.scenes if s.name!='02 | Selected portrait'}
    records={}
    for c in bpy.data.collections:
        if c.asset_data:
            records[c.name_full]={k:value(c.get(k)) for k in ('artifact_id','owner_room','carrier_asset_id','room_memberships','room_id','asset_id','annotation_number','family') if k in c}
    return {'objects':objectkey,'mesh_geometry':{m.name_full:mesh_signature(m) for m in models},'shader_graphs':matkey,
            'scene_cameras':cameras,'asset_records':records}


def enforce_clean(root, file):
    bad={}
    for kind in ('images','texts','movieclips','sounds','volumes','cache_files','masks'):
        if len(getattr(bpy.data,kind)):bad[kind]=len(getattr(bpy.data,kind))
    if any(f.packed_file or f.filepath not in ('','<builtin>') for f in bpy.data.fonts):
        bad['external_fonts']=True
    for prop in bpy.data.bl_rna.properties:
        if prop.type!='COLLECTION': continue
        group=getattr(bpy.data,prop.identifier)
        if not hasattr(group,'values'):continue
        for item in group:
            p=getattr(item,'preview',None)
            if p and (p.image_size[0] or p.icon_size[0]):
                bad['preview']=item.name_full
    for m in bpy.data.meshes:
        if len(m.color_attributes):
            bad['baked_colors']=m.name_full
    linked=[]
    for lib in bpy.data.libraries:
        target=(file.parent/lib.filepath.removeprefix('//')).resolve()
        if not lib.filepath.startswith('//') or root not in target.parents or not target.is_file():
            bad['external_library']=lib.filepath
        linked.append(lib.filepath)
    actual=set(bpy.utils.blend_paths(absolute=False))
    if actual-set(linked):
        bad['external_paths']=sorted(actual-set(linked))
    return bad


def verify(pubroot,srcroot,path):
    relative=path.relative_to(pubroot)
    before=digest_scene(srcroot/relative)
    after=digest_scene(path)
    bad=enforce_clean(pubroot,path)
    result={}
    for field in before:
        if before[field]!=after[field]:
            left,right=before[field],after[field]
            bad[field]={'absent':sorted(set(left)-set(right))[:12],'extra':sorted(set(right)-set(left))[:12],
                        'changed':[k for k in left.keys()&right.keys() if left[k]!=right[k]][:12]}
        result[field]={'count':len(after[field]),'sha256':stable(after[field])}
    return {'relative_file':str(relative),'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
            'signature':result,'errors':bad}


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--source',type=Path,required=True)
    parser.add_argument('--checkpoint',type=Path,required=True)
    parser.add_argument('--receipts',type=Path,required=True)
    parser.add_argument('--role',action='append')
    parser.add_argument('--only',action='append',default=[])
    a=parser.parse_args(sys.argv[sys.argv.index('--')+1:]); root=a.checkpoint.resolve()
    a.receipts.mkdir(exist_ok=True,parents=True)
    failure=False
    for role in a.role or ['rooms','featured','workflow','equipment-library','review-scenes']:
        for file in sorted((root/role).rglob('*.blend')):
            if a.only and file.stem not in a.only:continue
            rec=verify(root,a.source.resolve(),file)
            (a.receipts/(role+'__'+file.stem+'.json')).write_text(json.dumps(rec,indent=2)+'\n')
            failure = failure or bool(rec['errors'])
            print('CHECK',file.stem,'ERRORS',rec['errors'],flush=True)
    if failure:
        raise ValueError('Native geometry or public media checks failed; inspect the per-file receipts')

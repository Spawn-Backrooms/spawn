"""Verify F01 against the adjacent public checkpoint in Blender 4.3.2, without saving scenes.

Run blender --offline-mode --factory-startup --disable-autoexec -b --python-exit-code 1
-P build/verify_blender.py -- --out /path/to/result.json from the F01 project directory.
"""
import argparse
from array import array
import csv
import hashlib
import json
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


PHYSICAL = {'MESH', 'CURVE', 'FONT', 'SURFACE', 'META'}
POSE_FIELDS = ('id','site_id','status','instance','matrix','door','normal','bounds','door_width','back','outward')
VERIFIED_SITE_DIGEST = '041edb258e00ffe4c84cfa60db49e79b1681c5156779dbe3cb16999beeaaa031'
BASELINE_HASH = 'd6141184e600989e5a08516cb7485de056ac4c60fde7368f89864d5f04be4555'
MANIFEST_HASH = '5f133efbc952e64a690b803ffdcb3ce2865306c72af565956e23565b909552a8'


def require(condition, description):
    if not condition:
        raise ValueError(description)


def digest(value):
    encoded = json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()
    return hashlib.sha256(encoded).hexdigest()


def file_hash(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def open_scene(path):
    bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False, use_scripts=False)
    bpy.context.view_layer.update()
    return bpy.context.scene


def mesh_digest(mesh):
    h = hashlib.sha256()
    def add(items, field, width, dtype):
        data = array(dtype, [0]) * (len(items) * width)
        items.foreach_get(field, data)
        h.update(data.tobytes())
    for items, field, n, t in ((mesh.vertices,'co',3,'f'),(mesh.edges,'vertices',2,'i'),
                              (mesh.loops,'vertex_index',1,'i'),(mesh.polygons,'loop_total',1,'i'),
                              (mesh.polygons,'material_index',1,'i'),(mesh.polygons,'use_smooth',1,'b')):
        add(items, field, n, t)
    for uv in mesh.uv_layers:
        h.update(uv.name.encode())
        add(uv.uv, 'vector', 2, 'f')
    for attr in mesh.color_attributes:
        h.update(attr.name.encode())
        add(attr.data, 'color', 4, 'f')
    return h.hexdigest()


def curve_digest(data):
    if hasattr(data, 'body'):
        return digest([data.body,data.size,data.extrude,data.bevel_depth,data.font.name,
                       data.align_x,data.align_y,data.space_line,data.space_character])
    paths = []
    for sp in data.splines:
        bezier = [[list(p.co),list(p.handle_left),list(p.handle_right),p.tilt,p.radius]
                  for p in sp.bezier_points]
        poly = [[list(p.co),p.tilt,p.radius] for p in sp.points]
        paths.append([sp.type,sp.order_u,sp.use_cyclic_u,sp.resolution_u,bezier,poly])
    return digest([data.dimensions,data.bevel_depth,data.bevel_resolution,paths])


def objects_fingerprint(objects):
    fingerprint = {}
    geometries = {}
    for ob in objects:
        data = ob.data
        payload = None
        if ob.type in {'MESH','CURVE','FONT'}:
            key = data.as_pointer()
            if key not in geometries:
                geometries[key] = mesh_digest(data) if ob.type == 'MESH' else curve_digest(data)
            payload = geometries[key]
        elif ob.type == 'LIGHT':
            payload = [data.type,list(data.color),data.energy,data.use_shadow]
        elif ob.type == 'CAMERA':
            payload = [data.lens,data.type,data.sensor_width,data.shift_x,data.shift_y,data.clip_end]
        fingerprint[ob.name] = digest([
            ob.type,ob.parent.name if ob.parent else None,data.name if data else None,payload,
            [list(r) for r in ob.matrix_world],[list(r) for r in ob.matrix_parent_inverse],
            ob.hide_render,ob.hide_viewport,sorted(c.name for c in ob.users_collection),
            [slot.name for slot in ob.material_slots],[[m.name,m.type,m.show_render] for m in ob.modifiers]
        ])
    return fingerprint


def collect_owner_objects(scene):
    selected = {}
    def visit(layer):
        if layer.exclude or layer.collection.hide_render:
            return
        if layer.collection.name in {'02 | Orthographic model views', '03 | Studio lighting'}:
            return
        for ob in layer.collection.objects:
            if ob.type in PHYSICAL and not ob.hide_render:
                selected[ob.name] = np.asarray(ob.matrix_world, dtype=float).copy()
        for child in layer.children:
            visit(child)
    visit(scene.view_layers[0].layer_collection)
    return selected


def verify_media():
    for group in ('images','movieclips','volumes','sounds','cache_files','masks'):
        require(len(getattr(bpy.data,group)) == 0, 'Unexpected media datablocks in ' + group)
    total = 0
    for prop in bpy.data.bl_rna.properties:
        if prop.type != 'COLLECTION':
            continue
        for item in getattr(bpy.data,prop.identifier):
            if not isinstance(item,bpy.types.ID):
                continue
            total += 1
            require(not getattr(item,'packed_file',None),'Packed ID: '+item.name)
            prev = getattr(item,'preview',None)
            require(not prev or not (any(prev.image_size) or any(prev.icon_size)), 'Asset preview: '+item.name)
    require(all(v.filepath in ('','<builtin>') for v in bpy.data.fonts),'External font dependency')
    return total


def triangles(ob, matrix, deps):
    ev = ob.evaluated_get(deps)
    mesh = ev.to_mesh()
    try:
        v = [matrix @ p.co for p in mesh.vertices]
        mesh.calc_loop_triangles()
        return v, [tuple(t.vertices) for t in mesh.loop_triangles]
    finally:
        ev.to_mesh_clear()


def world_tree(vertices, triangles):
    return BVHTree.FromPolygons(vertices,triangles,all_triangles=True,epsilon=0.0)


def inspect_mounts(scene, structures, occurrences):
    deps = bpy.context.evaluated_depsgraph_get()
    by_role = {(o.get('formation_campus'),o.get('architecture_role')):o for o in scene.objects
               if o.type == 'MESH' and o.get('architecture_role')}
    cores = shoes = 0
    for campus in structures:
        cid = campus['campus_id']
        spine = by_role[cid,'Undercroft / load spine']
        spine_tree = world_tree(*triangles(spine,spine.matrix_world,deps))
        for room in campus['room_connections']:
            if room['status'] != 'connected':
                continue
            rid = room['room_id']
            bearing = by_role[cid,room['structure']]
            v, f = triangles(bearing,bearing.matrix_world,deps)
            require(spine_tree.overlap(world_tree(v,f)), 'Unseated core bracket for '+rid)
            cores += 1
            for seat in room['evaluated_room_seats']:
                target, pose = occurrences[rid][seat['mesh']]
                anchor = Vector(seat['underside_world'])
                region = [tri for tri in f if all((v[k]-anchor).length < .27 for k in tri)]
                require(region, 'Empty seat region for '+rid)
                receiver = world_tree(*triangles(target,pose,deps))
                require(world_tree(v,region).overlap(receiver), 'Shoe misses room underside for '+rid)
                shoes += 1
    require((cores,shoes)==(110,220),'Incomplete mount coverage.')
    return cores,shoes


def verify(project):
    checkpoint = (project.parent/'world-checkpoint-v1').resolve()
    assembly = project/'assembly/Observatory-Formation.blend'
    baseline = checkpoint/'Observatory-first-pass.blend'
    manifest = checkpoint/'manifest.json'
    require(file_hash(baseline)==BASELINE_HASH and file_hash(manifest)==MANIFEST_HASH,'Checkpoint identity differs.')
    plan = json.loads((project/'layout/formation.json').read_text())
    sites = [[c['id'],[[room[k] for k in POSE_FIELDS] for room in c['rooms']]] for c in plan['campuses']]
    require(digest(sites)==VERIFIED_SITE_DIGEST,'A reviewed F01 room pose, threshold or bound has changed.')
    rows = {r['id']:r for c in plan['campuses'] for r in c['rooms']}
    owner_meta = {Path(v['relative_file']).stem:v for v in json.loads(manifest.read_text())['files']
                  if v['relative_file'].split('/')[0] in {'rooms','featured'}}
    require(len(rows)==111 and len(plan['campuses'])==11 and set(rows)==set(owner_meta),'Incorrect room roster.')
    base_scene = open_scene(baseline)
    retained = objects_fingerprint(base_scene.objects)
    with (checkpoint/'world-placements.csv').open() as stream:
        roots = [row['registered_root'] for row in csv.DictReader(stream)]
    require(len(roots)==97 and all(k in retained for k in roots),'Registered placement inventory differs.')
    route_data = json.loads((project/'build/context.json').read_text())['routes']
    route_objs = [base_scene.objects[row['id']] for row in route_data]
    require(all(ob.type=='CURVE' for ob in route_objs),'A registered route lost its native curve.')
    routes = {ob.name:sum(len(s.points)+len(s.bezier_points) for s in ob.data.splines) for ob in route_objs}
    require(len(routes)==57 and sum(routes.values())==1383,'Registered route inventory differs.')
    local_matrix = {}
    owner_paths = {}
    for rid, r in sorted(rows.items()):
        if rid == 'GRAIN-02':
            require(r['status']=='Retained' and r['instance'] in retained,'GRAIN registration differs.')
            continue
        owner = owner_meta[rid]
        path = (checkpoint/owner['relative_file']).resolve()
        require((project/r['library']).resolve()==path and file_hash(path)==owner['sha256']==r['library_sha256'],
                'Wrong or missing source owner for '+rid)
        scene = open_scene(path)
        require(len(bpy.data.libraries)==0, 'Room contains a nested external owner: '+rid)
        local_matrix[rid] = collect_owner_objects(scene)
        owner_paths[rid] = path
    require(sum(map(len,local_matrix.values()))==24100,'Source-owner geometry inventory differs.')
    scene = open_scene(assembly)
    by_name = {o.name:o for o in scene.objects if not o.library}
    require(set(retained)<=set(by_name),'Registered scene objects are missing.')
    unchanged = objects_fingerprint(by_name[n] for n in retained)
    require(unchanged==retained,'Registered geometry, properties, visibility or transform changed.')
    resolved = set()
    for lib in bpy.data.libraries:
        require(lib.filepath.startswith('//') and not lib.is_missing,'Missing or absolute library reference.')
        target = (assembly.parent/lib.filepath[2:]).resolve()
        require(target.is_relative_to(checkpoint) and target.is_file(),'Library outside the relocated checkpoint.')
        resolved.add(target)
    require(resolved==set(owner_paths.values()) and len(bpy.data.libraries)==110,'Incorrect direct library links.')
    occurrences = {rid:{} for rid in owner_paths}
    maxima = {'site_matrix':0.0,'linked_geometry_matrix':0.0}
    pads = {o.get('room_id') for o in scene.objects if o.get('role')=='Arrival pad'}
    require(pads==set(owner_paths),'Missing or wrong arrival pads.')
    for rid,r in rows.items():
        ob = by_name[r['instance']]
        matrix_error = np.abs(np.asarray(ob.matrix_world)-r['matrix']).max()
        maxima['site_matrix'] = max(maxima['site_matrix'],float(matrix_error))
        if rid in owner_paths:
            require(ob.instance_type=='COLLECTION' and ob.get('site_id')==r['site_id'],'Wrong site instance for '+rid)
            group = ob.instance_collection
            require(group is not None and not any(group.instance_offset), 'Unexpected room collection offset.')
            by_owner = {o.name:o for o in group.all_objects if o.type in PHYSICAL and not o.hide_render}
            require(set(by_owner)==set(local_matrix[rid]),'Physical owner selection differs for '+rid)
            for owner in by_owner.values():
                require(owner.library and (assembly.parent/owner.library.filepath[2:]).resolve()==owner_paths[rid],
                        'Physical object is not linked to the indicated owner.')
    graph = bpy.context.evaluated_depsgraph_get()
    for occurrence in graph.object_instances:
        if not occurrence.is_instance or not occurrence.parent:
            continue
        parent = occurrence.parent.original
        rid = parent.get('room_id')
        original = occurrence.object.original
        if rid not in occurrences or original.name not in local_matrix[rid]:
            continue
        pose = occurrence.matrix_world.copy()
        expected = np.asarray(parent.matrix_world) @ local_matrix[rid][original.name]
        error = float(np.abs(np.asarray(pose) - expected).max())
        maxima['linked_geometry_matrix'] = max(maxima['linked_geometry_matrix'],error)
        occurrences[rid][original.name] = (original,pose)
    require(all(set(occurrences[rid])==set(local_matrix[rid]) for rid in occurrences),
            'Source objects missing from evaluated scene instances.')
    require(maxima['site_matrix']<.00003 and maxima['linked_geometry_matrix']<.0001,'Native pose drift.')
    cores,shoes = inspect_mounts(scene,json.loads((project/'layout/architecture.json').read_text()),occurrences)
    inspected = verify_media()
    return {'passed':True,'blender':bpy.app.version_string,'assembly_sha256':file_hash(assembly),
            'baseline_sha256':BASELINE_HASH,'checkpoint_manifest_sha256':MANIFEST_HASH,
            'layout_sha256':file_hash(project/'layout/formation.json'),'immutable_site_pose_sha256':VERIFIED_SITE_DIGEST,
            'campuses':len(plan['campuses']),'physical_room_sites':len(rows),'resolved_relative_public_libraries':len(resolved),
            'editable_linked_physical_objects':sum(map(len,occurrences.values())),'source_objects_verified_in_world_space':24100,
            'unchanged_baseline_objects':len(retained),'unchanged_registered_placement_roots':len(roots),
            'unchanged_registered_route_curves':len(routes),'unchanged_route_spline_points':sum(routes.values()),
            'measured_new_core_bearings':cores,'measured_room_seats_intersecting_owner_mesh':shoes,
            'arrival_pads':len(pads),'retained_grain':rows['GRAIN-02']['instance'],
            'maximum_absolute_native_matrix_element_difference':maxima,'native_ids_screened_for_packing_and_previews':inspected,
            'image_media_datablocks':0,'ids_with_packed_data':0,'id_previews_with_pixels':0,'external_fonts':0}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    record = verify(args.project.resolve())
    args.out.write_text(json.dumps(record, indent=2)+'\n')
    print('PUBLIC_FORMATION_READBACK', record['physical_room_sites'], record['assembly_sha256'])

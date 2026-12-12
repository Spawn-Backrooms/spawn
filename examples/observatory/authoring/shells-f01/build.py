"""Rebuild and independently reopen the public F01 shell checkpoint with Blender 4.3.2."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile

if 'bpy' in sys.modules:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import f02_bearings as bearings
    import grain_foundation as foundation


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def sha(path):
    with path.open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()


def controls(folder):
    manifest = read(folder / 'placements.json')
    form = folder.parent / 'formation-f01'
    layout = form / 'layout/formation.json'
    base = form / 'assembly/Observatory-Formation.blend'
    require(manifest['schema'] == 'observatory-public-shells/1' and manifest['blender'] == '4.3.2', 'Unsupported manifest')
    require(sha(base) == manifest['public_base_sha256'] and sha(layout) == manifest['public_layout_sha256'],
            'The formation or layout is from another revision.')
    sites = {r['id']:r for c in read(layout)['campuses'] for r in c['rooms']}
    updates = {r['id']:r for r in manifest['replacements']}
    require(len(sites) == manifest['registered_sites'] == 111 and len(updates) == len(manifest['replacements'])
            and set(updates) <= set(sites), 'Inconsistent selection or site ledger')
    return base, sites, updates


def error(a, b):
    return max(abs(x-y) for xrow,yrow in zip(a,b) for x,y in zip(xrow,yrow))


def apply_bearings(scene, site, update):
    """Construct only paired shoes with measured installed contacts in the manifest."""
    import bpy
    import bmesh
    from mathutils import Vector
    up = Vector((0,0,1))
    front = Vector(site['outward']).normalized()
    right = up.cross(front)
    origin = Vector(site['back'])
    arms = update['bearing_extensions']
    if arms and 'f02_recipe' in arms[0]:
        require(all('f02_recipe' in arm for arm in arms), 'Unexpected mixed support records')
        bearings.replay_public(scene, site, arms)
        return
    for index,record in enumerate(arms, 1):
        anchor = scene.objects[record['original_shoe']]
        shoe, wall = map(Vector, [record['shoe'],record['housing']])
        a = shoe + front * max(-.056,.004-(shoe-origin).dot(front))
        b = wall + front * .030
        run = (b-a).dot(front)
        curb = max(origin.z+.001,shoe.z-.009)-shoe.z
        vertices, faces = [], []
        def prism(start, end, half, low_a, high_a, low_b, high_b):
            k = len(vertices)
            for center,low,high in [(start,low_a,high_a),(end,low_b,high_b)]:
                vertices.extend(center+right*x+up*z-shoe for x,z in
                                [(-half,low),(half,low),(half,high),(-half,high)])
            faces.extend(tuple(k+i for i in quad) for quad in
                         [(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)])
        require(run > 0, 'Invalid support span')
        # Short rails may put the end of the foot behind the original seat.
        # Keep the existing quarter-run profile where it already makes contact.
        foot_length = min(.16,run*.25)
        to_seat = (shoe-a).dot(front)
        if foot_length <= to_seat+.0015:
            foot_length = min(run,to_seat+.015)
        prism(a, a+front*foot_length, .146,curb,.070,curb,.070)
        prism(a,b,.100,.061,.093,-.100,-.066)
        prism(a,b,.061,.083,.207,-.075,.066)
        prism(a,b,.123,.195,.232,.055,.097)
        prism(b-front*min(.12,run*.15),b,.148,-.118,.111,-.118,.111)
        name = site['site_id']+' | Shell rear bearing '+str(index)
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(vertices, [], faces)
        normals = bmesh.new()
        normals.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(normals,faces=list(normals.faces))
        normals.to_mesh(mesh)
        normals.free()
        ob = bpy.data.objects.new(name,mesh)
        anchor.users_collection[0].objects.link(ob)
        ob.location = shoe
        ob['site_id'] = site['site_id']
        bevel = ob.modifiers.new('Structural edge break','BEVEL')
        bevel.width,bevel.segments = .005,2


def install(folder, target):
    import bpy
    from mathutils import Matrix
    base, sites, updates = controls(folder)
    require(Path(bpy.data.filepath).resolve() == base.resolve(), 'Wrong source assembly')
    scene = bpy.context.scene
    # The source is one directory deeper. Rebase its 110 public library paths before saving.
    for lib in bpy.data.libraries:
        require(lib.filepath.startswith('//../../world-checkpoint-v1/'), 'Unexpected source owner '+lib.name)
        lib.filepath = '//' + lib.filepath[len('//../'):]
    for rid,data in updates.items():
        row = sites[rid]
        site = scene.objects[row['instance']]
        require(error(site.matrix_world, row['matrix']) < .0001 and data['site_id'] == row['site_id'], rid+' original site differs')
        path = folder/'proxies'/(rid+'.blend')
        name = 'Shell | '+rid
        with bpy.data.libraries.load(str(path), link=True) as (source, dest):
            require(name in source.collections, rid+' collection is absent')
            dest.collections = [name]
        proxy = dest.collections[0]
        proxy.library.filepath = '//proxies/'+rid+'.blend'
        require(max(abs(v-w) for v,w in zip(proxy.instance_offset,data['collection_offset'])) < .00001, rid+' proxy origin changed')
        holder = bpy.data.objects.new('Installed shell | '+rid,None)
        holder.instance_type,holder.instance_collection = 'COLLECTION',proxy
        local = site.matrix_world.inverted() @ Matrix(data['world_from_collection'])
        if rid == 'GRAIN-02':
            require(site.instance_type == 'NONE' and site.get('registered_instance_id') == 'grain-restoration-primary', 'Unknown GRAIN root')
            site.users_collection[0].objects.link(holder)
            holder.parent = site
            holder.matrix_basis = local
        else:
            old = site.instance_collection
            require(old and old.name == 'Formation | '+rid and old.get('source_room') == rid, rid+' original owner changed')
            # A fake user retains the full editable source group off-scene for rollback.
            old.use_fake_user = True
            wrapped = bpy.data.collections.new('Fitted shell | '+rid)
            wrapped.objects.link(holder)
            holder.matrix_world = local
            site.instance_collection = wrapped
        for name,old_state in data['source_visibility'].items():
            ob = scene.objects.get(name)
            require(ob is not None, rid+' missing original object '+name)
            require([ob.hide_viewport,ob.hide_render] == old_state, rid+' original visibility changed: '+name)
            ob.hide_viewport = ob.hide_render = True
        apply_bearings(scene, row, data)
    foundation.install(scene,read(folder/'placements.json')['foundation_study'])
    scene['site_ledger'] = '//../formation-f01/layout/formation.json'
    scene['shell_placements'] = '//placements.json'
    bpy.context.preferences.filepaths.save_version = 0
    bpy.context.view_layer.update()
    bpy.ops.wm.save_as_mainfile(filepath=str(target),check_existing=False,relative_remap=False,compress=False)


def verify(folder, path, report):
    import bpy
    from mathutils import Vector
    _, sites, updates = controls(folder)
    scene = bpy.context.scene
    target = Path(bpy.data.filepath)
    require(target.resolve() == path.resolve(), 'Verification opened a different file')
    owners, changed = {}, {}
    retained_count = 0
    protected_total = 0
    for rid,row in sites.items():
        native = row['status'] == 'Retained'
        site = scene.objects[row['instance']]
        require(error(site.matrix_world,row['matrix']) < .0001,rid+' registered matrix differs')
        if native:
            require(rid == 'GRAIN-02' and not site.instance_collection and site.get('registered_instance_id') == 'grain-restoration-primary', 'GRAIN root changed')
        else:
            baseline = bpy.data.collections.get('Formation | '+rid)
            require(baseline and baseline.get('source_room') == rid and baseline.get('public_owner_sha256') == row['library_sha256'], rid+' owner metadata differs')
            libs = {o.library for o in baseline.all_objects if o.type == 'MESH' and o.library}
            require(len(libs) == 1 and next(iter(libs)).filepath == '//'+row['library'], rid+' wrong original mesh owner')
        d = updates.get(rid)
        if not d:
            require(native or site.instance_collection == baseline,rid+' unselected owner changed')
            retained_count += 1
            continue
        holder = bpy.data.objects['Installed shell | '+rid]
        if native:
            require(holder.parent == site, rid+' detached shell')
            world = holder.matrix_world.copy()
            for name in d['protected_components']:
                ob = scene.objects[name]
                require(not ob.hide_viewport and not ob.hide_render, name+' protected but hidden')
                protected_total += 1
        else:
            require(baseline.use_fake_user and baseline not in list(scene.collection.children_recursive),rid+' displaced room is visible')
            require(site.instance_collection.name == 'Fitted shell | '+rid and holder in list(site.instance_collection.objects),rid+' shell is disconnected')
            world = site.matrix_world @ holder.matrix_world
        require(error(world,d['world_from_collection']) < .0001,rid+' installed transform changed')
        col = holder.instance_collection
        require(col.name == 'Shell | '+rid and col.library and col.library.filepath == '//proxies/'+rid+'.blend',rid+' wrong proxy owner')
        owners[col.library.as_pointer()] = rid
        axis = {'+X':(1,0,0),'-X':(-1,0,0),'+Y':(0,1,0),'-Y':(0,-1,0)}[d['front_axis']]
        if 'entry_axis' in d:
            axis = d['entry_axis']
            facade = (world.to_3x3() @ Vector(d['facade_vector'])).normalized()
            require((facade-Vector(d['facade_direction_world'])).length < .00001, rid+' facade moved')
        front_error = ((world.to_3x3()@Vector(axis)).normalized()-Vector(row['normal']).normalized()).length
        sill_error = (world @ Vector(d['sill_in_collection'])-Vector(row['door'])).length
        scales = world.to_scale()
        require(sill_error <= .0003 and front_error < .00001 and max(scales)-min(scales)<.0001, rid+' front, scale or sill drift')
        for name in d['source_visibility']:
            ob = scene.objects[name]
            require(ob.hide_viewport and ob.hide_render,rid+' superseded source is still visible: '+name)
        for index,arm in enumerate(d['bearing_extensions'],1):
            ob = scene.objects[row['site_id']+' | Shell rear bearing '+str(index)]
            if 'f02_recipe' in arm:
                require(arm['object'] == ob.name and ob.type == 'MESH', rid+' wrong support owner')
                continue
            require(ob.type=='MESH' and len(ob.data.vertices)==40 and ob.get('site_id')==row['site_id'],rid+' missing bearing')
            for point,threshold in [(arm['shoe'],.04),(arm['housing'],.16)]:
                p = Vector(point); up = Vector((0,0,1)); inv = ob.matrix_world.inverted()
                for direction,tolerance,distance in [(up,threshold,-.45),(-up,.35,.50)]:
                    ok,hit,_,_ = ob.ray_cast(inv@(p+up*distance),inv.to_3x3()@direction)
                    dz=(ob.matrix_world@hit).z-p.z
                    require(ok and -.20 < dz < tolerance,rid+' bearing misses its contact')
        changed[rid]={'site':row['site_id'],'sill_error_m':sill_error,'front_vector_error':front_error,
                      'proxy_sha256':sha(folder/'proxies'/(rid+'.blend')),'bearing_extensions':len(d['bearing_extensions'])}
    points = {rid:[] for rid in updates}
    support_surfaces = {rid:[] for rid in updates}
    triangles = {rid:0 for rid in updates}
    for it in bpy.context.evaluated_depsgraph_get().object_instances:
        ob = it.object
        if it.is_instance and ob.type=='MESH' and ob.original.library:
            rid = owners.get(ob.original.library.as_pointer())
            if rid:
                require(len(ob.data.polygons)>0,rid+' empty mesh')
                ob.data.calc_loop_triangles()
                triangles[rid] += len(ob.data.loop_triangles)
                points[rid].extend(it.matrix_world@Vector(p) for p in ob.bound_box)
                support_surfaces[rid].append((ob.original, it.matrix_world.copy()))
    for rid,coords in points.items():
        require(coords,rid+' no evaluated geometry')
        row = sites[rid]
        support_checks = []
        from mathutils import Matrix
        world = Matrix(updates[rid]['world_from_collection'])
        surfaces = [(ob, world.inverted() @ pose) for ob,pose in support_surfaces[rid]]
        for arm in updates[rid]['bearing_extensions']:
            if 'f02_recipe' in arm:
                bridge = scene.objects[arm['object']]
                support_checks.append(bearings.verify_arm(row,arm,bridge,surfaces,world))
        for contact in updates[rid].get('direct_contacts',[]):
            support_checks.append(bearings.verify_direct(row,contact,surfaces,world))
        if support_checks:
            require(len(support_checks)==2, rid+' missing second housing contact')
            changed[rid]['support_proof'] = support_checks
        origin,front,up = Vector(row['back']),Vector(row['outward']).normalized(),Vector((0,0,1))
        local=[tuple((p-origin).dot(axis) for axis in (up.cross(front),front,up)) for p in coords]
        bounds=[[fn(p[i] for p in local) for i in range(3)] for fn in (min,max)]
        delta=error(bounds,updates[rid]['bounds_in_slot'])
        require(delta<.002,rid+' evaluated envelope error '+str(delta))
        if 'triangles' in updates[rid]:
            require(triangles[rid] == updates[rid]['triangles'],rid+' triangle count differs')
        if 'library_sha256' in updates[rid]:
            require(changed[rid]['proxy_sha256'] == updates[rid]['library_sha256'],rid+' proxy hash differs')
        changed[rid].update(evaluated_meshes=len(coords)//8,triangles=triangles[rid],bounds_error_m=delta)
    for lib in bpy.data.libraries:
        require(lib.filepath.startswith(('//../world-checkpoint-v1/','//proxies/'))
                and Path(bpy.path.abspath(lib.filepath)).is_file(), 'Unresolved or nonportable library '+lib.name)
    proof = {'schema':'public-shell-reopen/1','passed':True,'blender':bpy.app.version_string,
             'assembly_sha256':sha(path),'placements_sha256':sha(folder/'placements.json'),
             'registered_sites_verified':len(sites),'original_sites_retained':retained_count,
             'replaced_sites_verified':len(changed),'protected_GRAIN_components':protected_total,
             'relative_libraries_verified':len(bpy.data.libraries),'replacements':changed}
    proof['foundation_study'] = foundation.verify(scene,read(folder/'placements.json')['foundation_study'])
    report.write_text(json.dumps(proof,indent=2)+'\n',encoding='utf-8')
    print('Verified',len(sites),'sites;',len(changed),'installed shells.',flush=True)


def portable_native(raw, output, expected):
    """Remove runtime owner pathname caches from this fixed public Blender 4.3.2 schema."""
    import mmap
    header = struct.Struct('<4sIQII')
    with raw.open('r+b') as stream, mmap.mmap(stream.fileno(),0) as data:
        require(data[:12] == b'BLENDER-v403','Unexpected native envelope')
        cursor = 12
        libraries = set()
        dna = None
        while cursor+header.size <= len(data):
            tag,length,_,sdna,count = header.unpack_from(data,cursor)
            block = cursor+header.size
            cursor = block+length
            require(cursor <= len(data),'Truncated native block')
            if tag == b'DNA1':
                dna = hashlib.sha256(data[block:cursor]).hexdigest()
            elif tag == b'LI\0\0':
                require(count==1 and length==2304,'Unrecognized library record')
                name = bytes(data[block+208:block+1232]).split(b'\0',1)[0].decode()
                require(name in expected and name not in libraries,'Unexpected persistent link '+name)
                libraries.add(name)
                # Library.runtime.filepath_abs[1024] is machine-local and recomputed on open.
                data[block+1256:block+2280] = bytes(1024)
            elif tag == b'DATA' and sdna == 804:
                # FileSelectParams.dir[1090], file[256], renamefile[256]. Blender
                # repopulates file-browser history from local preferences on save.
                require(length == 2088 and count == 1,'Unexpected file browser state')
                data[block+96:block+1698] = bytes(1602)
            elif tag == b'GLOB':
                require(length >= 1024,'Unexpected FileGlobal record')
                # FileGlobal.filename[1024] is the recovery origin, not a dependency.
                name = bytes(data[cursor-1024:cursor]).split(b'\0',1)[0]
                if name.startswith((b'/',b'\\')) or (len(name)>2 and name[1:3] in (b':/',b':\\')):
                    data[cursor-1024:cursor] = bytes(1024)
            elif tag == b'ENDB':
                break
        require(dna == '26245ba53e256375178f5cd806cdcfdbed9a3b1d40e3a5f7f525afefd6eeceaa'
                and libraries == expected and cursor == len(data) and tag == b'ENDB','Unexpected native schema or link set')
        data.flush()
    # Compression changes storage only. The uncompressed .blend is equally portable.
    compressor = shutil.which('zstd')
    if compressor:
        with output.open('wb') as dest:
            subprocess.run([compressor,'-q','-T1','-4','-c',str(raw)],stdout=dest,check=True)
    else:
        shutil.copyfile(raw,output)


def run_native(args):
    import bpy
    require(bpy.app.version == (4,3,2),'Use Blender 4.3.2')
    mode,folder,target,report = args
    folder,path,report = Path(folder),Path(target),Path(report)
    if mode == 'install':
        install(folder,path)
    elif mode == 'verify':
        verify(folder,path,report)
    else:
        raise ValueError('Unknown process mode')


def cli():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--blender',default='blender',help='Blender 4.3.2 executable')
    parser.add_argument('--verify-only',action='store_true',help='Reopen the already-built native master and verify its placements')
    options = parser.parse_args()
    # absolute() deliberately preserves the user-facing package directory if it is symlinked.
    package = Path(__file__).absolute().parent
    base,sites,updates = controls(package)
    public_owners = {'//'+s['library'] for s in sites.values() if s['status']!='Retained'}
    proxy_paths = {'//proxies/'+rid+'.blend' for rid in updates}
    missing=[rel for rel in sorted(proxy_paths) if not (package/rel[2:]).is_file()]
    require(not missing,'Missing public shell proxies: '+', '.join(missing))
    for rid,row in updates.items():
        if 'library_sha256' in row:
            require(sha(package/'proxies'/(rid+'.blend')) == row['library_sha256'],rid+' public library hash mismatch')
    master,receipt = package/'Observatory-Shells.blend', package/'verification.json'
    def existing_master():
        if not master.exists():
            return None
        require(receipt.is_file(),'Existing master has no verification.json. Move it aside before rebuilding.')
        checksum = sha(master)
        baseline = read(receipt)
        require(baseline.get('passed') is True and baseline.get('assembly_sha256') == checksum,
                'Existing master differs from its verification. Move it aside before rebuilding.')
        return checksum
    authorized_source = None if options.verify_only else existing_master()
    def invoke(mode, file, out, proof):
        subprocess.run([options.blender,'-b','--factory-startup','--offline-mode','--disable-autoexec',
                        '-t','2',str(file),'--python-exit-code','2','-P',str(Path(__file__).absolute()),
                        '--',mode,str(package),str(out),str(proof)],check=True)
    # Pending masters live beside the deliverable so their relative links resolve identically.
    with tempfile.TemporaryDirectory(prefix='.assembly-',dir=package) as temp:
        working = Path(temp)
        with tempfile.NamedTemporaryFile(prefix='.shell-staging-',suffix='.blend',dir=package,delete=False) as temp_master:
            candidate = Path(temp_master.name)
        try:
            pending = working/'verification.json'
            if options.verify_only:
                invoke('verify',master,master,pending)
            else:
                raw = working/'uncompressed.blend'
                invoke('install',base,raw,pending)
                portable_native(raw,candidate,public_owners|proxy_paths)
                invoke('verify',candidate,candidate,pending)
                require(existing_master() == authorized_source,'Existing master changed during the build.')
                os.replace(candidate,master)
            os.replace(pending,receipt)
        finally:
            candidate.unlink(missing_ok=True)
    print('Verified native master:',master.name,'—',receipt.name)

if __name__ == '__main__':
    if '--' in sys.argv and 'bpy' in sys.modules:
        run_native(sys.argv[sys.argv.index('--')+1:])
    else:
        cli()

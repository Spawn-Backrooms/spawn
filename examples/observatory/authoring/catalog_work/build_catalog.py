"""Build the reviewed-source SPAWN catalog as independently loadable GLB candidates.

Run with Blender 4.3.2. This builder never executes the imported pack's starter
scripts and never rewrites its immutable source files. Each LOD is authored by
the same recipe at a deliberate detail level; triangle budgets are measured
after export. A successful build is a geometry delivery, not production approval.
"""
import argparse
import csv
import hashlib
import json
import math
import platform
import struct
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Matrix, Quaternion, Vector

HERE = Path(__file__).resolve().parent
PACKAGE = HERE.parent.parent
CSV_PATH = PACKAGE / 'production-pack/v2.0/source/01-3D-ART-AND-MODELING/asset-catalog.csv'
DERIVATIVES_PATH = HERE / 'derivatives.json'
sys.path.insert(0, str(HERE))

ROOM_CATEGORIES = {'ShellFamily', 'PrivateVariant', 'HeroRoom', 'InstitutionalMonolith'}
REQUIRED_ROOM_GROUPS = ['Shell_Exterior', 'Interior_Static', 'BlastShutter_Front', 'Colliders_Raycast']
ROOM_ANCHORS = ['Anchor_IN', 'Anchor_OUT', 'Anchor_ECON', 'Anchor_GOV']
COMPONENT = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def descendants(root):
    return [root] + [child for direct in root.children for child in descendants(direct)]


def reset_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for collection in (bpy.data.meshes, bpy.data.curves, bpy.data.materials,
                       bpy.data.cameras, bpy.data.lights):
        for item in list(collection):
            if item.users == 0:
                collection.remove(item)
    bpy.context.scene.unit_settings.system = 'METRIC'
    bpy.context.scene.unit_settings.scale_length = 1.0


def portable_meshes(root):
    """Preserve complete parent/world transforms while converting text/curves."""
    graph = bpy.context.evaluated_depsgraph_get()
    replacements = []
    for old in descendants(root):
        if old.type not in {'CURVE', 'FONT'}:
            continue
        mesh = bpy.data.meshes.new_from_object(old.evaluated_get(graph),
                                              preserve_all_data_layers=True, depsgraph=graph)
        replacements.append((old, mesh))
    for old, mesh in replacements:
        name, world, parent = old.name, old.matrix_world.copy(), old.parent
        child_worlds = [(child, child.matrix_world.copy()) for child in old.children]
        old.name = name + '_authoring_source'
        replacement = bpy.data.objects.new(name, mesh)
        for collection in old.users_collection:
            collection.objects.link(replacement)
        replacement.parent = parent
        replacement.matrix_world = world
        for key in old.keys():
            replacement[key] = old[key]
        for child, child_world in child_worlds:
            child.parent = replacement
            child.matrix_world = child_world
        bpy.data.objects.remove(old, do_unlink=True)
    bpy.context.view_layer.update()


def export_glb(root, output):
    portable_meshes(root)
    # Blender's extruded font triangulation can retain collinear cap triangles.
    # Resolve modifiers and triangulate explicitly, then remove numerically
    # degenerate faces using the same double-precision threshold as the independent
    # binary reader. BMesh.calc_area itself rounded some collinear glyph faces up.
    graph = bpy.context.evaluated_depsgraph_get()
    cleanup = {'processedMeshObjects': 0, 'removedDegenerateTriangles': 0,
               'minimumSquaredDoubleArea': 1e-24}
    for obj in descendants(root):
        if obj.type != 'MESH':
            continue
        mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
        obj.modifiers.clear()
        obj.data = mesh
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.triangulate(bm, faces=list(bm.faces))
        def degenerate(face):
            a, b, c = [tuple(float(value) for value in vertex.co) for vertex in face.verts]
            u = [b[i] - a[i] for i in range(3)]
            v = [c[i] - a[i] for i in range(3)]
            cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
            return sum(value * value for value in cross) <= 1e-24
        degenerates = [face for face in bm.faces if degenerate(face)]
        cleanup['processedMeshObjects'] += 1
        cleanup['removedDegenerateTriangles'] += len(degenerates)
        if degenerates:
            bmesh.ops.delete(bm, geom=degenerates, context='FACES_ONLY')
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='DESELECT')
    for obj in descendants(root):
        obj.hide_set(False)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', use_selection=True,
                              export_yup=True, export_apply=True, export_animations=False,
                              export_cameras=False, export_lights=False, export_extras=True,
                              export_materials='EXPORT', export_image_format='AUTO')
    return cleanup


def glb_metrics(path, root_name):
    """Measure exported payloads, including transforms, instead of mesh estimates."""
    data = path.read_bytes()
    if struct.unpack_from('<III', data) != (0x46546C67, 2, len(data)):
        raise ValueError('Invalid GLB header')
    json_len, json_type = struct.unpack_from('<II', data, 12)
    if json_type != 0x4E4F534A:
        raise ValueError('Missing JSON chunk')
    gltf = json.loads(data[20:20 + json_len])
    bin_header = 20 + json_len
    bin_len, bin_type = struct.unpack_from('<II', data, bin_header)
    if bin_type != 0x004E4942 or bin_header + 8 + bin_len != len(data):
        raise ValueError('Missing or incomplete BIN chunk')
    binary = data[bin_header + 8:]

    def accessor(index):
        a = gltf['accessors'][index]
        if 'sparse' in a:
            raise ValueError('Sparse output is outside this profile')
        view = gltf['bufferViews'][a['bufferView']]
        fmt, component_size = COMPONENT[a['componentType']]
        width = WIDTH[a['type']]
        stride = view.get('byteStride', component_size * width)
        offset = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        return [struct.unpack_from('<' + fmt * width, binary, offset + i * stride)
                for i in range(a['count'])]

    nodes = gltf.get('nodes', [])
    names = [node.get('name') for node in nodes]
    if names.count(root_name) != 1:
        raise ValueError('Exact exported root is missing/ambiguous')
    root_index = names.index(root_name)
    scene = gltf['scenes'][gltf.get('scene', 0)]
    if scene.get('nodes') != [root_index]:
        raise ValueError('Export contains a foreign scene root')
    low = [math.inf] * 3
    high = [-math.inf] * 3
    triangles = 0
    mesh_nodes = 0
    anchors = []
    seen = set()

    def visit(index, parent):
        nonlocal triangles, mesh_nodes
        if index in seen:
            raise ValueError('Exported node hierarchy is not a tree')
        seen.add(index)
        node = nodes[index]
        if 'matrix' in node:
            raw = node['matrix']
            local = Matrix([[raw[c * 4 + r] for c in range(4)] for r in range(4)])
        else:
            rotation = node.get('rotation', [0, 0, 0, 1])
            local = Matrix.LocRotScale(Vector(node.get('translation', [0, 0, 0])),
                                       Quaternion((rotation[3], *rotation[:3])),
                                       Vector(node.get('scale', [1, 1, 1])))
        world = parent @ local
        if node.get('name', '').startswith('Anchor_'):
            orientation = world.to_quaternion().normalized()
            anchors.append({'name': node['name'], 'position': list(world.translation),
                            'rotation': [orientation.x, orientation.y, orientation.z, orientation.w]})
        if 'mesh' in node:
            mesh_nodes += 1
            for primitive in gltf['meshes'][node['mesh']]['primitives']:
                if primitive.get('mode', 4) != 4:
                    raise ValueError('Exported primitive is not TRIANGLES')
                positions = accessor(primitive['attributes']['POSITION'])
                count = gltf['accessors'][primitive['indices']]['count'] if 'indices' in primitive else len(positions)
                if count % 3:
                    raise ValueError('Incomplete triangle list')
                triangles += count // 3
                for position in positions:
                    transformed = world @ Vector(position)
                    if not all(math.isfinite(v) for v in transformed):
                        raise ValueError('Nonfinite exported geometry')
                    for axis, value in enumerate(transformed):
                        low[axis] = min(low[axis], value)
                        high[axis] = max(high[axis], value)
        for child in node.get('children', []):
            visit(child, world)

    visit(root_index, Matrix.Identity(4))
    if triangles < 1 or len(seen) != len(nodes):
        raise ValueError('Missing geometry or unreachable exported nodes')
    return {'bytes': len(data), 'sha256': sha256(data), 'triangles': triangles,
            'bounds': {'min': low, 'max': high}, 'meshNodes': mesh_nodes,
            'anchors': sorted(anchors, key=lambda anchor: anchor['name']), 'nodeNames': names}


def check_footprint(metrics, spec):
    footprint = spec['footprint_m']
    if footprint.endswith('_max_h'):
        limits = [None, float(footprint.removesuffix('_max_h')), None]
    else:
        limits = [float(value) for value in footprint.split('x')]
    bounds = metrics['bounds']
    for axis, limit in enumerate(limits):
        span = bounds['max'][axis] - bounds['min'][axis]
        if limit is not None and span > limit + 0.015:
            raise ValueError(f'Footprint axis {axis}: {span:.4f} exceeds {limit:.4f} metres')
    if bounds['min'][1] < -0.015:
        raise ValueError('Geometry extends below the declared bottom-centred origin')


def proof_render(glb, output, view, width, samples, threads):
    """Render the actual reimported export; studio helpers are never exported."""
    reset_scene()
    bpy.ops.import_scene.gltf(filepath=str(glb))
    for obj in list(bpy.context.scene.objects):
        if obj.name == 'Colliders_Raycast':
            for child in descendants(obj):
                child.hide_render = True
    graph = bpy.context.evaluated_depsgraph_get()
    points = []
    for obj in bpy.context.scene.objects:
        if obj.type != 'MESH' or obj.hide_render:
            continue
        evaluated = obj.evaluated_get(graph)
        mesh = evaluated.to_mesh()
        points.extend(obj.matrix_world @ vertex.co for vertex in mesh.vertices)
        evaluated.to_mesh_clear()
    if not points:
        raise ValueError('Reimported proof has no visible geometry')
    low = Vector(tuple(min(point[axis] for point in points) for axis in range(3)))
    high = Vector(tuple(max(point[axis] for point in points) for axis in range(3)))
    center = (low + high) * 0.5
    directions = {'hero': (1.15, -1.55, 1.05), 'front': (0, -1, 0.025),
                  'back': (0, 1, 0.025), 'right': (1, 0, 0.025), 'top': (0, -0.001, 1)}
    direction = Vector(directions[view]).normalized()
    camera_data = bpy.data.cameras.new('ProofCamera')
    camera = bpy.data.objects.new('ProofCamera', camera_data)
    bpy.context.collection.objects.link(camera)
    span = max(high - low)
    camera.location = center + direction * max(span * 2.5, 3)
    camera.rotation_euler = (center - camera.location).to_track_quat('-Z', 'Y').to_euler()
    camera_data.type = 'ORTHO'
    right = camera.rotation_euler.to_matrix() @ Vector((1, 0, 0))
    up = camera.rotation_euler.to_matrix() @ Vector((0, 1, 0))
    ext_x = max(abs((point - center).dot(right)) for point in points) * 2
    ext_y = max(abs((point - center).dot(up)) for point in points) * 2
    camera_data.ortho_scale = max(ext_x, ext_y) * 1.18
    camera_data.clip_start = 0.01
    camera_data.clip_end = max(100, span * 10)
    scene = bpy.context.scene
    scene.camera = camera
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 5
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = threads
    scene.render.resolution_x = width
    scene.render.resolution_y = width
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.film_transparent = False
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes.get('Background')
    background.inputs['Color'].default_value = (0.045, 0.055, 0.050, 1)
    background.inputs['Strength'].default_value = 0.7
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0
    for name, offset, energy in [('Key', (-1, -1.5, 2), 1700), ('Fill', (1.5, -0.5, 1), 1100),
                                 ('Rim', (0.5, 1.5, 2), 1800)]:
        light = bpy.data.lights.new('Proof' + name, 'AREA')
        light.energy = energy * (max(span, 1) / 8) ** 2
        light.shape = 'DISK'
        light.size = max(span, 1) * 0.9
        obj = bpy.data.objects.new('Proof' + name, light)
        bpy.context.collection.objects.link(obj)
        obj.location = center + Vector(offset) * max(span, 1)
        obj.rotation_euler = (center - obj.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = str(output)
    bpy.ops.render.render(write_still=True)


def source_pins():
    paths = [CSV_PATH, DERIVATIVES_PATH,
             *(HERE / name for name in ['common.py', 'families.py', 'kits.py', 'build_catalog.py']),
             PACKAGE / 'authoring/asset_work/fonts/DejaVuSansMono.ttf',
             PACKAGE / 'authoring/asset_work/fonts/DejaVu-LICENSE.txt']
    return [{'path': path.relative_to(PACKAGE).as_posix(), 'bytes': path.stat().st_size,
             'sha256': sha256(path.read_bytes())} for path in paths]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--asset', action='append', help='Exact CSV ID; subset runs remain explicitly incomplete')
    parser.add_argument('--render', action='store_true', help='Render each LOD0 after reimport')
    parser.add_argument('--render-views', default='hero', help='Comma-separated hero/front/back/right/top')
    parser.add_argument('--extra-views-assets', default='', help='Comma-separated exact asset IDs also rendered front/right/back')
    parser.add_argument('--width', type=int, default=512)
    parser.add_argument('--samples', type=int, default=16)
    parser.add_argument('--threads', type=int, default=6)
    parser.add_argument('--save-blend', type=Path, help='Optional separate directory for editable LOD0 Blender files')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    if bpy.app.version[:3] != (4, 3, 2):
        raise ValueError('This reviewed builder requires Blender 4.3.2')
    if not 128 <= args.width <= 4096 or not 1 <= args.samples <= 256 or not 1 <= args.threads <= 32:
        raise ValueError('Render settings exceed the bounded build profile')
    views = args.render_views.split(',')
    if not views or len(set(views)) != len(views) or any(view not in {'hero', 'front', 'back', 'right', 'top'} for view in views):
        raise ValueError('Invalid proof-view list')
    output = args.out.resolve()
    immutable = (PACKAGE / 'production-pack/v2.0/source').resolve()
    if output == immutable or immutable in output.parents:
        raise ValueError('The immutable source pack cannot be used as build output')
    output.mkdir(parents=True, exist_ok=True)
    source_specs = list(csv.DictReader(CSV_PATH.open(newline='')))
    if len(source_specs) != 37 or len({spec['asset_id'] for spec in source_specs}) != 37:
        raise ValueError('Expected the exact 37-entry source cohort')
    derivative_document = json.loads(DERIVATIVES_PATH.read_text())
    if derivative_document.get('format') != 'spawn-catalog-derivatives/v1':
        raise ValueError('Unrecognized derivative source format')
    derivatives = derivative_document.get('derivatives', [])
    expected_derived = {'derived_GRAIN_02_restoration', 'derived_INT_StageTrack_3Step', 'derived_INT_StageTrack_5Step'}
    if len(derivatives) != 3 or {item['asset_id'] for item in derivatives} != expected_derived:
        raise ValueError('Expected the three explicit reviewed derivative proposals')
    by_id = {spec['asset_id']: spec for spec in source_specs}
    specs = list(source_specs)
    for derivative in derivatives:
        if derivative['derivedFrom'] not in by_id or not derivative.get('designReason'):
            raise ValueError('Derivative must name its exact source parent and design reason')
        specs.append({**by_id[derivative['derivedFrom']], **derivative})
    if args.asset:
        missing = set(args.asset) - {spec['asset_id'] for spec in specs}
        if missing:
            raise ValueError('Unknown source asset IDs: ' + ', '.join(sorted(missing)))
        specs = [spec for spec in specs if spec['asset_id'] in args.asset]
    extra_view_assets = set(filter(None, args.extra_views_assets.split(',')))
    if extra_view_assets - {spec['asset_id'] for spec in specs}:
        raise ValueError('Extra-view assets must be present in this exact build cohort')
    from common import AssetBuilder
    from families import build_family
    from kits import build_kit
    initial_pins = source_pins()
    catalog = {'format': 'spawn-production-catalog/v1', 'revision': 'catalog-v1',
               'status': 'authored-candidate', 'completeSourceCohort': len(specs) == 40,
               'sourceCount': 37, 'derivativeCount': 3,
               'units': 'metres', 'coordinates': {'authoring': 'Blender Z-up; front -Y',
                                                'delivery': 'glTF Y-up; front +Z', 'origin': 'bottom-centre'},
               'sourcePins': initial_pins,
               'toolchain': {'blender': bpy.app.version_string, 'python': platform.python_version(),
                             'exporter': 'Bundled Blender glTF 2.0 exporter', 'compression': 'none'},
               'materialPolicy': {'canonicalGreen': '#4CFFA9', 'copperEmissive': False,
                                  'textureDelivery': 'material-factors-only', 'ktx2Qualified': False},
               'acceptance': {'productionApproved': False, 'installed': False,
                              'scope': 'Measured static geometry candidates; independent visual and production acceptance remain separate'},
               'assets': []}
    failures = []
    for spec in specs:
        asset_id = spec['asset_id']
        print('CATALOG_BUILD_BEGIN', asset_id, flush=True)
        directory = output / asset_id
        directory.mkdir(exist_ok=True)
        entry = {'assetId': 'catalog-v1/' + asset_id, 'sourceAssetId': asset_id,
                 'category': spec['category'], 'tier': spec['tier'], 'district': spec['district'],
                 'sourceReference': spec['turnaround_status'], 'sourceFootprint': spec['footprint_m'],
                 'rootNode': 'Root_' + asset_id,
                 'requiredStructures': REQUIRED_ROOM_GROUPS if spec['category'] in ROOM_CATEGORIES else [],
                 'anchors': [], 'lods': [],
                 'acceptance': {'status': 'pending-independent-visual-review', 'productionApproved': False, 'installed': False}}
        if 'derivedFrom' in spec:
            entry['derivedFrom'] = spec['derivedFrom']
            entry['designReason'] = spec['designReason']
        try:
            for lod in range(3):
                reset_scene()
                builder = AssetBuilder(spec, lod)
                if spec['category'] in ROOM_CATEGORIES:
                    build_family(builder, spec)
                else:
                    build_kit(builder, spec)
                builder.root.name = entry['rootNode']
                builder.root['source_asset_id'] = asset_id
                builder.root['candidate_asset_id'] = entry['assetId']
                builder.root['candidate_revision'] = 'catalog-v1'
                builder.root['lod'] = lod
                builder.root['installed'] = False
                builder.root['production_approved'] = False
                bpy.context.view_layer.update()
                if args.save_blend and lod == 0:
                    args.save_blend.mkdir(parents=True, exist_ok=True)
                    bpy.ops.file.pack_all()
                    bpy.ops.wm.save_as_mainfile(filepath=str((args.save_blend / (asset_id + '.blend')).resolve()))
                destination = directory / f'lod{lod}.glb'
                cleanup = export_glb(builder.root, destination)
                metrics = glb_metrics(destination, entry['rootNode'])
                budget = int(spec[f'lod{lod}_tris_max'])
                if metrics['triangles'] > budget:
                    raise ValueError(f'LOD{lod} measured {metrics["triangles"]} triangles, budget {budget}')
                check_footprint(metrics, spec)
                if any(name not in metrics['nodeNames'] for name in entry['requiredStructures']):
                    raise ValueError('Required room groups are missing')
                anchors = metrics.pop('anchors')
                if spec['category'] in ROOM_CATEGORIES and {a['name'] for a in anchors} != set(ROOM_ANCHORS):
                    raise ValueError('The room requires four exact named attachment anchors')
                if lod == 0:
                    entry['anchors'] = anchors
                elif anchors != entry['anchors']:
                    raise ValueError('Attachment coordinates changed across LODs')
                metrics.pop('nodeNames')
                entry['lods'].append({'level': lod, 'path': f'{asset_id}/lod{lod}.glb',
                                      'triangleBudget': budget, 'meshCleanup': cleanup, **metrics})
                print('CATALOG_LOD_COMPLETE', asset_id, lod, metrics['triangles'], metrics['bytes'], flush=True)
            if args.render:
                entry['proofs'] = []
                asset_views = list(dict.fromkeys(views + (['front', 'right', 'back'] if asset_id in extra_view_assets else [])))
                for view in asset_views:
                    image = directory / f'proof-{view}.png'
                    proof_render(directory / 'lod0.glb', image, view, args.width, args.samples, args.threads)
                    entry['proofs'].append({'view': view, 'path': f'{asset_id}/{image.name}',
                                            'bytes': image.stat().st_size, 'sha256': sha256(image.read_bytes()),
                                            'method': 'CPU Cycles orthographic render after reimporting exported LOD0 GLB',
                                            'width': args.width, 'height': args.width, 'samples': args.samples})
            catalog['assets'].append(entry)
        except Exception as error:
            failures.append({'assetId': asset_id, 'error': str(error)})
            print('CATALOG_BUILD_FAILED', asset_id, str(error), flush=True)
    if source_pins() != initial_pins:
        failures.append({'assetId': None, 'error': 'Authoring source changed during the build; rebuild from a stable source set'})
    if failures:
        catalog['completeSourceCohort'] = False
        catalog['status'] = 'build-failed'
        catalog['failures'] = failures
    name = 'catalog.json' if catalog['completeSourceCohort'] and not failures else 'catalog.partial.json'
    (output / name).write_text(json.dumps(catalog, indent=2) + '\n')
    if name == 'catalog.json' and (output / 'catalog.partial.json').exists():
        (output / 'catalog.partial.json').unlink()
    print('CATALOG_BUILD_RESULT', json.dumps({'assets': len(catalog['assets']), 'lods': sum(len(a['lods']) for a in catalog['assets']),
                                            'failures': failures, 'manifest': str(output / name)}), flush=True)
    if failures:
        raise RuntimeError(f'{len(failures)} catalog build failures; no complete catalog was published')


if __name__ == '__main__':
    main()

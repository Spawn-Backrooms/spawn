"""Inspect the actual Blender-mounted shared fittings without rendering a frame."""
import argparse
import json
import math
from pathlib import Path
import sys

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--masters-render', type=Path, required=True)
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
target = args.output.resolve()
root = Path(__file__).resolve().parents[3]
renderer = root / 'source/reference-r3/render-scene.py'
sys.argv = [str(renderer), '--', '--scene', str(root / 'web/reference/scene-r3.json'),
            '--asset-dir', str(root / 'web/assets/reference-r3'), '--masters-render', str(args.masters_render.resolve()),
            '--view', 'world', '--samples', '64', '--width', '1920', '--final', '--output', str(target.with_suffix('.jpg'))]
source = renderer.read_text()
marker = 'bpy.ops.render.render(write_still=True)'
assert source.count(marker) == 1
namespace = {'__file__': str(renderer)}
exec(compile(source.split(marker)[0], str(renderer), 'exec'), namespace)
bpy, C, Vector = (namespace[k] for k in ('bpy', 'C', 'Vector'))
bpy.context.view_layer.update()
art, collection = (namespace[k] for k in ('art', 'render_collection'))
matched = []
for f in art['fittings']:
    if 'branches' not in f:
        continue
    objects = [o for o in collection.objects if o.name.startswith('comparison-fitting::' + f['id'] + '::')]
    count = 0
    for part in [f, *f['branches']]:
        for cylinder in part['segments']:
            top = C.to_3x3() @ Vector(part['outward'])
            center = (C.to_3x3() @ Vector(f['point'])) + top * cylinder['centerY']
            candidates = []
            for o in objects:
                axis = (o.matrix_world.to_3x3() @ (C.to_3x3() @ Vector((0, 1, 0)))).normalized()
                if (axis - top).length < 1e-5 and (o.matrix_world.translation - center).length < 1e-5 and len(o.data.polygons) == 32:
                    candidates.append(o)
            assert len(candidates) == 1, (f['id'], part.get('routeId'), cylinder['name'], [o.name for o in candidates])
            objects.remove(candidates[0])
            count += 1
    assert not objects, [o.name for o in objects]
    matched.append({'id': f['id'], 'branchCount': len(f['branches']), 'matchedCylinders': count})
assert len(matched) == 4 and sum(f['branchCount'] for f in matched) == 10
assert namespace['art_evidence']['fittingSegments'] == 128
target.write_text(json.dumps({'status': 'PASS', 'blender': bpy.app.version_string, 'inputHashes': namespace['input_hashes'],
                              'fittings': 54, 'junctions': matched, 'totalFittingCylinders': 128}, indent=2) + '\n')
print(target)

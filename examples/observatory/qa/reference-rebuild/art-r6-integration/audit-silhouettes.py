"""Read-only additive silhouette support and preserved-master bounds audit."""
import argparse, hashlib, itertools, json, math, pathlib, struct
import numpy as np
parser = argparse.ArgumentParser()
parser.add_argument('root', type=pathlib.Path)
parser.add_argument('output', type=pathlib.Path)
a = parser.parse_args()
root = a.root
scene_path = root / 'web/reference/scene-r3.json'
scene = json.loads(scene_path.read_text())
recipe_path = root / 'source/reference-r3/art-silhouettes-r6.json'
recipe = json.loads(recipe_path.read_text())
raw = b''.join((root / f'web/assets/cluster-02-web.part0{i}.bin').read_bytes() for i in (1, 2, 3))
length = struct.unpack_from('<I', raw, 12)[0]
gltf = json.loads(raw[20:20+length])
def node_matrix(node):
    if 'matrix' in node:
        return np.array(node['matrix']).reshape((4, 4), order='F')
    x, y, z, w = node.get('rotation', [0, 0, 0, 1])
    rotation = np.array([[1-2*y*y-2*z*z, 2*x*y-2*z*w, 2*x*z+2*y*w],
                         [2*x*y+2*z*w, 1-2*x*x-2*z*z, 2*y*z-2*x*w],
                         [2*x*z-2*y*w, 2*y*z+2*x*w, 1-2*x*x-2*y*y]])
    result = np.eye(4)
    result[:3, :3] = rotation @ np.diag(node.get('scale', [1, 1, 1]))
    result[:3, 3] = node.get('translation', [0, 0, 0])
    return result

def node_bound_points(index, parent=np.eye(4)):
    node = gltf['nodes'][index]
    matrix = parent @ node_matrix(node)
    points = []
    if 'mesh' in node:
        for primitive in gltf['meshes'][node['mesh']]['primitives']:
            accessor = gltf['accessors'][primitive['attributes']['POSITION']]
            divisor = ({5120: 127, 5121: 255, 5122: 32767, 5123: 65535}.get(accessor['componentType'], 1)
                       if accessor.get('normalized') else 1)
            for corner in itertools.product(*zip(accessor['min'], accessor['max'])):
                normalized = np.array(corner)/divisor
                if accessor.get('normalized') and accessor['componentType'] in (5120,5122):
                    normalized = np.maximum(normalized, -1)
                points.append((matrix @ np.array([*normalized, 1]))[:3])
    for child in node.get('children', []):
        points += node_bound_points(child, matrix)
    return points

def placed_points(instance, points):
    theta = instance['rotation'][1]
    assert instance['rotation'][0] == instance['rotation'][2] == 0
    rotation = np.array([[math.cos(theta), 0, math.sin(theta)], [0, 1, 0],
                         [-math.sin(theta), 0, math.cos(theta)]])
    return np.array(instance['position']) + (np.array(points)*np.array(instance['scale'])) @ rotation.T

masters = []
for instance in scene['instances']:
    if instance['assetId'] != 'masters':
        continue
    index = next(i for i, node in enumerate(gltf['nodes']) if node.get('name') == instance['node'])
    points = placed_points(instance, node_bound_points(index))
    masters.append({'id': instance['id'], 'min': points.min(axis=0), 'max': points.max(axis=0)})

records, overlaps, contacts, connectivity = [], [], [], []
for roof in recipe['roofs']:
    instance = next(row for row in scene['instances'] if row['id'] == roof['instanceId'])
    assert instance['assetId'] == roof['assetId'] and instance['node'] == roof['node']
    all_points, local = [], []
    for box in roof['boxes']:
        center, half = np.array(box['position']), np.array(box['size'])/2
        assert np.all(half > 0)
        points = placed_points(instance, list(itertools.product(*zip(center-half, center+half))))
        all_points.extend(points)
        lo, hi = points.min(axis=0), points.max(axis=0)
        for master in masters:
            extent = np.minimum(hi, master['max']) - np.maximum(lo, master['min'])
            if np.all(extent > 1e-6):
                overlaps.append({'roof': roof['id'], 'box': box['name'], 'master': master['id'],
                                 'AABBOverlap': extent.tolist()})
        local.append({'name': box['name'], 'min': center-half, 'max': center+half})
    all_points = np.array(all_points)
    records.append({'id': roof['id'], 'instanceId': roof['instanceId'], 'boxes': len(roof['boxes']),
                    'worldBounds': {'min': all_points.min(axis=0).tolist(), 'max': all_points.max(axis=0).tolist()}})
    support = roof['support']
    source_min, source_max = np.array(support['sourceBounds']['min']), np.array(support['sourceBounds']['max'])
    contact_names = support.get('contactBoxes', [support.get('contactBox')])
    reached = set(contact_names)
    edges = []
    for box in local:
        if box['name'] in contact_names:
            extent = np.minimum(box['max'], source_max) - np.maximum(box['min'], source_min)
            contacts.append({'roof': roof['id'], 'box': box['name'], 'sourcePart': support['sourcePart'],
                             'overlapMeters': extent.tolist(), 'touches': bool(np.all(extent >= -1e-6))})
    for left, right in itertools.combinations(local, 2):
        extent = np.minimum(left['max'], right['max']) - np.maximum(left['min'], right['min'])
        if np.all(extent >= -1e-6):
            edges.append((left['name'], right['name']))
    while True:
        expanded = reached | {v for u, v in edges if u in reached} | {u for u, v in edges if v in reached}
        if expanded == reached:
            break
        reached = expanded
    connectivity.append({'roof': roof['id'], 'anchoredPrimitives': len(reached), 'totalPrimitives': len(local),
                         'unconnected': [box['name'] for box in local if box['name'] not in reached]})
count = sum(len(roof['boxes']) for roof in recipe['roofs'])
report = {
    'format': 'spawn-reference-silhouette-layout-audit/v1',
    'recipeSHA256': hashlib.sha256(recipe_path.read_bytes()).hexdigest(),
    'sceneSHA256': hashlib.sha256(scene_path.read_bytes()).hexdigest(),
    'mastersSHA256': hashlib.sha256(raw).hexdigest(),
    'methodSHA256': hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest(),
    'scope': 'Conservative world-space AABB disjointness from all preserved master placements, plus authored support-plane contact and connected-box support graph. Bounds use normalized glTF POSITION min/max and complete source ancestor transforms. Source support bounds are explicit authoring values, not independently recovered triangles. This is not full scene collision, triangle-level clearance, or structural load qualification.',
    'masterPlacements': len(masters), 'newPrimitives': count, 'masterPairChecks': len(masters)*count,
    'masterAABBOverlaps': overlaps, 'supportContacts': contacts, 'supportConnectivity': connectivity, 'roofs': records,
    'status': 'PASS' if not overlaps and all(c['touches'] for c in contacts) and all(not c['unconnected'] for c in connectivity) else 'FAIL'
}
a.output.write_text(json.dumps(report, indent=2)+'\n')
print(json.dumps({'output': str(a.output), 'status': report['status'], 'recipeSHA256': report['recipeSHA256'],
                  'masterPairChecks': report['masterPairChecks'], 'overlaps': len(overlaps),
                  'supportContacts': len(contacts), 'supportConnected': connectivity, 'bounds': records}, indent=2))
raise SystemExit(0 if report['status'] == 'PASS' else 1)

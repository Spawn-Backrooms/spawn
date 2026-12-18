"""Independent source/primitive checks for the additive comparison composition."""
from collections import Counter
from copy import deepcopy
import importlib.util
import json
import math
from pathlib import Path
import struct
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'source/reference-r3'
spec = importlib.util.spec_from_file_location('art_composition', SOURCE / 'art_composition.py')
art = importlib.util.module_from_spec(spec)
spec.loader.exec_module(art)


def triangles(vertices, faces):
    # The engines store geometry in Float32; quantize below one hundredth of
    # a millimetre to compare the oriented triangle multiset independently.
    result = []
    for face in faces:
        points = tuple(tuple(round(v, 5) for v in vertices[index]) for index in face)
        result.append(min(points, points[1:] + points[:1], points[2:] + points[:2]))
    return Counter(result)


class ArtSourceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.scene = json.loads((ROOT / 'web/reference/scene-r3.json').read_text())
        cls.composition = art.build_art_composition(cls.scene['instances'], cls.scene['routes'])

    def test_composition_preserves_source_inputs_and_unique_sockets(self):
        instances, routes = deepcopy(self.scene['instances']), deepcopy(self.scene['routes'])
        result = art.build_art_composition(instances, routes)
        self.assertEqual(instances, self.scene['instances'])
        self.assertEqual(routes, self.scene['routes'])
        self.assertEqual(len(result['roofs']), 4)
        self.assertEqual(len(result['fittings']), 54)
        expected = {(a['instanceId'], a['socket']) for r in routes if r['kind'] == 'work' for a in r['attachments']}
        actual = {(f['attachment']['instanceId'], f['attachment']['socket']) for f in result['fittings']}
        self.assertEqual(actual, expected)
        self.assertEqual(len(actual), len(result['fittings']))

    def test_shared_junctions_are_route_order_independent_and_cover_every_branch(self):
        import random
        routes = self.scene['routes']
        shuffled = list(routes)
        random.Random(19).shuffle(shuffled)
        compare = lambda rows: {r['id']: r for r in rows['fittings']}
        actual = compare(self.composition)
        for order in (list(reversed(routes)), shuffled):
            self.assertEqual(actual, compare(art.build_art_composition(self.scene['instances'], order)))
        counts = Counter((a['instanceId'], a['socket']) for r in routes if r['kind'] == 'work' for a in r['attachments'])
        shared = [r for r in actual.values() if counts[r['attachment']['instanceId'], r['attachment']['socket']] > 1]
        self.assertEqual(len(shared), 4)
        for fitting in shared:
            attach = fitting['attachment']
            expected = sorted(r['id'] for r in routes if r['kind'] == 'work' and attach in r['attachments'])
            self.assertEqual([b['routeId'] for b in fitting['branches']], expected)
            inst = next(i for i in self.scene['instances'] if i['id'] == attach['instanceId'])
            yaw = inst['rotation'][1]
            sign = -1 if attach['socket'] == 'in' else 1
            self.assertEqual(fitting['outward'], [sign*math.cos(yaw), 0, -sign*math.sin(yaw)])
            for branch in fitting['branches']:
                route = next(r for r in routes if r['id'] == branch['routeId'])
                i = route['attachments'].index(attach)
                point, adjacent = (route['points'][-1], route['points'][-2]) if i else (route['points'][0], route['points'][1])
                self.assertEqual(fitting['point'], point)
                for component, a, b in zip(branch['outward'], point, adjacent):
                    self.assertAlmostEqual(component, (b-a)/math.dist(point, adjacent), places=14)

    def test_shared_mount_frame_is_grounded_in_untouched_exported_socket_nodes(self):
        assets = {}
        for name, filename in [('grain', 'grain-room-r3.glb'), ('kit', 'cluster-kit-r3.glb')]:
            data = (ROOT / 'web/assets/reference-r3' / filename).read_bytes()
            assets[name] = json.loads(data[20:20 + struct.unpack_from('<I', data, 12)[0]])['nodes']
        instances = {i['id']: i for i in self.scene['instances']}
        for f in self.composition['fittings']:
            if 'branches' not in f:
                continue
            a = f['attachment']
            inst = instances[a['instanceId']]
            nodes = assets[inst['assetId']]
            parents = {c: n for n in nodes for c in n.get('children', [])}
            prefix = 'GRAIN_R3' if inst['assetId'] == 'grain' else inst['node']
            i, socket = next((i,n) for i,n in enumerate(nodes) if n['name'] == prefix+'_'+a['socket'].upper())
            parent = parents[i]
            self.assertEqual(parent['name'], inst['node'])
            for n in [socket, parent]:
                self.assertNotIn('matrix', n)
                self.assertEqual(n.get('rotation', [0,0,0,1]), [0,0,0,1])
                self.assertEqual(n.get('scale', [1,1,1]), [1,1,1])
            side = -1 if a['socket'] == 'in' else 1
            self.assertGreater(socket['translation'][0] * side, 0)
            yaw = inst['rotation'][1]
            expect = [side*math.cos(yaw), 0, -side*math.sin(yaw)]
            for actual, component in zip(f['outward'], expect):
                self.assertAlmostEqual(actual, component, places=14)

    def test_invalid_or_unbound_work_geometry_is_rejected(self):
        route = deepcopy(next(r for r in self.scene['routes'] if r['kind'] == 'work'))
        mutations = [lambda r: r.update(points=[[0, 0, 0], [0, 0, 0]]),
                     lambda r: r.update(radius=float('nan')),
                     lambda r: r.update(attachments=[]),
                     lambda r: r['points'][0].__setitem__(0, float('inf')),
                     lambda r: r['attachments'][0].update(socket='economy')]
        for change in mutations:
            candidate = deepcopy(route)
            change(candidate)
            with self.assertRaises(ValueError):
                art.endpoint_plan(candidate)
        self.assertEqual(art.endpoint_plan({'kind': 'economy'}), [])
        candidate = deepcopy(route)
        candidate['attachments'][0]['instanceId'] = 'missing-instance'
        with self.assertRaises(ValueError):
            art.build_art_composition(self.scene['instances'], [candidate])

    def test_recipe_rejects_source_root_replacement_and_emissive_roofs(self):
        recipe = json.loads((SOURCE / 'art-silhouettes-r6.json').read_text())
        with tempfile.TemporaryDirectory() as temporary:
            file = Path(temporary) / 'recipe.json'
            for mutate in [lambda r: r['roofs'][0].update(assetId='masters'),
                           lambda r: r['roofs'][0].update(node='another-root'),
                           lambda r: r['roofs'][0]['boxes'][0].update(material='mint'),
                           lambda r: r['roofs'][0]['boxes'][0].update(size=[-1, 2, 3])]:
                value = deepcopy(recipe)
                mutate(value)
                file.write_text(json.dumps(value))
                with self.assertRaises(ValueError):
                    art.build_art_composition(self.scene['instances'], self.scene['routes'], file)

    def test_cpu_mesh_triangle_positions_match_pinned_three_primitives(self):
        box_sizes = [box['size'] for roof in self.composition['roofs'] for box in roof['boxes']]
        segments = [segment for fitting in self.composition['fittings']
                    for part in [fitting, *fitting.get('branches', [])] for segment in part['segments']]
        data = {'boxes': box_sizes, 'segments': segments, 'geometry': self.composition['fittingGeometry']}
        source = """
import fs from 'node:fs';
const THREE=await import(process.argv[1]);
const input=JSON.parse(fs.readFileSync(0,'utf8'));
const exportGeometry=g=>({vertices:Array.from({length:g.attributes.position.count},(_,i)=>[g.attributes.position.getX(i),g.attributes.position.getY(i),g.attributes.position.getZ(i)]),faces:Array.from({length:g.index.count/3},(_,i)=>[g.index.getX(i*3),g.index.getX(i*3+1),g.index.getX(i*3+2)])});
process.stdout.write(JSON.stringify({boxes:input.boxes.map(size=>exportGeometry(new THREE.BoxGeometry(...size))),cylinders:input.segments.map(s=>exportGeometry(new THREE.CylinderGeometry(s.radiusTop,s.radiusBottom,s.height,input.geometry.radialSegments,1,!input.geometry.capEnds,input.geometry.thetaStart,input.geometry.thetaLength)))}));
"""
        completed = subprocess.run(['node', '--input-type=module', '-e', source,
                                    (ROOT / 'web/vendor/three.module.js').as_uri()],
                                   input=json.dumps(data), text=True, capture_output=True, check=True, timeout=30)
        actual = json.loads(completed.stdout)
        for size, browser in zip(box_sizes, actual['boxes']):
            vertices, faces = art.box_mesh(size)
            self.assertEqual(triangles(vertices, faces), triangles(browser['vertices'], browser['faces']))
        for segment, browser in zip(segments, actual['cylinders']):
            vertices, faces, normals = art.cylinder_mesh(segment, self.composition['fittingGeometry'])
            self.assertEqual(triangles(vertices, faces), triangles(browser['vertices'], browser['faces']))
            self.assertEqual(len(faces), 32)
            for normal in normals:
                self.assertAlmostEqual(math.hypot(*normal), 1, places=14)

    def test_composer_keeps_existing_cameras_routes_assets_and_lighting(self):
        with tempfile.TemporaryDirectory() as temporary:
            output = Path(temporary) / 'scene.json'
            subprocess.run(['python3', str(SOURCE / 'compose-scene.py'), '--output', str(output)],
                           check=True, capture_output=True, text=True, timeout=30)
            composed = json.loads(output.read_text())
        for key in ['cameras', 'instances', 'routes', 'lights', 'lighting', 'assets', 'eventPlanes', 'dependencies']:
            self.assertEqual(composed[key], self.scene[key], key)
        self.assertEqual(composed['artComposition'], self.composition)
        self.assertEqual(composed['artComposition']['fixturePolicy']['assetIds'], ['grain', 'kit'])
        self.assertEqual(composed['artComposition']['fixturePolicy']['color'], '#4CFFA9')
        self.assertEqual(composed['artComposition']['fixturePolicy']['pointIntensityScale'], .58)


if __name__ == '__main__':
    unittest.main()

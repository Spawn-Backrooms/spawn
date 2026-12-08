"""Independent source/primitive checks for the additive comparison composition."""
from collections import Counter
from copy import deepcopy
import importlib.util
import json
import math
from pathlib import Path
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

    def test_fittings_keep_exact_route_endpoints_and_first_incident_direction(self):
        observed = {}
        for route in self.scene['routes']:
            if route['kind'] != 'work':
                continue
            for index in (0, 1):
                binding = route['attachments'][index]
                key = (binding['instanceId'], binding['socket'])
                point, adjacent = (route['points'][-1], route['points'][-2]) if index else (route['points'][0], route['points'][1])
                observed.setdefault(key, (point, adjacent))
        for fitting in self.composition['fittings']:
            key = (fitting['attachment']['instanceId'], fitting['attachment']['socket'])
            point, adjacent = observed[key]
            self.assertEqual(fitting['point'], point)
            self.assertAlmostEqual(math.hypot(*fitting['outward']), 1, places=14)
            for component, a, b in zip(fitting['outward'], point, adjacent):
                self.assertAlmostEqual(component, (b-a)/math.dist(point, adjacent), places=14)
            self.assertEqual(len(fitting['segments']), 2)
            self.assertEqual([s['material'] for s in fitting['segments']], ['graphite', 'mint'])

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
        segments = [segment for fitting in self.composition['fittings'] for segment in fitting['segments']]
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

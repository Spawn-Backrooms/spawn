"""Locate source-supported preview conduit seats, without changing the source meshes.

blender --offline-mode -b --factory-startup --disable-autoexec -t 1 -P scripts/constellation-sockets.py -- --assets /path/to/F01-World/assets
Pass --check to reconstruct and compare the published register. Blender provides
mathutils' BVH, NumPy and Pillow. Coordinates are placed right-handed glTF metres.
"""
import argparse
import hashlib
import io
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
from mathutils.bvhtree import BVHTree
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PLACEMENTS = ROOT / 'web/constellation/placements.json'
DEST = ROOT / 'web/constellation/sockets.json'
DOWN = (0, -1, 0)
WORLD_UP = np.array((0., 1., 0.))
RING = [(math.cos(i * math.tau / 12), math.sin(i * math.tau / 12)) for i in range(12)]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read_json(path):
    return json.loads(path.read_bytes())


def rounded(array):
    return [round(float(x), 7) or 0.0 for x in array]


class Model:
    def __init__(self, path, expected):
        data = path.read_bytes()
        assert sha(data) == expected
        magic, version, length, text_len, kind = struct.unpack_from('<4sIII4s', data)
        assert magic == b'glTF' and version == 2 and length == len(data) and kind == b'JSON'
        self.doc = json.loads(data[20:20 + text_len])
        self.bin = memoryview(data)[28 + text_len:]
        assert len(self.bin) >= self.doc['buffers'][0]['byteLength']

    def array(self, index):
        a = self.doc['accessors'][index]
        v = self.doc['bufferViews'][a['bufferView']]
        dtype = np.dtype({5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']])
        count = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
        arr = np.ndarray((a['count'], count), dtype, buffer=self.bin,
                         offset=v.get('byteOffset', 0) + a.get('byteOffset', 0),
                         strides=(v.get('byteStride', dtype.itemsize * count), dtype.itemsize))
        if a.get('normalized'):
            return arr.astype('f4') / np.iinfo(dtype).max
        return arr

    def image(self, reference):
        texture = self.doc['textures'][reference['index']]
        view = self.doc['bufferViews'][self.doc['images'][texture['source']]['bufferView']]
        start = view.get('byteOffset', 0)
        return np.asarray(Image.open(io.BytesIO(self.bin[start:start + view['byteLength']])).convert('RGB'))


class Surface:
    def __init__(self, model, node, matrix, textured=False):
        assert set(node).issubset({'mesh', 'name', 'extras', 'translation'})
        p = model.doc['meshes'][node['mesh']]['primitives'][0]
        local = model.array(p['attributes']['POSITION']).astype('f8') + node.get('translation', [0, 0, 0])
        self.xyz = local @ matrix[:3, :3].T + matrix[:3, 3]
        self.faces = model.array(p['indices']).reshape(-1, 3).astype('i4')
        self.tree = BVHTree.FromPolygons(self.xyz.tolist(), self.faces.tolist(), all_triangles=True)
        self.top = self.xyz[:, 1].max() + 1.
        self.bottom = self.xyz[:, 1].min()
        self.height = self.top - 1. - self.bottom
        if textured:
            mat = model.doc['materials'][p['material']]['pbrMetallicRoughness']
            self.color = model.image(mat['baseColorTexture'])
            self.rm = model.image(mat['metallicRoughnessTexture'])
            self.uv = model.array(p['attributes']['TEXCOORD_0'])

    def down(self, x, z):
        point, normal, face, _ = self.tree.ray_cast((float(x), self.top, float(z)), DOWN)
        if point is None:
            return None
        return (np.asarray(point, dtype=float), np.asarray(normal, dtype=float), face)

    def material(self, hit):
        point, _, face = hit
        ids = self.faces[face]
        triangle = self.xyz[ids][:, [0, 2]]
        a, b, c = triangle
        weights = np.linalg.solve(np.column_stack((b-a, c-a)), point[[0, 2]] - a)
        uv = self.uv[ids].T @ [1. - weights.sum(), *weights]
        def sample(image):
            x, y = (uv % 1.0) * np.array([image.shape[1], image.shape[0]])
            return image[int(y) % image.shape[0], int(x) % image.shape[1]].astype(float) / 255.
        rgb = sample(self.color)
        orm = sample(self.rm)
        return rgb, orm[1], orm[2]


def coverage(surface, center, radius, ring=RING):
    point, normal, _ = center
    residuals, verticals = [], []
    for dx, dz in ring:
        h = surface.down(point[0] + dx * radius, point[2] + dz * radius)
        if h is None:
            return 9., -1.
        residuals.append(abs(np.dot(h[0] - point, normal)))
        verticals.append(h[1][1])
    return float(max(residuals)), float(np.percentile(verticals, 20))


def candidate(close, other, x, z, u, back, seat, patch):
    a, b = close.down(x, z), other.down(x, z)
    if not a or not b:
        return None
    high = (a[0][1] - close.bottom) / close.height
    if high < .53 or a[1][1] < .72 or b[1][1] < .65:
        return None
    gap = abs(a[0][1] - b[0][1])
    if gap > .06:
        return None
    # The near ring spans the fitting footprint. A second, wider ring rejects
    # thin freestanding strips, antenna tops, and narrow parapets.
    pad_a, up_a = coverage(close, a, seat, RING[::2])
    pad_b, up_b = coverage(other, b, seat, RING[::2])
    if max(pad_a, pad_b) > .055 or min(up_a, up_b) < .68:
        return None
    wide_a, _ = coverage(close, a, patch, RING[::2])
    wide_b, _ = coverage(other, b, patch, RING[::2])
    if max(wide_a, wide_b) > .14:
        return None
    color, roughness, metallic = close.material(a)
    # Texture atlases contain no semantic glass ID. Low roughness, saturated
    # emissive-looking pixels and dark smooth pixels are soft optical exclusions.
    edge = min(u, 1.-u, 1.-back)
    sat = color.max() - color.min()
    gloss_risk = max(0., .52-roughness) * 6. + max(0., metallic-.60) * 1.8
    gloss_risk += max(0., .21-color.mean()) * max(0., .66-roughness) * 12. + max(0., sat-.18) * 4.
    score = (gap*450. + max(pad_a, pad_b)*22. + max(wide_a, wide_b)*11.
             + (1. - min(a[1][1], b[1][1]))*4. + max(0., .85-min(up_a,up_b))*3.
             + gloss_risk + abs(edge-.18)*4.4 + max(0.,.75-back)*1.5 + max(0., .56-back)*2.8 + max(0., .68-high)*1.1)
    return score, (a, b, u, back, seat, patch, color, roughness, metallic)


def locate(close, other, front, room):
    front = np.asarray(front, dtype=float)
    front /= np.linalg.norm(front)
    assert abs(front[1]) < 1e-5
    right = np.cross(front, WORLD_UP)
    rear = -front
    across_coordinate = close.xyz @ right
    depth_coordinate = close.xyz @ rear
    amin, amax = across_coordinate.min(), across_coordinate.max()
    dmin, dmax = depth_coordinate.min(), depth_coordinate.max()
    w, d = amax - amin, dmax - dmin
    seat = float(np.clip(min(w, d) * .021, .070, .140))
    patch = float(np.clip(min(w, d) * .066, .235, .390))

    cupola = room == 'CATGPT-00'
    rib_platform = room in ('AL1C3-00', 'CASTING-80')
    if cupola:
        # Its opaque outer casting surrounds the green glazed cupola.
        # The verified fixture is seated on the annular casting, never on a panel.
        seat, patch = .060, .110
    elif rib_platform:
        # The two cross-braced roofs have narrow but continuous cast pad faces.
        seat, patch = .075, .155

    def query(u, back):
        pos = (amin + w*u)*right + (dmin + d*back)*rear
        item = candidate(close, other, pos[0], pos[2], float(u), float(back), seat, patch)
        if room == 'NIGHTJAR-48' and item:
            # This shell has a continuous rounded concrete roof. Prefer an
            # upper shoulder whose local tangent supports a near-upright jack.
            near_hit, far_hit = item[1][:2]
            if near_hit[1][1] < .983 or far_hit[1][1] < .96:
                return None
        if cupola and item:
            radius = math.hypot(u-.5, back-.5)
            if not .454 < radius < .489 or item[1][7] < .64:
                return None
        return item

    scores = []
    for back in np.linspace(.35, .92, 10):
        for u in np.linspace(.08, .92, 15):
            if .31 < u < .69 and back < .64:
                continue
            item = query(u, back)
            if item:
                scores.append(item)
    if cupola:
        for theta in np.linspace(.04, math.pi-.04, 41):
            for radius in np.linspace(.455, .487, 14):
                item = query(.5 + radius*math.cos(theta), .5 + radius*math.sin(theta))
                if item:
                    scores.append(item)
    best = min(scores, key=lambda item:item[0])[1] if scores else None
    if best is None or abs(best[0][0][1] - best[1][0][1]) > .0018:
        for back in np.linspace(.22,.94,25):
            for u in np.linspace(.055,.945,30):
                item = query(u, back)
                if item:
                    scores.append(item)
    if not scores:
        raise ValueError('No continuous roof patch supported by both LODs')
    ranked = sorted(scores, key=lambda x: x[0])
    # Search a small neighborhood of the leading patches for better coincidence
    # without moving off the independently tested mounting surface.
    for _, value in ranked[:4]:
        _, _, u, back, *_ = value
        for dx, dz in ((-.017,0),(.017,0),(0,-.017),(0,.017),(-.011,-.011),(.011,.011)):
            alt = query(u + dx, back + dz)
            if alt:
                scores.append(alt)
    # On two nonparallel local triangles, their height difference has a
    # known gradient. Follow it toward their actual plane intersection, then
    # raycast and recheck the footprint in case the candidate crossed a facet.
    for _, start in sorted(scores,key=lambda x:x[0])[:10]:
        current = start
        for _ in range(4):
            a,b,u,back,*_ = current
            gap = a[0][1]-b[0][1]
            if abs(gap) < .00004:
                break
            grad = -a[1][[0,2]]/a[1][1] + b[1][[0,2]]/b[1][1]
            grad2 = float(grad @ grad)
            if grad2 < 1e-12:
                break
            step = -gap*grad/grad2
            step *= min(1., .10/max(np.linalg.norm(step),1e-10))
            proposal = query(u + np.dot(step,right[[0,2]])/w, back + np.dot(step,rear[[0,2]])/d)
            if not proposal:
                break
            scores.append(proposal)
            current = proposal[1]
    for _, val in sorted(scores, key=lambda x:x[0]):
        a,b,u,back,seat,patch,rgb,rough,metal = val
        pad_a,up_a = coverage(close,a,seat)
        pad_b,up_b = coverage(other,b,seat)
        wide_a,_ = coverage(close,a,patch)
        wide_b,_ = coverage(other,b,patch)
        if max(pad_a,pad_b) <= .055 and min(up_a,up_b) >= .68 and max(wide_a,wide_b) <= .14:
            break
    else:
        raise ValueError('Candidate failed full-circle coverage')
    gap = abs(float(a[0][1] - b[0][1]))
    return {
        'point': rounded(a[0]), 'normal': rounded(a[1]), 'overviewPoint': rounded(b[0]),
        'overviewNormal':rounded(b[1]), 'lodGapM': round(gap,7),
        'roomFrameFraction': {'across': round(u,5), 'towardRear': round(back,5)},
        'footRadiusM':round(seat,5), 'surroundRadiusM':round(patch,5),
        'footPlaneDeviationM':rounded([pad_a,pad_b]), 'surroundPlaneDeviationM':rounded([wide_a,wide_b]),
        'surfaceEvidence': {'roughness': round(rough,4),'metallic':round(metal,4),'baseColorRgb8': np.rint(rgb*255).astype(int).tolist()},
        'contactType': 'opaque outer cupola casting' if cupola else 'braced roof platform' if rib_platform else 'upper shell surface',
        'face': int(a[2]), 'overviewFace': int(b[2]),
    }


def run(args):
    details = read_json(args.assets / 'rooms.json')
    campus = read_json(args.assets / 'overview-index.json')
    poses = read_json(PLACEMENTS)
    assert len(poses['rooms']) == len(details) == len(campus['rooms']) == 111
    results = {}
    campus_files = {}
    for row in poses['rooms']:
        room = row['id']
        if args.room and room not in args.room:
            continue
        meta = details[room]
        far = campus['rooms'][room]
        part = campus['campuses'][far['campus']]
        assert meta['original_sha256'] == far['sourceSha256'] == row['sourceSha256'] and far['closeSha256'] == meta['sha256']
        model = Model(args.assets / 'rooms' / (room+'.glb'), meta['sha256'])
        if far['campus'] not in campus_files:
            campus_files[far['campus']] = Model(args.assets / part['file'], part['sha256'])
        overview = campus_files[far['campus']]
        node, = [n for n in overview.doc['nodes'] if n['name'] == room]
        matrix = np.array(row['matrix']).reshape(4,4).T
        near = Surface(model, model.doc['nodes'][0], matrix, True)
        low = Surface(overview, node, matrix)
        try:
            jack = locate(near, low, row['frontDirection'], room)
        except ValueError as exc:
            raise RuntimeError(room) from exc
        jack.update(site=row['site'], originalSha256=row['sourceSha256'], detailSha256=meta['sha256'], campusSha256=part['sha256'])
        # Recast rounded public coordinates and ensure reported contacts are
        # the topmost, outward-facing triangles for both physical models.
        for surf,point,normal in [(near,jack['point'],jack['normal']),(low,jack['overviewPoint'],jack['overviewNormal'])]:
            hit = surf.down(point[0],point[2])
            assert hit is not None and abs(float(hit[0][1])-point[1]) < .00015, room
            assert np.linalg.norm(np.array(normal)-hit[1]) < .006, room
        print(room, jack['lodGapM'], jack['normal'][1], jack['footPlaneDeviationM'], flush=True)
        assert jack['lodGapM'] <= .002 and min(jack['normal'][1],jack['overviewNormal'][1]) >= .91, room
        results[room] = jack
    validation = {
        'rooms':len(results), 'raysPerFullPatchCheck':50,
        'maximumCenterLodGapM':max(v['lodGapM'] for v in results.values()),
        'minimumUpwardComponent':min(min(v['normal'][1],v['overviewNormal'][1]) for v in results.values()),
        'maximumFootPlaneDeviationM':max(max(v['footPlaneDeviationM']) for v in results.values()),
        'rearOrSideOuterQuarter':sum(min(v['roomFrameFraction']['across'],1.-v['roomFrameFraction']['across'],1.-v['roomFrameFraction']['towardRear'])<=.25 for v in results.values()),
    }
    data = {'schemaVersion':1,'coordinateSystem':'Global placed glTF / Three.js, right-handed Y up, metres.',
            'placementsSha256':sha(PLACEMENTS.read_bytes()),
            'method':'A top-down first-hit ray locates the point on the original-derived close shell. A second first hit at the same XZ locates the overview contact. Each LOD must support 12 rays around the fitting and 12 on a wider surround. Material roughness and color are screening cues; the original atlases have no semantic glass labels. Room-frame fractions increase across the front and toward the rear.',
            'purpose':'Proposed visual jack seats for preview conduits. Contact, orientation and local surface continuity are measured on each registered display mesh.',
            'validation':validation,
            'rooms':results}
    if args.check:
        assert read_json(args.out)==data, 'Stored socket register differs from reconstructed results'
    else:
        assert not args.room or args.out!=DEST, 'Partial checks must use a scratch output'
        tmp = args.out.with_suffix('.json.tmp')
        tmp.write_text(json.dumps(data, separators=(',',':'), ensure_ascii=False)+'\n')
        tmp.replace(args.out)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--assets',type=Path,required=True)
    parser.add_argument('--room',action='append')
    parser.add_argument('--out',type=Path,default=DEST)
    parser.add_argument('--check',action='store_true')
    run(parser.parse_args(sys.argv[sys.argv.index('--')+1:]))

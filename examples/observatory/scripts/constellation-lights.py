"""Infer narrow mint practicals from the original textured close LODs, entirely offline.

python constellation-lights.py --assets path/to/F01-World/assets --output lights.json
Requires Python, numpy, scipy and Pillow. The only output contains geometric metadata.
"""

import argparse
import hashlib
import io
import json
import sys
from pathlib import Path
from urllib.parse import unquote

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent / 'constellation-assets'))
from build import accessor, read_glb


def unit(v):
    return v / max(float(np.linalg.norm(v)), 1e-12)


def node_matrix(node):
    if 'matrix' in node:
        return np.asarray(node['matrix']).reshape(4, 4).T
    m = np.eye(4)
    m[:3, :3] = Rotation.from_quat(node.get('rotation', (0, 0, 0, 1))).as_matrix()
    m[:3, :3] *= node.get('scale', (1, 1, 1))
    m[:3, 3] = node.get('translation', (0, 0, 0))
    return m


def load_mesh(assets, row):
    data = (assets / unquote(row['file'])).read_bytes()
    assert hashlib.sha256(data).hexdigest() == row['sha256'], 'Unexpected room GLB'
    d, binary = read_glb(data)
    # The source close-LOD recipe emits one mesh primitive on a static root node.
    (node_id,) = d['scenes'][d.get('scene', 0)]['nodes']
    node = d['nodes'][node_id]
    assert not node.get('children') and 'skin' not in node
    (p,) = d['meshes'][node['mesh']]['primitives']
    assert p.get('mode', 4) == 4
    a = p['attributes']
    matrix = node_matrix(node)
    xyz = accessor(d, binary, a['POSITION']) @ matrix[:3, :3].T + matrix[:3, 3]
    normals = accessor(d, binary, a['NORMAL']) @ np.linalg.inv(matrix[:3, :3])
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-12)
    tri = accessor(d, binary, p['indices']).reshape(-1, 3).astype(int)
    info = d['materials'][p['material']]['pbrMetallicRoughness']['baseColorTexture']
    assert not info.get('extensions'), 'Transformed texture coordinates require explicit support'
    uv = accessor(d, binary, a['TEXCOORD_' + str(info.get('texCoord', 0))])
    assert np.min(uv) >= -.00001 and np.max(uv) <= 1.00001
    t = d['textures'][info['index']]['source']
    view = d['bufferViews'][d['images'][t]['bufferView']]
    i = view.get('byteOffset', 0)
    jpeg = binary[i:i + view['byteLength']]
    assert hashlib.sha256(jpeg).hexdigest() == row['maps']['baseColor']
    return xyz, normals, tri, uv, np.array(Image.open(io.BytesIO(jpeg)).convert('RGB'))


def mapped_samples(xyz, normals, tri, uv, image):
    red, green, blue = image.astype(np.int16).transpose(2, 0, 1)
    mint = (green > 107) & (green-red > 15) & (blue-red > 3) & (green-blue > 1)
    core = mint & (green > 149)
    # Some fixture centers clip to an almost white/colorless pixel. Only include
    # these immediately adjacent to a high-chroma mint core.
    white = (np.minimum(np.minimum(red, green), blue) > 169) & (green >= red)
    mask = mint | (white & ndimage.binary_dilation(core, iterations=2))
    if not core.any():
        return None
    baseline = ndimage.gaussian_filter(green.astype('float32'), sigma=5)
    height, width = mask.shape
    coords = uv[tri] * (width, height) - .5
    low = np.maximum(np.ceil(coords.min(axis=1)).astype(int), (0, 0))
    high = np.minimum(np.floor(coords.max(axis=1)).astype(int), (width-1, height-1))
    x0, y0 = low.T
    x1, y1 = high.T
    sums = np.pad(mask, ((1, 0), (1, 0))).cumsum(0, dtype=np.int32).cumsum(1, dtype=np.int32)
    total = sums[y1+1, x1+1] - sums[y1+1, x0] - sums[y0, x1+1] + sums[y0, x0]
    e1, e2 = coords[:, 1] - coords[:, 0], coords[:, 2] - coords[:, 0]
    det = e1[:, 0]*e2[:, 1] - e1[:, 1]*e2[:, 0]
    candidates = np.flatnonzero((total > 0) & (x1 >= x0) & (y1 >= y0) & (abs(det) > 1e-7))
    blocks = []
    for i in candidates:
        yy, xx = np.nonzero(mask[y0[i]:y1[i]+1, x0[i]:x1[i]+1])
        x, y = xx+x0[i], yy+y0[i]
        dx, dy = x - coords[i, 0, 0], y - coords[i, 0, 1]
        v = (dx*e2[i, 1] - dy*e2[i, 0]) / det[i]
        w = (e1[i, 0]*dy - e1[i, 1]*dx) / det[i]
        u = 1-v-w
        inside = (v >= -1e-7) & (w >= -1e-7) & (u >= -1e-7)
        if inside.any():
            bary = np.stack((u[inside], v[inside], w[inside]), axis=1)
            x, y = x[inside], y[inside]
            blocks.append(np.column_stack((bary @ xyz[tri[i]], bary @ normals[tri[i]],
                green[y, x], core[y, x], green[y, x]-baseline[y, x])))
    if not blocks:
        return None
    points = np.concatenate(blocks)
    points[:, 3:6] /= np.maximum(np.linalg.norm(points[:, 3:6], axis=1, keepdims=True), 1e-12)
    return points


def components(samples, span):
    points, n = samples[:, :3], samples[:, 3:6]
    pairs = cKDTree(points).query_pairs(.014 * span, output_type='ndarray')
    i, j = pairs.T
    keep = (n[i] * n[j]).sum(axis=1) > .42
    adjacency = coo_matrix((np.ones(keep.sum()), (i[keep], j[keep])), shape=(len(points), len(points)))
    count, labels = connected_components(adjacency, directed=False)
    for k in range(count):
        if np.count_nonzero(labels == k) >= 9:
            yield samples[labels == k]


def fit(samples, span):
    bright = samples[:, 7] > 0
    marked = samples[bright]
    if len(marked) < 5:
        return None
    # Fit the bright spine, not the lower-luminance halo carried by the Albedo.
    light_level = np.clip(np.quantile(samples[:, 6], .82) - 15, 145., 211.)
    spine = samples[samples[:, 6] >= light_level]
    if len(spine) < 6:
        return None
    pts = spine[:, :3]
    normal_avg = spine[:, 3:6].mean(axis=0)
    coherence = np.linalg.norm(normal_avg)
    if coherence < .42:
        return None
    normal = unit(normal_avg)
    origin = pts.mean(axis=0)
    centered = pts-origin
    tangent = centered - np.outer(centered @ normal, normal)
    _, vectors = np.linalg.eigh(tangent.T @ tangent)
    axis = unit(vectors[:, -1] - normal * (vectors[:, -1] @ normal))
    if axis[np.argmax(abs(axis))] < 0:
        axis *= -1
    side = np.cross(normal, axis)
    local = centered @ np.stack((axis, side, normal)).T
    lo, hi = np.quantile(local, [.025, .975], axis=0)
    length, width, relief = hi-lo
    aspect = length / max(width, .003*span)
    core_brightness = np.quantile(spine[:, 6], .75)
    contrast = np.median(spine[:, 8])
    if np.quantile(marked[:, 8], .70) < 20 or core_brightness < 163:
        return None
    minimum_length = .015*span if contrast > 75 and core_brightness > 180 else .025*span
    if length >= minimum_length and (aspect >= 2.75 or (aspect >= 2.25 and contrast > 70)):
        shape = 'strip'
        allowable_relief = max(.0045*span, width*.85)
        if contrast > 60 and core_brightness > 190:
            # A profiled bezel or tubular diffuser has more relief than a flat insert.
            allowable_relief = max(allowable_relief, min(.018*span, length*.35))
        if width > .055*span or relief > allowable_relief:
            return None
        if coherence < .68 and not (aspect > 7 and contrast > 49):
            return None
        if core_brightness < 175 and (contrast < 40 or (aspect < 4 and contrast < 75)):
            return None
    else:
        # Small, saturated mint pools on a door/light bezel have a distinctly
        # bounded core, but a 1K texture cannot resolve a long linear diffuser.
        shape = 'compact'
        if (len(marked) < 18 or len(spine) < 12 or coherence < .79 or
                not .009*span < length < .085*span or width > .051*span or
                relief > min(.028*span, length*.55) or core_brightness < 181 or contrast < 50):
            return None
    if width <= .0007*span:
        return None
    center = origin + axis*(hi[0]+lo[0])/2 + side*(hi[1]+lo[1])/2
    # Snap all three coordinates to an actual mapped high-luminance surface sample.
    center = pts[np.argmin(np.linalg.norm(pts-center, axis=1))]
    # Reject separated specks accidentally connected by a dim bridge.
    histogram = np.histogram(local[:, 0], bins=6, range=(lo[0], hi[0]))[0]
    if (histogram > 0).sum() < 5:
        return None
    score = (min(aspect / 8, 1)*.26 + min(len(spine)/65, 1)*.20 + coherence*.17
             + min(np.quantile(spine[:, 6], .80)/210, 1)*.17 + min(np.median(spine[:, 8])/55, 1)*.20)
    if shape == 'compact':
        score = min(.84, score + .05)
    if score < .54:
        return None
    return dict(center=np.round(center, 6).tolist(), normal=np.round(normal, 6).tolist(),
                axis=np.round(axis, 6).tolist(), length=round(float(length), 6),
                width=round(float(width), 6), shape=shape,
                confidence='high' if score >= .80 else 'medium'), score


def fit_practical(group, span):
    found = fit(group, span)
    if found or len(group) < 30 or np.count_nonzero(group[:, 7]) < 16:
        return found
    bright = group[group[:, 7] > 0]
    if np.quantile(bright[:, 6], .8) < 178 or np.median(bright[:, 8]) < 38:
        return None
    # Opposing faces of a glowing tube can cancel its mean normal. Fit one
    # actually sampled bright face instead. Return at most one for the assembly.
    directions = np.concatenate((-np.eye(3), np.eye(3), [unit(bright[:, 3:6].mean(axis=0))]))
    options = []
    for direction in directions:
        patch = group[group[:, 3:6] @ direction > .74]
        if len(patch) < 16 or len(patch) < .075*len(group):
            continue
        result = fit(patch, span)
        if result:
            anchor, confidence = result
            support = min(len(patch) / len(group), .38)
            # A downward emitting sample takes precedence on horizontal tubular
            # fixtures when competing fits have comparable color and support.
            downward = max(0, -anchor['normal'][1]) if abs(anchor['axis'][1]) < .30 else 0
            options.append((confidence + .18*support + .03*downward, result))
    return max(options, key=lambda option: option[0])[1] if options else None


def infer(assets, row):
    xyz, normals, tri, uv, image = load_mesh(assets, row)
    span = np.ptp(xyz, axis=0).max()
    samples = mapped_samples(xyz, normals, tri, uv, image)
    if samples is None:
        return []
    found = [result for group in components(samples, span) if (result := fit_practical(group, span))]
    found.sort(key=lambda x: -x[1])
    return [shape for shape, score in found[:8]]


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--assets', type=Path, required=True)
    p.add_argument('--output', type=Path, required=True)
    p.add_argument('--ids', nargs='+')
    args = p.parse_args()
    manifest = json.loads((args.assets / 'rooms.json').read_text())
    ids = args.ids or list(manifest)
    rooms = {}
    for room in ids:
        rooms[room] = infer(args.assets, manifest[room])
        print(room, len(rooms[room]), flush=True)
    result = dict(schemaVersion=1, coordinates='Original static glTF scene, Y up. Length and width are full spans in native model units.',
                  evidence='Locally bright mint albedo pixels on strips and compact practical-like patches mapped barycentrically to the source mesh. Confidence grades describe geometric and color agreement, not measured light output. Empty arrays mean insufficient evidence.',
                  rooms=rooms)
    temp = args.output.with_name('.' + args.output.name + '.tmp')
    temp.write_text(json.dumps(result, allow_nan=False, separators=(',', ':')) + '\n')
    temp.replace(args.output)


if __name__ == '__main__':
    main()

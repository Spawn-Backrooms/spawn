"""Build close-view glTFs from registered original deliveries and their original reduction receipts.

Run Blender with --offline-mode -b --factory-startup --disable-autoexec -t 1 -P build_detail.py --
--register REGISTER.csv --originals DELIVERY --donors ORIGINAL_PROXIES [--donors EXTRA_ORIGINALS]
--assets DEST/assets [--room ID] [--verify-only]. No layout transforms are used.
"""
import argparse
import copy
import csv
import hashlib
import io
import json
import os
import struct
import sys
from pathlib import Path
from urllib.parse import quote

import bpy
import numpy as np
from mathutils import Matrix


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read_glb(path, geometry=False):
    with path.open('rb') as stream:
        magic, version, total, json_len, kind = struct.unpack('<4sIII4s', stream.read(20))
        assert magic == b'glTF' and version == 2 and total == path.stat().st_size and kind == b'JSON'
        doc = json.loads(stream.read(json_len))
        if not geometry:
            return doc
        length, kind = struct.unpack('<I4s', stream.read(8))
        data = stream.read(length)
        assert kind == b'BIN\0' and len(data) == length and stream.tell() == total
        return doc, data


def align(data, pad=b'\x00'):
    return data + pad * (-len(data) % 4)


def atomic_bytes(path, data):
    tmp = path.with_suffix(path.suffix + '.pending')
    tmp.write_bytes(data)
    os.replace(tmp, path)


def vector_array(group, prop, dims, dtype):
    out = np.empty((len(group), dims), dtype=dtype)
    group.foreach_get(prop, out.ravel())
    return out


def yup(vectors):
    result = vectors[:, [0, 2, 1]].copy()
    result[:, 2] *= -1
    return result


def ybox(bounds):
    lo, hi = bounds['min'], bounds['max']
    return np.array([[lo[0], lo[2], -hi[1]], [hi[0], hi[2], -lo[1]]], dtype=np.float64)


def packed_jpeg_size(data):
    # The original registered downsample stores all three channels as self-contained JPEGs.
    stream = io.BytesIO(data)
    assert stream.read(2) == b'\xff\xd8'
    while True:
        marker = stream.read(2)
        assert len(marker) == 2 and marker[0] == 255
        while marker[1] == 255:
            marker = marker[1:] + stream.read(1)
        length, = struct.unpack('>H', stream.read(2))
        assert length >= 2
        if marker[1] in (192, 193, 194):
            _, h, w, n = struct.unpack('>BHHB', stream.read(6))
            assert n == 3
            return [w, h]
        stream.seek(length - 2, io.SEEK_CUR)


def registered_asset(row, originals, donor_dirs):
    room = row['room']
    original = originals / room / 'Tripo-model' / (room + '.glb')
    assert original.stat().st_size == int(row['glb_bytes']) and digest(original) == row['glb_sha256'], room
    for directory in donor_dirs:
        receipt_file = directory / (room + '.json')
        donor = directory / (room + '.blend')
        if receipt_file.is_file() and donor.is_file():
            receipt = json.loads(receipt_file.read_text())
            assert receipt['reopened'] and receipt['collection'] == 'Shell | ' + room
            assert receipt['input_sha256'] == row['glb_sha256'] and receipt['triangles_source'] == int(row['triangles'])
            assert receipt['sha256'] == digest(donor) and receipt['triangles_requested'] == 72000
            return original, donor, receipt
    raise FileNotFoundError('No original reduction for ' + room)


def native_buffer(room, donor, original_doc, receipt):
    bpy.ops.wm.open_mainfile(filepath=str(donor), load_ui=False)
    objects = list(bpy.data.collections['Shell | ' + room].all_objects)
    assert len(objects) == 1 and objects[0].type == 'MESH' and objects[0].matrix_world == Matrix.Identity(4)
    mesh = objects[0].data
    mesh.calc_loop_triangles()
    assert len(mesh.loop_triangles) == receipt['triangles'] and len(mesh.materials) == 1
    assert mesh.materials[0].name == original_doc['materials'][0]['name']
    assert set(original_doc['nodes'][0]) == {'name', 'mesh', 'translation'}
    translation = np.asarray(original_doc['nodes'][0]['translation'], dtype=np.float32)
    vertices = vector_array(mesh.vertices, 'co', 3, '<f4')
    loops = vector_array(mesh.loop_triangles, 'loops', 3, '<i4').ravel()
    vertex_index = vector_array(mesh.loops, 'vertex_index', 1, '<i4').ravel()
    positions = yup(vertices)[vertex_index[loops]] - translation
    normals = yup(vector_array(mesh.corner_normals, 'vector', 3, '<f4'))[loops]
    uv = vector_array(mesh.uv_layers.active.uv, 'vector', 2, '<f4')[loops]
    uv[:, 1] = 1.0 - uv[:, 1]
    # Blender represents a zero-area source corner with a zero vector. glTF requires
    # unit normals, so use the neighboring vertex normal, then the face direction.
    lengths = np.linalg.norm(normals, axis=1)
    unsupported = lengths < 1e-5
    if unsupported.any():
        vertex_normals = yup(vector_array(mesh.vertices, 'normal', 3, '<f4'))
        normals[unsupported] = vertex_normals[vertex_index[loops[unsupported]]]
        tri = positions.reshape(-1, 3, 3)
        face_normals = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        missing = np.linalg.norm(normals, axis=1) < 1e-5
        normals[missing] = face_normals[np.flatnonzero(missing) // 3]
        degenerate = np.linalg.norm(normals, axis=1) < 1e-20
        normals[degenerate] = (0, 1, 0)
    normals /= np.linalg.norm(normals, axis=1, keepdims=True)
    interleaved = np.ascontiguousarray(np.column_stack((positions, normals, uv)), dtype='<f4')
    assert np.isfinite(interleaved).all() and np.max(abs(np.linalg.norm(normals, axis=1) - 1.0)) < .002
    # Welding only identical full position/normal/UV tuples preserves hard edges and charts.
    unique, inverse = np.unique(interleaved.view(np.dtype((np.void, 32))).ravel(), return_inverse=True)
    attributes = unique.view('<f4').reshape(-1, 8)
    index_type, indices = (5123, inverse.astype('<u2')) if len(attributes) <= 65535 else (5125, inverse.astype('<u4'))
    geom = attributes.tobytes()
    indices_bytes = indices.tobytes()
    bin_data = bytearray(align(geom))
    index_start = len(bin_data)
    bin_data.extend(align(indices_bytes))
    views = [{'buffer': 0, 'byteLength': len(geom), 'byteStride': 32, 'target': 34962},
             {'buffer': 0, 'byteOffset': index_start, 'byteLength': len(indices_bytes), 'target': 34963}]
    acc = []
    for offset, accessor_type in [(0, 'VEC3'), (12, 'VEC3'), (24, 'VEC2')]:
        acc.append({'bufferView': 0, 'byteOffset': offset, 'componentType': 5126, 'count': len(attributes), 'type': accessor_type})
    acc[0].update(min=attributes[:, :3].min(0).tolist(), max=attributes[:, :3].max(0).tolist())
    acc.append({'bufferView': 1, 'componentType': index_type, 'count': len(indices), 'type': 'SCALAR'})
    images = copy.deepcopy(original_doc['images'])
    packed = {im.name: im for im in bpy.data.images}
    assert len(images) == len(packed) == 3
    for image in images:
        im = packed[image['name']]
        assert im.packed_file and list(im.size) == [1024, 1024]
        raw = im.packed_file.data
        assert image['mimeType'] == 'image/jpeg' and packed_jpeg_size(raw) == [1024, 1024]
        image['bufferView'] = len(views)
        views.append({'buffer': 0, 'byteOffset': len(bin_data), 'byteLength': len(raw)})
        bin_data.extend(align(raw))
    doc = {k: copy.deepcopy(original_doc[k]) for k in ('scenes', 'nodes', 'materials', 'textures', 'samplers')}
    doc.update(asset={'version': '2.0', 'generator': 'SPAWN original-shell close LOD'},
               scene=original_doc.get('scene', 0), images=images, bufferViews=views, accessors=acc,
               meshes=[{'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2}, 'indices': 3, 'material': 0}]}],
               buffers=[{'byteLength': len(bin_data)}])
    description = align(json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode(), b' ')
    return (struct.pack('<4sIII4s', b'glTF', 2, 28 + len(description) + len(bin_data), len(description), b'JSON')
            + description + struct.pack('<I4s', len(bin_data), b'BIN\0') + bin_data)


def verify(path, row, orig, receipt):
    doc, binary = read_glb(path, geometry=True)
    assert not doc.get('extensionsRequired') and doc['buffers'] == [{'byteLength': len(binary)}]
    for field in ('scenes', 'nodes', 'materials', 'textures', 'samplers'):
        assert doc[field] == orig[field], (row['room'], field)
    views = doc['bufferViews']
    mesh = doc['meshes'][0]['primitives'][0]
    assert mesh['material'] == 0 and mesh['attributes'] == {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2}
    attributes = np.frombuffer(binary, dtype='<f4', count=views[0]['byteLength'] // 4).reshape(-1, 8)
    idx = doc['accessors'][mesh['indices']]
    iv = views[idx['bufferView']]
    ids = np.frombuffer(binary, dtype={5123: '<u2', 5125: '<u4'}[idx['componentType']], count=idx['count'], offset=iv['byteOffset'])
    assert idx['count'] == receipt['triangles'] * 3 and ids.max() < len(attributes)
    assert np.isfinite(attributes).all() and len(attributes) == doc['accessors'][0]['count']
    translation = np.array(doc['nodes'][0]['translation'])
    actual = np.vstack((attributes[:, :3].min(0), attributes[:, :3].max(0))) + translation
    assert np.max(abs(actual - ybox(receipt['bounds_world']))) < 2e-6
    original = ybox(receipt['bounds_source_blender'])
    delta = np.max(abs(original - actual))
    assert delta < max(1e-5, np.max(original[1] - original[0]) * .003)
    maps = {}
    mat = doc['materials'][0]
    for tag, ref in [('baseColor', mat['pbrMetallicRoughness']['baseColorTexture']),
                     ('normal', mat['normalTexture']), ('metallicRoughness', mat['pbrMetallicRoughness']['metallicRoughnessTexture'])]:
        tid = doc['textures'][ref['index']]['source']
        image = doc['images'][tid]
        assert image['name'] == orig['images'][tid]['name']
        v = views[image['bufferView']]
        data = binary[v['byteOffset']:v['byteOffset'] + v['byteLength']]
        assert image['mimeType'] == 'image/jpeg' and packed_jpeg_size(data) == [1024, 1024]
        maps[tag] = hashlib.sha256(data).hexdigest()
    return {'file': 'rooms/' + quote(row['room'], safe='') + '.glb',
            'bytes': path.stat().st_size, 'sha256': digest(path), 'original_sha256': row['glb_sha256'],
            'original_triangles': int(row['triangles']), 'triangles': idx['count'] // 3, 'vertices': len(attributes),
            'bounds': actual.tolist(), 'original_bounds': original.tolist(), 'maximum_bound_change': float(delta),
            'texture_size': [1024, 1024], 'maps': maps, 'reduction_sha256': receipt['sha256']}


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--register', type=Path, required=True)
    args.add_argument('--originals', type=Path, required=True)
    args.add_argument('--donors', action='append', type=Path, required=True)
    args.add_argument('--assets', type=Path, required=True)
    args.add_argument('--room', action='append')
    args.add_argument('--verify-only', action='store_true')
    opts = args.parse_args(sys.argv[sys.argv.index('--') + 1:])
    rows = list(csv.DictReader(opts.register.open()))
    assert len(rows) == len({r['room'] for r in rows}) == 111
    dest = opts.assets / 'rooms'
    dest.mkdir(parents=True, exist_ok=True)
    index_path = opts.assets / 'rooms.json'
    catalog = json.loads(index_path.read_text()) if index_path.is_file() else {}
    for entry in rows:
        room = entry['room']
        if opts.room and room not in opts.room:
            continue
        original, donor, receipt = registered_asset(entry, opts.originals, opts.donors)
        orig = read_glb(original)
        path = dest / (room + '.glb')
        if not opts.verify_only and room not in catalog:
            pending = dest / (room + '.glb.working')
            pending.write_bytes(native_buffer(room, donor, orig, receipt))
            rec = verify(pending, entry, orig, receipt)
            os.replace(pending, path)
            catalog[room] = rec
            atomic_bytes(index_path, (json.dumps(catalog, indent=2, ensure_ascii=False) + '\n').encode())
        else:
            assert catalog[room] == verify(path, entry, orig, receipt)
        print('VERIFIED', room, catalog[room]['triangles'], catalog[room]['bytes'], flush=True)


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""Read-only GLB 2.0 structural/geometry/material audit. Python standard library only.

Usage: python asset_work/validate_asset.py [asset.glb] [--report audit.json]
       python asset_work/validate_asset.py port-in.glb --required-anchors Anchor_IN
This checks delivered data, not visual/reference fidelity or runtime performance.
"""
import argparse
import base64
import json
import math
from pathlib import Path
import struct
import sys

COMPONENTS = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2),
              5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
WIDTHS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4,
          'MAT2': 4, 'MAT3': 9, 'MAT4': 16}
ANCHORS = ('Anchor_IN', 'Anchor_OUT', 'Anchor_ECON', 'Anchor_GOV')
IDENTITY = (1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)


def linear(c):
    return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4


GREEN = tuple(linear(c / 255) for c in (76, 255, 169))


def reject_json_constant(value):
    raise ValueError('Non-finite JSON constant: '+value)


def json_safe(value):
    if isinstance(value, float) and not math.isfinite(value):
        return repr(value)
    if isinstance(value, dict):
        return {k: json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [json_safe(v) for v in value]
    return value


def finite_vector(value, count):
    return (isinstance(value, (list, tuple)) and len(value) == count
            and all(isinstance(x, (int, float)) and not isinstance(x, bool)
                    and math.isfinite(x) for x in value))


def bounds(points):
    good = [p for p in points if finite_vector(p, 3)]
    if not good:
        return None
    low = [min(p[i] for p in good) for i in range(3)]
    high = [max(p[i] for p in good) for i in range(3)]
    return {'min': low, 'max': high, 'extent': [b-a for a, b in zip(low, high)]}


def multiply(a, b):
    # Column-major glTF matrices.
    return tuple(sum(a[k*4+r] * b[c*4+k] for k in range(4))
                 for c in range(4) for r in range(4))


def transform(m, p):
    return tuple(sum(m[k*4+r] * p[k] for k in range(3)) + m[12+r] for r in range(3))


class Audit:
    def __init__(self, path, required_anchors=None):
        self.path = path
        self.required_anchors = tuple(dict.fromkeys(ANCHORS if required_anchors is None else required_anchors))
        self.doc = {}
        self.tables = {}
        self.buffers = []
        self.views = []
        self.accessors = []
        self.cache = {}
        self.mesh_points = []
        self.report = {'asset': str(path.resolve()), 'ok': False,
                       'scope': 'GLB data integrity; not visual fidelity or runtime performance',
                       'requirements': {'anchors': list(self.required_anchors)},
                       'errors': [], 'warnings': [], 'chunks': [],
                       'canonical_emission_linear_rgb': list(GREEN)}

    def issue(self, code, location, message, warning=False):
        self.report['warnings' if warning else 'errors'].append(
            {'code': code, 'location': location, 'message': message})

    def integer(self, value, location, minimum=0):
        if isinstance(value, int) and not isinstance(value, bool) and value >= minimum:
            return value
        self.issue('invalid_integer', location, f'Expected integer >= {minimum}; got {value!r}')
        return None

    def reference(self, value, table, location):
        n = self.integer(value, location)
        if n is None:
            return None
        if n >= len(table):
            self.issue('invalid_reference', location, f'Index {n} outside table of length {len(table)}')
            return None
        return n

    def read_container(self):
        data = self.path.read_bytes()
        self.report['file_bytes'] = len(data)
        if len(data) < 12:
            self.issue('short_header', 'header', 'GLB header requires 12 bytes')
            return False
        magic, version, length = struct.unpack_from('<4sII', data)
        self.report['version'] = version
        if magic != b'glTF' or version != 2 or length != len(data):
            self.issue('invalid_header', 'header',
                       f'magic={magic!r}, version={version}, declared={length}, actual={len(data)}')
            return False
        offset, chunks = 12, []
        while offset < len(data):
            if offset + 8 > len(data):
                self.issue('truncated_chunk_header', f'byte {offset}', 'Incomplete chunk header')
                return False
            size, kind = struct.unpack_from('<II', data, offset)
            start, end = offset + 8, offset + 8 + size
            self.report['chunks'].append({'type': struct.pack('<I', kind).decode('ascii', 'replace'),
                                          'data_offset': start, 'byte_length': size})
            if size % 4 or end > len(data):
                self.issue('invalid_chunk_bounds', f'byte {offset}', 'Unaligned or truncated chunk')
                return False
            chunks.append((kind, memoryview(data)[start:end]))
            offset = end
        if not chunks or chunks[0][0] != 0x4E4F534A:
            self.issue('json_chunk_order', 'chunks', 'First chunk must be JSON')
            return False
        if sum(k == 0x4E4F534A for k, _ in chunks) != 1 or sum(k == 0x004E4942 for k, _ in chunks) > 1:
            self.issue('duplicate_chunks', 'chunks', 'Expected one JSON chunk and at most one BIN chunk')
            return False
        try:
            self.doc = json.loads(bytes(chunks[0][1]).decode('utf-8'), parse_constant=reject_json_constant)
        except (UnicodeError, ValueError) as exc:
            self.issue('invalid_json', 'JSON', str(exc))
            return False
        if not isinstance(self.doc, dict) or self.doc.get('asset', {}).get('version') != '2.0':
            self.issue('asset_version', 'asset.version', 'Expected glTF asset version 2.0')
            return False
        for key in ('buffers', 'bufferViews', 'accessors', 'images', 'textures', 'materials',
                    'meshes', 'nodes', 'scenes', 'cameras', 'skins'):
            arr = self.doc.get(key, [])
            if not isinstance(arr, list) or any(not isinstance(x, dict) for x in arr):
                self.issue('invalid_table', key, 'Expected array of objects')
                return False
            self.tables[key] = arr
        bin_chunk = next((v for k, v in chunks if k == 0x004E4942), None)
        for i, item in enumerate(self.tables['buffers']):
            loc = f'buffers[{i}]'
            declared = self.integer(item.get('byteLength'), loc+'.byteLength', 1)
            uri = item.get('uri')
            raw = self.data_uri(uri, loc) if uri is not None else (bin_chunk if i == 0 else None)
            if raw is None:
                self.issue('missing_embedded_buffer', loc, 'No embedded data for buffer')
                self.buffers.append(None)
                continue
            if declared is None or declared > len(raw):
                self.issue('buffer_bounds', loc, f'Declared length {declared} exceeds {len(raw)} bytes')
                self.buffers.append(None)
                continue
            if uri is None and len(raw)-declared > 3:
                self.issue('bin_padding', loc, 'BIN chunk exceeds declared buffer by more than 3 padding bytes')
            self.buffers.append(raw[:declared])
        return True

    def data_uri(self, uri, location):
        if not isinstance(uri, str) or not uri.startswith('data:') or ';base64,' not in uri:
            self.issue('external_resource', location, 'Resource must be embedded (BIN or base64 data URI)')
            return None
        try:
            return memoryview(base64.b64decode(uri.split(',', 1)[1], validate=True))
        except ValueError as exc:
            self.issue('invalid_data_uri', location, str(exc))
            return None

    def read_views(self):
        for i, item in enumerate(self.tables['bufferViews']):
            loc = f'bufferViews[{i}]'
            index = self.reference(item.get('buffer'), self.buffers, loc+'.buffer')
            offset = self.integer(item.get('byteOffset', 0), loc+'.byteOffset')
            size = self.integer(item.get('byteLength'), loc+'.byteLength', 1)
            stride = item.get('byteStride')
            if stride is not None and (not isinstance(stride, int) or isinstance(stride, bool)
                                       or stride < 4 or stride > 252 or stride % 4):
                self.issue('invalid_stride', loc, f'Invalid byteStride {stride!r}')
                stride = None
            if index is None or offset is None or size is None or self.buffers[index] is None:
                self.views.append(None)
            elif offset + size > len(self.buffers[index]):
                self.issue('view_bounds', loc, 'bufferView extends beyond buffer')
                self.views.append(None)
            else:
                self.views.append({'raw': self.buffers[index][offset:offset+size],
                                   'offset': offset, 'stride': stride})

    def read_accessors(self):
        for i, item in enumerate(self.tables['accessors']):
            loc = f'accessors[{i}]'
            component, kind = item.get('componentType'), item.get('type')
            count = self.integer(item.get('count'), loc+'.count', 1)
            offset = self.integer(item.get('byteOffset', 0), loc+'.byteOffset')
            if component not in COMPONENTS or kind not in WIDTHS or count is None or offset is None:
                self.issue('accessor_format', loc, f'Unsupported component/type {component!r}/{kind!r}')
                self.accessors.append(None)
                continue
            fmt, width = COMPONENTS[component]
            if kind.startswith('MAT'):
                n = int(kind[-1])
                column = ((n*width+3)//4)*4
                offsets = [c*column+r*width for c in range(n) for r in range(n)]
                element = column*n
            else:
                offsets = [j*width for j in range(WIDTHS[kind])]
                element = width*WIDTHS[kind]
            view = None
            if 'bufferView' in item:
                vi = self.reference(item['bufferView'], self.views, loc+'.bufferView')
                view = self.views[vi] if vi is not None else None
                if view is None:
                    self.issue('accessor_view', loc, 'Invalid bufferView')
                    self.accessors.append(None)
                    continue
            stride = view['stride'] or element if view else element
            if offset % width or (view and (view['offset']+offset) % width) or stride < element or stride % width:
                self.issue('accessor_alignment', loc, 'Offset/stride violates component or element alignment')
                self.accessors.append(None)
                continue
            if kind.startswith('MAT') and ((view['offset'] if view else 0)+offset) % 4:
                self.issue('matrix_alignment', loc, 'Matrix columns must begin on a 4-byte boundary')
                self.accessors.append(None)
                continue
            if view and offset+(count-1)*stride+element > len(view['raw']):
                self.issue('accessor_bounds', loc, 'Final element extends beyond bufferView')
                self.accessors.append(None)
                continue
            if view is None and offset:
                self.issue('accessor_offset', loc, 'Accessor without bufferView cannot have a nonzero offset')
            info = {'source': item, 'raw': view['raw'] if view else None, 'offset': offset,
                    'stride': stride, 'offsets': offsets, 'element': element, 'fmt': '<'+fmt,
                    'width': width, 'component': component, 'kind': kind, 'count': count,
                    'overrides': {}}
            for key in ('min', 'max'):
                if key in item and not finite_vector(item[key], WIDTHS[kind]):
                    self.issue('accessor_extrema', loc+'.'+key, 'Wrong size or non-finite extrema')
            self.accessors.append(info)
            if 'sparse' in item:
                self.read_sparse(i, info)

    def read_sparse(self, i, info):
        loc = f'accessors[{i}].sparse'
        sparse = info['source']['sparse']
        if not isinstance(sparse, dict):
            self.issue('sparse_format', loc, 'Expected object')
            return
        count = self.integer(sparse.get('count'), loc+'.count', 1)
        if count is None or count > info['count']:
            self.issue('sparse_count', loc, 'Sparse count exceeds accessor count')
            return
        raw_parts = []
        for role in ('indices', 'values'):
            part = sparse.get(role, {})
            if not isinstance(part, dict):
                self.issue('sparse_format', loc+'.'+role, 'Expected object')
                return
            vi = self.reference(part.get('bufferView'), self.views, loc+'.'+role)
            off = self.integer(part.get('byteOffset', 0), loc+'.'+role+'.byteOffset')
            view = self.views[vi] if vi is not None else None
            if view is None or off is None:
                return
            if view['stride'] is not None:
                self.issue('sparse_stride', loc+'.'+role, 'Sparse bufferView may not specify byteStride')
            comp = part.get('componentType') if role == 'indices' else info['component']
            if role == 'indices' and comp not in (5121, 5123, 5125):
                self.issue('sparse_index_type', loc, 'Sparse index must be unsigned integer')
                return
            fmt, width = COMPONENTS[comp]
            size = width if role == 'indices' else info['element']
            if off % width or (view['offset']+off) % width or off+count*size > len(view['raw']):
                self.issue('sparse_bounds', loc+'.'+role, 'Invalid alignment or bounds')
                return
            raw_parts.append((view['raw'], off, '<'+fmt, size))
        ir, io, form, size = raw_parts[0]
        vr, vo, _, element = raw_parts[1]
        previous = -1
        for j in range(count):
            index = struct.unpack_from(form, ir, io+j*size)[0]
            if index <= previous or index >= info['count']:
                self.issue('sparse_index_range', loc, 'Indices must increase strictly within accessor range')
                return
            previous = index
            info['overrides'][index] = tuple(struct.unpack_from(info['fmt'], vr, vo+j*element+k)[0]
                                             for k in info['offsets'])

    def decoded(self, index, location):
        n = self.reference(index, self.accessors, location)
        if n is None or self.accessors[n] is None:
            return None
        if n not in self.cache:
            a = self.accessors[n]
            zero = (0,) * len(a['offsets'])
            self.cache[n] = [a['overrides'].get(j) or
                             (tuple(struct.unpack_from(a['fmt'], a['raw'], a['offset']+j*a['stride']+k)[0]
                                    for k in a['offsets']) if a['raw'] is not None else zero)
                             for j in range(a['count'])]
        return self.cache[n]

    def geometry(self):
        primitives, triangles, vertices = [], 0, 0
        for mi, mesh in enumerate(self.tables['meshes']):
            points = []
            for pi, primitive in enumerate(mesh.get('primitives', [])):
                loc = f'meshes[{mi}].primitives[{pi}]'
                attrs = primitive.get('attributes', {})
                positions = self.decoded(attrs.get('POSITION'), loc+'.POSITION')
                if positions is None:
                    continue
                ai = attrs['POSITION']
                if self.accessors[ai]['kind'] != 'VEC3':
                    self.issue('position_shape', loc, 'POSITION must have type VEC3')
                    continue
                bad = sum(not finite_vector(p, 3) for p in positions)
                if bad:
                    self.issue('nonfinite_position', loc, f'{bad} invalid/non-finite POSITION values')
                for name, aid in attrs.items():
                    ri = self.reference(aid, self.accessors, loc+'.'+name)
                    aa = self.accessors[ri] if ri is not None else None
                    if aa and aa['count'] != len(positions):
                        self.issue('attribute_count', loc+'.'+name, 'Attribute count differs from POSITION')
                    if name == 'NORMAL':
                        ns = self.decoded(aid, loc+'.NORMAL')
                        if ns is not None and any(not finite_vector(n, 3) for n in ns):
                            self.issue('nonfinite_normal', loc, 'NORMAL has wrong dimension or non-finite values')
                pb = bounds(positions)
                for key in ('min', 'max'):
                    declared = self.accessors[ai]['source'].get(key)
                    if pb and finite_vector(declared, 3) and any(abs(x-y) > 1e-5*max(1, abs(y))
                                                               for x, y in zip(declared, pb[key])):
                        self.issue('position_extrema_mismatch', loc, f'Declared POSITION {key} differs from decoded data')
                icount, max_index = len(positions), None
                if 'indices' in primitive:
                    indices = self.decoded(primitive['indices'], loc+'.indices')
                    if indices is not None:
                        ia = self.accessors[primitive['indices']]
                        if ia['kind'] != 'SCALAR' or ia['component'] not in (5121, 5123, 5125):
                            self.issue('index_type', loc, 'Indices must be SCALAR unsigned integers')
                        if ia['source'].get('normalized', False):
                            self.issue('normalized_index', loc, 'Index accessors must not be normalized')
                        vals = [x[0] for x in indices]
                        icount = len(vals)
                        max_index = max(vals, default=None)
                        if any(x < 0 or x >= len(positions) for x in vals):
                            self.issue('index_range', loc, f'Index outside vertex range 0..{len(positions)-1}')
                mode = primitive.get('mode', 4)
                if mode not in range(7):
                    self.issue('primitive_mode', loc, f'Invalid primitive mode {mode!r}')
                if mode == 4 and icount % 3:
                    self.issue('triangle_count', loc, 'TRIANGLES element count is not divisible by 3')
                t = icount//3 if mode == 4 else max(0, icount-2) if mode in (5, 6) else 0
                if 'material' in primitive:
                    self.reference(primitive['material'], self.tables['materials'], loc+'.material')
                if primitive.get('targets'):
                    self.issue('morph_bounds_scope', loc, 'Bounds describe base geometry, excluding morph deformation', True)
                vertices += len(positions)
                triangles += t
                points.extend(positions)
                primitives.append({'mesh': mi, 'primitive': pi, 'mode': mode,
                                   'vertices': len(positions), 'elements': icount,
                                   'triangles': t, 'max_index': max_index, 'bounds': pb})
            self.mesh_points.append(points)
        self.report['geometry'] = {'primitive_count': len(primitives),
                                   'vertex_references': vertices, 'triangle_count': triangles,
                                   'bounds_space': 'decoded mesh-local coordinates',
                                   'primitives': primitives}

    def materials_images(self):
        images, textures, materials = (self.tables[k] for k in ('images', 'textures', 'materials'))
        image_rows, slots, emission_rows = [], {}, []
        for i, item in enumerate(images):
            loc = f'images[{i}]'
            raw = None
            if 'bufferView' in item:
                vi = self.reference(item['bufferView'], self.views, loc+'.bufferView')
                view = self.views[vi] if vi is not None else None
                raw = view['raw'] if view else None
                if 'uri' in item or not item.get('mimeType'):
                    self.issue('image_source', loc, 'bufferView image must have MIME type and no URI')
            elif 'uri' in item:
                raw = self.data_uri(item['uri'], loc)
            else:
                self.issue('image_source', loc, 'Image has no embedded source')
            if raw is not None and not len(raw):
                self.issue('empty_image', loc, 'Embedded image is empty')
            image_rows.append({'image': i, 'name': item.get('name'), 'mime_type': item.get('mimeType'),
                               'embedded': raw is not None, 'bytes': len(raw) if raw is not None else None})
        for i, item in enumerate(textures):
            sources = ([item['source']] if 'source' in item else [])
            sources += [e['source'] for e in item.get('extensions', {}).values()
                        if isinstance(e, dict) and 'source' in e]
            if not sources:
                self.issue('texture_source', f'textures[{i}]', 'Texture has no image source')
            for source in sources:
                self.reference(source, images, f'textures[{i}].source')

        def find_maps(obj, path):
            if not isinstance(obj, dict):
                return
            for key, value in obj.items():
                if key.endswith('Texture') and isinstance(value, dict) and 'index' in value:
                    self.reference(value['index'], textures, path+'.'+key)
                    slots[key] = slots.get(key, 0)+1
                elif isinstance(value, dict):
                    find_maps(value, path+'.'+key)

        for i, item in enumerate(materials):
            loc = f'materials[{i}]'
            name = item.get('name', '')
            emission = item.get('emissiveFactor', [0, 0, 0])
            strength = item.get('extensions', {}).get('KHR_materials_emissive_strength', {}).get('emissiveStrength', 1)
            if not finite_vector(emission, 3) or any(x < 0 or x > 1 for x in emission):
                self.issue('emissive_factor', loc, 'Invalid emissiveFactor; expected finite linear RGB in [0,1]')
            elif max(emission) > 0:
                normalized = [x/max(emission) for x in emission]
                delta = max(abs(x-y) for x, y in zip(normalized, GREEN))
                if delta > 1e-4:
                    self.issue('emission_color', loc, f'{name!r}: normalized linear RGB {normalized}; deviation {delta:g}')
                if 'copper' in name.lower():
                    self.issue('copper_emission', loc, f'Copper material {name!r} has nonzero emission')
                emission_rows.append({'material': i, 'name': name, 'factor': emission,
                                      'strength': strength, 'canonical_deviation': delta})
            if not isinstance(strength, (int, float)) or not math.isfinite(strength) or strength < 0:
                self.issue('emission_strength', loc, 'Invalid emissive strength')
            find_maps(item, loc)
        self.report['materials'] = {'count': len(materials), 'emissive': emission_rows,
                                    'copper_material_count': sum('copper' in m.get('name', '').lower() for m in materials),
                                    'map_binding_count': sum(slots.values()), 'map_bindings_by_slot': slots}
        self.report['images'] = image_rows

    def node_matrix(self, node, loc):
        if 'matrix' in node:
            if not finite_vector(node['matrix'], 16):
                self.issue('node_matrix', loc, 'Matrix must contain 16 finite values')
                return IDENTITY
            if any(k in node for k in ('translation', 'rotation', 'scale')):
                self.issue('node_matrix_trs', loc, 'Node may not declare matrix and TRS together')
            return tuple(node['matrix'])
        t, q, s = node.get('translation', [0, 0, 0]), node.get('rotation', [0, 0, 0, 1]), node.get('scale', [1, 1, 1])
        if not finite_vector(t, 3) or not finite_vector(q, 4) or not finite_vector(s, 3):
            self.issue('node_trs', loc, 'TRS must contain finite values with correct dimensions')
            return IDENTITY
        if abs(sum(x*x for x in q)-1) > 1e-4:
            self.issue('node_rotation', loc, 'Rotation quaternion is not normalized')
        x, y, z, w = q
        return ((1-2*(y*y+z*z))*s[0], 2*(x*y+z*w)*s[0], 2*(x*z-y*w)*s[0], 0,
                2*(x*y-z*w)*s[1], (1-2*(x*x+z*z))*s[1], 2*(y*z+x*w)*s[1], 0,
                2*(x*z+y*w)*s[2], 2*(y*z-x*w)*s[2], (1-2*(x*x+y*y))*s[2], 0,
                t[0], t[1], t[2], 1)

    def lights(self):
        definitions = self.doc.get('extensions', {}).get('KHR_lights_punctual', {}).get('lights', [])
        if not isinstance(definitions, list):
            self.issue('light_definitions', 'KHR_lights_punctual', 'Expected lights array')
            return
        rows, references = [], []
        for i, light in enumerate(definitions):
            loc = f'KHR_lights_punctual.lights[{i}]'
            if not isinstance(light, dict):
                self.issue('light_definition', loc, 'Expected light object')
                continue
            color, intensity = light.get('color', [1, 1, 1]), light.get('intensity', 1)
            name, kind = light.get('name', ''), light.get('type')
            delta = None
            if not finite_vector(color, 3) or any(x < 0 or x > 1 for x in color):
                self.issue('light_color', loc, 'Expected finite linear RGB in [0,1]')
            elif max(color) > 0:
                delta = max(abs(x/max(color)-y) for x, y in zip(color, GREEN))
                if delta > 1e-4:
                    self.issue('light_color', loc, f'Noncanonical light color {color!r}; deviation {delta:g}')
            if not isinstance(intensity, (int, float)) or not math.isfinite(intensity) or intensity < 0:
                self.issue('light_intensity', loc, 'Intensity must be finite and nonnegative')
            if kind not in ('point', 'spot', 'directional'):
                self.issue('light_type', loc, f'Unsupported punctual light type {kind!r}')
            if name.upper().startswith(('STUDIO_', 'CAM_')):
                self.issue('forbidden_export_light', loc, name)
            rows.append({'light': i, 'name': name, 'type': kind, 'color_linear_rgb': color,
                         'intensity': intensity, 'canonical_deviation': delta})
        for i, node in enumerate(self.tables['nodes']):
            extension = node.get('extensions', {}).get('KHR_lights_punctual')
            if extension is not None:
                li = self.reference(extension.get('light'), definitions, f'nodes[{i}].KHR_lights_punctual.light')
                references.append({'node': i, 'name': node.get('name'), 'light': li})
        self.report['punctual_lights'] = {'count': len(definitions), 'definitions': rows,
                                          'node_references': references}

    def anchor_origins(self):
        rows = {}
        for name in self.required_anchors:
            positions = self.report.get('scene', {}).get('anchors', {}).get(name, {}).get('world_positions', [])
            error = max((abs(x) for p in positions for x in p), default=None)
            rows[name] = {'positions': positions, 'max_absolute_distance_component': error}
            if len(positions) != 1 or error is None or error > 1e-6:
                self.issue('anchor_origin', name, 'Standalone socket must be at scene origin within 1e-6 m')
        self.report['standalone_anchor_origin_check'] = {'tolerance_m': 1e-6, 'anchors': rows}

    def compare_manifest(self, path):
        manifest = json.loads(path.read_text(), parse_constant=reject_json_constant)
        check = {'source': str(path.resolve()), 'coordinate_mapping': 'Blender (x,y,z) to glTF (x,z,-y)',
                 'tolerance_m': 1e-5, 'anchors': {}}
        if 'Z-up' not in manifest.get('authoring_coordinates', '') or '+Y-up' not in manifest.get('export_coordinates', ''):
            self.issue('manifest_coordinates', str(path), 'This check requires the declared Blender Z-up to glTF Y-up contract')
            return
        for port, p in manifest.get('ports', {}).items():
            name = 'Anchor_'+port
            if not finite_vector(p, 3):
                self.issue('manifest_anchor', name, 'Manifest socket must contain three finite coordinates')
                continue
            expected = [p[0], p[2], -p[1]]
            actual = self.report.get('scene', {}).get('anchors', {}).get(name, {}).get('world_positions', [])
            delta = max(abs(x-y) for x, y in zip(actual[0], expected)) if len(actual) == 1 else None
            check['anchors'][name] = {'expected_gltf': expected, 'actual_gltf': actual,
                                       'max_absolute_error_m': delta}
            if delta is None or delta > 1e-5:
                self.issue('manifest_anchor_mismatch', name, f'Expected {expected}; actual {actual}')
        for key, actual in (('evaluated_triangles', self.report['geometry']['triangle_count']),
                            ('renderable_objects', len(self.tables['meshes'])),
                            ('materials', len(self.tables['materials']))):
            expected = manifest.get(key)
            check[key] = {'expected': expected, 'actual': actual}
            if expected is not None and expected != actual:
                self.issue('manifest_count_mismatch', key, f'Expected {expected}, actual {actual}')
        source_bounds, actual = manifest.get('bounds_blender', {}), self.report['scene'].get('bounds')
        low, high = source_bounds.get('min'), source_bounds.get('max')
        if finite_vector(low, 3) and finite_vector(high, 3) and actual:
            expected = {'min': [low[0], low[2], -high[1]], 'max': [high[0], high[2], -low[1]]}
            delta = max(abs(x-y) for key in ('min', 'max') for x, y in zip(expected[key], actual[key]))
            check['bounds'] = {'expected_gltf': expected, 'actual_gltf': actual, 'max_absolute_error_m': delta}
            if delta > 1e-5:
                self.issue('manifest_bounds_mismatch', 'bounds', f'Maximum bounds discrepancy {delta:g} m')
        else:
            self.issue('manifest_bounds', 'bounds', 'Valid manifest and scene bounds required')
        self.report['manifest_verification'] = check

    def nodes(self):
        nodes, scenes = self.tables['nodes'], self.tables['scenes']
        names, children, parents, matrices = {}, {}, {}, []
        for i, node in enumerate(nodes):
            loc = f'nodes[{i}]'
            name = node.get('name', '')
            names.setdefault(name, []).append(i)
            if name.upper().startswith(('STUDIO_', 'CAM_')):
                self.issue('forbidden_export_node', loc, name)
            if 'mesh' in node:
                self.reference(node['mesh'], self.mesh_points, loc+'.mesh')
            if 'camera' in node:
                self.reference(node['camera'], self.tables['cameras'], loc+'.camera')
                self.issue('camera_export', loc, 'Camera node exported', True)
            if 'skin' in node or 'EXT_mesh_gpu_instancing' in node.get('extensions', {}):
                self.issue('deformed_bounds_scope', loc, 'Bounds exclude skin/instance extension deformation', True)
            children[i] = []
            for value in node.get('children', []):
                j = self.reference(value, nodes, loc+'.children')
                if j is not None:
                    children[i].append(j)
                    if j in parents:
                        self.issue('node_multiple_parents', loc, f'Child {j} has multiple parents')
                    parents[j] = i
            matrices.append(self.node_matrix(node, loc))
        anchors = {}
        inspected_anchors = tuple(dict.fromkeys(self.required_anchors + tuple(name for name in ANCHORS if name in names)))
        for name in inspected_anchors:
            matches = names.get(name, [])
            if name in self.required_anchors and len(matches) != 1:
                self.issue('anchor_count', name, f'Expected exactly one named anchor; found {len(matches)}')
            anchors[name] = {'node_indices': matches, 'world_positions': []}
        default = self.doc.get('scene', 0)
        if scenes:
            si = self.reference(default, scenes, 'scene')
            roots = scenes[si].get('nodes', []) if si is not None else []
            roots = [i for i in roots if self.reference(i, nodes, 'scene.nodes') is not None]
        else:
            roots = [i for i in range(len(nodes)) if i not in parents]
            self.issue('no_scene', 'scenes', 'No scene; bounds use all parentless nodes', True)
        visited, world_points, instances, instance_triangles = set(), [], 0, 0
        per_mesh_triangles = {}
        for p in self.report['geometry']['primitives']:
            per_mesh_triangles[p['mesh']] = per_mesh_triangles.get(p['mesh'], 0)+p['triangles']

        def visit(i, parent, path, selected=True):
            nonlocal instances, instance_triangles
            if i in path:
                self.issue('node_cycle', f'nodes[{i}]', 'Cycle in node hierarchy')
                return
            if selected:
                visited.add(i)
            matrix = multiply(parent, matrices[i])
            name = nodes[i].get('name', '')
            if selected and name in anchors:
                anchors[name]['world_positions'].append(list(transform(matrix, (0, 0, 0))))
            mesh = nodes[i].get('mesh')
            if selected and isinstance(mesh, int) and 0 <= mesh < len(self.mesh_points):
                world_points.extend(transform(matrix, p) for p in self.mesh_points[mesh] if finite_vector(p, 3))
                instances += 1
                instance_triangles += per_mesh_triangles.get(mesh, 0)
            for child in children[i]:
                visit(child, matrix, path | {i}, selected)

        for root in roots:
            if root in parents:
                self.issue('scene_root_parent', 'scene.nodes', f'Root node {root} also has a parent')
            visit(root, IDENTITY, set())
        # Also detect cycles in disconnected, non-scene components.
        checked = set()
        def check_cycle(i, path):
            if i in path:
                self.issue('node_cycle', f'nodes[{i}]', 'Cycle in disconnected hierarchy')
                return
            if i in checked:
                return
            checked.add(i)
            for child in children[i]:
                check_cycle(child, path | {i})
        for i in range(len(nodes)):
            check_cycle(i, set())
        for name, entry in anchors.items():
            if name in self.required_anchors and entry['node_indices'] and not entry['world_positions']:
                self.issue('anchor_not_in_scene', name, 'Required anchor is not reachable in the default scene')
        self.report['scene'] = {'default_scene': default if scenes else None, 'root_nodes': roots,
                                 'reachable_nodes': len(visited), 'mesh_instances': instances,
                                 'instanced_triangle_count': instance_triangles,
                                 'bounds_space': 'default-scene world, base geometry, no animation/skin/morph deformation',
                                 'bounds': bounds(world_points), 'anchors': anchors}

    def run(self, manifest=None, anchors_at_origin=False):
        if self.read_container():
            self.read_views()
            self.read_accessors()
            self.geometry()
            self.materials_images()
            self.nodes()
            self.lights()
            if anchors_at_origin:
                self.anchor_origins()
            if manifest:
                self.compare_manifest(manifest)
            self.report['counts'] = {key: len(value) for key, value in self.tables.items()}
        self.report['ok'] = not self.report['errors']
        return self.report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('asset', nargs='?', type=Path,
                        default=Path(__file__).resolve().parents[1] / 'spawn-asset-master' / 'splice-01.glb')
    parser.add_argument('--report', type=Path, help='Optional JSON report output (asset is never modified)')
    parser.add_argument('--required-anchors', nargs='+', choices=ANCHORS, metavar='Anchor_IN',
                        help='Required socket names, separated by spaces. Default: all four; specify one for a standalone port.')
    parser.add_argument('--anchors-at-origin', action='store_true',
                        help='Require selected standalone socket positions to be within 1e-6 m of scene origin')
    parser.add_argument('--manifest', type=Path,
                        help='Verify main export against a Blender Z-up/glTF Y-up asset manifest')
    args = parser.parse_args()
    audit = Audit(args.asset, args.required_anchors)
    try:
        report = audit.run(args.manifest, args.anchors_at_origin)
    except (OSError, ValueError, TypeError, KeyError, IndexError, struct.error, RecursionError) as exc:
        audit.issue('audit_aborted', 'asset', f'{type(exc).__name__}: {exc}')
        report = audit.report
        report['ok'] = False
    report = json_safe(report)
    if args.report:
        if (args.report.resolve() == args.asset.resolve()
                or (args.report.exists() and args.asset.exists() and args.report.samefile(args.asset))):
            parser.error('--report must not overwrite the asset')
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2, allow_nan=False)+'\n')
    print(('PASS' if report['ok'] else 'FAIL')+' — '+str(args.asset))
    print('Scope: GLB integrity and declared green emissions; no visual-fidelity metric.')
    print('Required anchors:', ', '.join(report['requirements']['anchors']))
    print('File:', report.get('file_bytes'), 'bytes; chunks:', len(report['chunks']))
    print('Counts:', json.dumps(report.get('counts', {}), sort_keys=True))
    geo, scene, mats = report.get('geometry', {}), report.get('scene', {}), report.get('materials', {})
    print('Geometry:', geo.get('vertex_references', 0), 'vertex references;', geo.get('triangle_count', 0),
          'unique-mesh triangles;', scene.get('instanced_triangle_count', 0), 'scene-instance triangles')
    print('Scene world bounds:', json.dumps(scene.get('bounds')))
    print('Embedded images:', sum(x['embedded'] for x in report.get('images', [])), '/', len(report.get('images', [])),
          '; texture map bindings:', mats.get('map_binding_count', 0),
          '; emissive materials:', len(mats.get('emissive', [])), '; copper materials:', mats.get('copper_material_count', 0))
    print('Map slots:', json.dumps(mats.get('map_bindings_by_slot', {}), sort_keys=True))
    print('Punctual lights:', report.get('punctual_lights', {}).get('count', 0))
    for name, entry in scene.get('anchors', {}).items():
        print(name+':', json.dumps(entry))
    for category in ('errors', 'warnings'):
        print(f'{category.capitalize()}: {len(report[category])}')
        for issue in report[category][:40]:
            print(f"  [{issue['code']}] {issue['location']}: {issue['message']}")
        if len(report[category]) > 40:
            print('  Further findings retained in the JSON report.')
    if args.report:
        print('Report:', args.report)
    return 0 if report['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())

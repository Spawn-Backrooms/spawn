"""Build the additive GRAIN comparison geometry from preserved scene inputs.

All positions use glTF Y-up metres. This module never changes a source instance,
route, asset or material. Roof boxes come from the reviewed explicit recipe;
shared junctions mount on the authored sidewall normal, with one terminal per route.
The two renderers consume the same resulting dimensions and material policy.
"""
from copy import deepcopy
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ROOF_INSTANCES = {
    'upper-left-utility-13': 'risers',
    'upper-left-spine-14': 'risers',
    'upper-right-hall-11': 'canopy',
    'upper-right-hall-15': 'canopy',
}
MATERIALS = {
    'graphite': {'color': '#262d30', 'metalness': .46, 'roughness': .54},
    'canopy': {'color': '#3a4040', 'metalness': .19, 'roughness': .78},
    'mint': {'color': '#4CFFA9', 'unlit': True},
}
FIXTURE_POLICY = {
    'assetIds': ['grain', 'kit'],
    'materialNames': ['Practical_warm_amber', 'SPAWN_green_4CFFA9_practical'],
    'color': '#4CFFA9',
    'pointIntensityScale': .58,
}
FITTING_GEOMETRY = {
    'radialSegments': 8,
    'capEnds': True,
    'thetaStart': 0,
    'thetaLength': 2 * math.pi,
    'radialConvention': 'x=sin(theta),z=cos(theta)',
}


def vector(value, name, positive=False):
    if (not isinstance(value, list) or len(value) != 3
            or any(isinstance(v, bool) or not isinstance(v, (int, float))
                   or not math.isfinite(v) or (positive and v <= 0) for v in value)):
        raise ValueError(f'{name} must contain three finite coordinates')
    return value


def endpoint_plan(route):
    if route.get('kind') != 'work':
        return []
    points, attachments = route.get('points'), route.get('attachments')
    if not isinstance(points, list) or len(points) < 2 or not isinstance(attachments, list) or len(attachments) != 2:
        raise ValueError('A work fitting needs the existing two socket bindings')
    result = []
    for endpoint in (0, 1):
        point = vector(points[-1 if endpoint else 0], 'work endpoint')
        adjacent = vector(points[-2 if endpoint else 1], 'adjacent route point')
        attachment = attachments[endpoint]
        if not isinstance(attachment, dict) or not attachment.get('instanceId') or attachment.get('socket') not in ('in', 'out'):
            raise ValueError('A work fitting requires a named in/out socket')
        delta = [b - a for a, b in zip(point, adjacent)]
        span = math.hypot(*delta)
        if span < 1.2:
            raise ValueError('A work fitting needs at least 1.2 metres of incident route')
        radius = route.get('radius', .05)
        if isinstance(radius, bool) or not isinstance(radius, (int, float)) or not math.isfinite(radius) or radius <= 0:
            raise ValueError('A work fitting requires a positive finite route radius')
        radius = max(.12, min(.21, radius * 2.4))
        length = max(.65, radius * 4)
        result.append({
            'id': f"{attachment['instanceId']}-{attachment['socket']}",
            'attachment': deepcopy(attachment),
            'point': list(point),
            'outward': [component / span for component in delta],
            'radius': radius,
            'length': length,
            'segments': [
                {'name': 'recessed-connector', 'material': 'graphite',
                 'radiusTop': radius * .78, 'radiusBottom': radius,
                 'height': length, 'centerY': length * .35},
                {'name': 'mint-status-band', 'material': 'mint',
                 'radiusTop': radius * .84, 'radiusBottom': radius * .86,
                 'height': .085, 'centerY': length * .79},
            ],
        })
    return result


def build_art_composition(instances, routes, recipe_path=None):
    recipe = json.loads(Path(recipe_path or ROOT / 'art-silhouettes-r6.json').read_text())
    if recipe.get('format') != 'spawn-reference-art-silhouettes/v1' or recipe.get('revision') != 6:
        raise ValueError('Unsupported silhouette recipe')
    by_id = {instance['id']: instance for instance in instances}
    roofs = recipe.get('roofs', [])
    if len(roofs) != len(ROOF_INSTANCES) or {roof.get('instanceId') for roof in roofs} != set(ROOF_INSTANCES):
        raise ValueError('The silhouette recipe must retain the four selected roof instances')
    for roof in roofs:
        instance = by_id.get(roof['instanceId'])
        if not instance or roof.get('assetId') != 'kit' or instance['assetId'] != 'kit' or roof.get('node') != instance.get('node'):
            raise ValueError('A silhouette recipe may only attach to its selected authored kit root')
        if roof.get('treatment') != ROOF_INSTANCES[roof['instanceId']]:
            raise ValueError('The left riser and right canopy identities must remain distinct')
        boxes = roof.get('boxes')
        if not isinstance(boxes, list) or not boxes or len({box.get('name') for box in boxes}) != len(boxes):
            raise ValueError('Each roof needs uniquely named box primitives')
        for box in boxes:
            vector(box.get('position'), 'roof box position')
            vector(box.get('size'), 'roof box size', positive=True)
            if box.get('material') not in ('graphite', 'canopy'):
                raise ValueError('Roof additions must remain nonemissive authored metal')
    grouped = {}
    for route in routes:
        for fitting in endpoint_plan(route):
            instance_id = fitting['attachment']['instanceId']
            if instance_id not in by_id or by_id[instance_id]['assetId'] not in ('grain', 'kit'):
                raise ValueError('Work fitting socket must belong to a preserved authored instance')
            key = (instance_id, fitting['attachment']['socket'])
            if not isinstance(route.get('id'), str) or not route['id']:
                raise ValueError('Work fitting requires an identified incident route')
            grouped.setdefault(key, []).append((route['id'], fitting))
    fittings = []
    for (instance_id, socket), incident in sorted(grouped.items()):
        incident.sort(key=lambda item: item[0])
        first = incident[0][1]
        if len({rid for rid, _ in incident}) != len(incident) or any(
                math.dist(first['point'], endpoint['point']) > 1e-5 for _, endpoint in incident):
            raise ValueError('Incident work routes must be distinct and share the authored anchor')
        if len(incident) > 1:
            # These glTF IN/OUT nodes have identity rotation under their authored
            # roots; their sidewall normals are local -X/+X. Apply placement yaw.
            rotation = vector(by_id[instance_id]['rotation'], 'socket placement rotation')
            if rotation[0] != 0 or rotation[2] != 0:
                raise ValueError('Authored socket placement must be yaw-only')
            sign = -1 if socket == 'in' else 1
            yaw = rotation[1]
            radius = max(endpoint['radius'] for _, endpoint in incident) * 1.35
            branches = []
            for rid, endpoint in incident:
                r = endpoint['radius'] * .62
                branches.append({'routeId': rid, 'outward': list(endpoint['outward']), 'segments': [
                    {'name': 'branch-sleeve', 'material': 'graphite', 'radiusTop': r * .83,
                     'radiusBottom': r, 'height': .60, 'centerY': .30},
                    {'name': 'branch-status-band', 'material': 'mint', 'radiusTop': r * .92,
                     'radiusBottom': r * .95, 'height': .055, 'centerY': .49},
                ]})
            first.update(outward=[sign * math.cos(yaw), 0, -sign * math.sin(yaw)],
                         radius=radius, length=.24, branches=branches, segments=[
                {'name': 'junction-backplate', 'material': 'graphite', 'radiusTop': radius,
                 'radiusBottom': radius, 'height': .16, 'centerY': .04},
                {'name': 'junction-seat', 'material': 'graphite', 'radiusTop': radius * .76,
                 'radiusBottom': radius * .91, 'height': .20, 'centerY': .12},
            ])
        fittings.append(first)
    return {
        'format': 'spawn-reference-art/v1', 'revision': 6,
        'materials': deepcopy(MATERIALS),
        'fittingGeometry': deepcopy(FITTING_GEOMETRY),
        'roofs': deepcopy(roofs), 'fittings': fittings,
        'fixturePolicy': deepcopy(FIXTURE_POLICY),
    }


def box_mesh(size):
    """Six independent planar faces, with the same diagonal as BoxGeometry."""
    width, height, depth = size
    vertices, triangles = [], []
    # Face axis/sign layout matches the frozen Three.js box primitive.
    planes = [(2, 1, 0, -1, -1, depth, height, width),
              (2, 1, 0, 1, -1, depth, height, -width),
              (0, 2, 1, 1, 1, width, depth, height),
              (0, 2, 1, 1, -1, width, depth, -height),
              (0, 1, 2, 1, -1, width, height, depth),
              (0, 1, 2, -1, -1, width, height, -depth)]
    for u, v, w, usign, vsign, plane_width, plane_height, plane_depth in planes:
        start = len(vertices)
        for row in (0, 1):
            for col in (0, 1):
                point = [0., 0., 0.]
                point[u] = (col - .5) * plane_width * usign
                point[v] = (row - .5) * plane_height * vsign
                point[w] = plane_depth / 2
                vertices.append(point)
        triangles.extend([(start, start + 2, start + 1), (start + 2, start + 3, start + 1)])
    return vertices, triangles


def cylinder_mesh(segment, geometry):
    """Capped +Y cylinder with matching radial angle, triangles and side normals.

The geometry is authored here rather than using Blender's default Z-axis
primitive. Its local triangle positions match the browser CylinderGeometry;
separate cap vertices retain flat cap normals and smooth radial sides.
    """
    count = geometry['radialSegments']
    top, bottom, height = segment['radiusTop'], segment['radiusBottom'], segment['height']
    vertices, triangles, normals = [], [], []
    slope = (bottom - top) / height
    normal_length = math.hypot(1, slope)
    for radius, y in ((top, height / 2), (bottom, -height / 2)):
        for index in range(count + 1):
            angle = geometry['thetaStart'] + index / count * geometry['thetaLength']
            sine, cosine = math.sin(angle), math.cos(angle)
            vertices.append([radius * sine, y, radius * cosine])
            normals.append([sine / normal_length, slope / normal_length, cosine / normal_length])
    for index in range(count):
        triangles.extend([(index, count + 1 + index, index + 1),
                          (count + 1 + index, count + 2 + index, index + 1)])
    if geometry['capEnds']:
        for radius, sign in ((top, 1), (bottom, -1)):
            center = len(vertices)
            vertices.append([0, sign * height / 2, 0]); normals.append([0, sign, 0])
            for index in range(count + 1):
                angle = geometry['thetaStart'] + index / count * geometry['thetaLength']
                vertices.append([radius * math.sin(angle), sign * height / 2, radius * math.cos(angle)])
                normals.append([0, sign, 0])
            for index in range(count):
                edge = center + 1 + index
                triangles.append((edge, edge + 1, center) if sign == 1 else (edge + 1, edge, center))
    return vertices, triangles, normals


def quaternion_from_y(direction):
    """Three.js setFromUnitVectors(+Y, direction), in x/y/z/w order."""
    x, y, z = direction
    scalar = y + 1
    raw = [0, 0, 1, 0] if scalar < 2.220446049250313e-16 else [z, 0, -x, scalar]
    norm = math.hypot(*raw)
    return [component / norm for component in raw]

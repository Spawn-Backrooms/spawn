"""Rebuild a published section from its receipt and the linked geometry-only Blender library."""
import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from cuts import load, sha, room_contours
from drawing import drawing, order_strokes


def check_and_draw(room, source, receipt, output, placement):
    if not source.is_file() or sha(source) != placement['library_sha256']:
        raise ValueError(f'{room}: public proxy checksum differs from placement')
    if room != receipt['room'] or receipt['site'] != placement['site_id']:
        raise ValueError(f'{room}: site ID differs')
    basis = np.asarray(receipt['axis_basis']['axes_in_proxy_blender_world'])
    origin = np.asarray(receipt['axis_basis']['projected_front_left_bottom_origin'])
    geometry, cuts, triangles, bounds = room_contours(source, room, basis, origin,
        receipt['installed_scale_m_per_proxy_unit'], receipt['longitudinal_station_m'], receipt['plan_height_m'])
    target = list(receipt['dimensions_m'][k] for k in ('width','outer_depth','height'))
    if not np.allclose(bounds[0], 0, rtol=0, atol=.00035) or not np.allclose(bounds[1], target, rtol=0, atol=.00035):
        raise ValueError(f'{room}: installed envelope differs')
    if triangles != receipt['triangle_count'] or cuts != [receipt['cut_triangles'][k] for k in ('plan','longitudinal')]:
        raise ValueError(f'{room}: intersected triangles differ')
    result = order_strokes(drawing(receipt, geometry), receipt['svg_stroke_order_sha256']).encode()
    import hashlib
    if hashlib.sha256(result).hexdigest() != receipt['svg_sha256']:
        raise ValueError(f'{room}: newly computed drawing differs from published SVG')
    output.mkdir(parents=True, exist_ok=True)
    tmp = output/'section.svg.tmp'
    tmp.write_bytes(result)
    os.replace(tmp, output/'section.svg')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--public', type=Path, required=True, help='Directory containing placements.json and proxies/')
    p.add_argument('--receipts', type=Path, required=True, help='Directory containing ROOM/section.json files')
    p.add_argument('--output', type=Path, required=True)
    p.add_argument('--rooms', nargs='+', help='Exact room IDs. Defaults to all placement records.')
    args = p.parse_args(sys.argv[sys.argv.index('--')+1:])
    placements = {r['id']:r for r in load(args.public/'placements.json')['replacements']}
    for room in args.rooms or sorted(placements):
        if room not in placements:
            raise ValueError('Unknown room ID: ' + room)
        receipt = load(args.receipts/room/'section.json')
        check_and_draw(room, args.public/'proxies'/(room+'.blend'), receipt, args.output/room, placements[room])
        print('Verified and reproduced', room, receipt['svg_sha256'], flush=True)


if __name__ == '__main__':
    main()

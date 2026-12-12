#!/usr/bin/env python3
"""Rebuild the unmodified Tripo registrations in Three.js Y-up coordinates.

With the approved originals available locally:
  python3 scripts/constellation-placements.py --models DIRECTORY --check

DIRECTORY may contain <room>.glb or <room>/Tripo-model/<room>.glb.
Without the models, --check replays the saved optical and geometric survey controls.
The six measured hull frames predate this viewer. The published controls are needed
because the edited F01 collection origins differ from those of the original GLBs.
"""
import argparse
import csv
import hashlib
import itertools
import json
import math
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
REGISTER = ROOT / 'authoring/shells-f01'
DEFAULT = ROOT / 'web/constellation/placements.json'
BASELINE = '157da29cba07633a50347ab257922b6da6f66921'
BASELINE_REGISTER_SHA256 = 'aa8e317f266d2a74829bb70c4d8fe6189b69b6f55fc1ee3a621535b24f3bb59e'
I = [[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]]
TO_WEB = [[1,0,0,0],[0,0,1,0],[0,-1,0,0],[0,0,0,1]]
TO_BLENDER = [[1,0,0,0],[0,0,-1,0],[0,1,0,0],[0,0,0,1]]


def read(path):
    return json.loads(path.read_text())


def multiply(a, b):
    return [[sum(x*y for x,y in zip(row, col)) for col in zip(*b)] for row in a]


def apply(matrix, point, w=1):
    vec = [*point, w]
    return [sum(a*b for a,b in zip(row, vec)) for row in matrix[:3]]


def normalize(vec):
    length = math.sqrt(sum(x*x for x in vec))
    return [x/length for x in vec]


def rigid_scale(matrix):
    axes = list(zip(*[row[:3] for row in matrix[:3]]))
    dot = lambda a,b: sum(x*y for x,y in zip(a,b))
    scale = math.sqrt(dot(axes[0], axes[0]))
    for i,j in itertools.product(range(3),repeat=2):
        if abs(dot(axes[i],axes[j]) / scale**2 - (i==j)) > 2e-6:
            raise ValueError('Nonuniform scale or shear')
    a,b,c = axes
    det = dot(a, (b[1]*c[2]-b[2]*c[1], b[2]*c[0]-b[0]*c[2], b[0]*c[1]-b[1]*c[0]))
    if det <= 0 or max(abs(x-y) for x,y in zip(matrix[3],I[3])) > 1e-9:
        raise ValueError('Mirrored or non-affine placement')
    return scale


def rounded(values):
    return [round(x,10) or 0 for x in values]


def new_row(source, site, controls):
    # Blender subtracts a linked collection's offset before applying the placement.
    frame = [r.copy() for r in I]
    for i,v in enumerate(site['collection_offset']):
        frame[i][3] = -v
    frame = multiply(site['world_from_collection'], frame)
    web_frame = multiply(TO_WEB,frame)
    hull = controls.get('sourceToCollection', I)
    matrix = multiply(multiply(web_frame,hull),TO_BLENDER)
    scale = rigid_scale(matrix)
    landing = apply(web_frame,site['sill_in_collection'])
    reg = {'method':controls['case'],'landingWorld':rounded(landing)}
    if 'rawSillBlender' in controls:
        sill = apply(TO_WEB,controls['rawSillBlender'])
        physical = apply(matrix,sill)
        reg.update(rawEntranceLocal=rounded(sill),rawEntranceWorld=rounded(physical),
                   rawEntranceToLandingMetres=round(math.dist(landing, physical),7))
    # Camera directions are optical axes in the previously measured collection frame.
    direction = lambda v: rounded(normalize(apply(web_frame,v,0)))
    return {'id':source['room'],'site':source['site'],'campus':source['campus'],
            'sourceSha256':source['glb_sha256'],'sourceBytes':int(source['glb_bytes']),
            'matrix':rounded(itertools.chain.from_iterable(zip(*matrix))),
            'scale':round(scale,10),'frontDirection':direction(controls['frontCollection']),
            'cameraDirection':direction(controls['cameraCollection']),
            'registration':reg,'survey':controls}


def get_bounds(row, points):
    # These six real source vertices attain min/max world X, Y and Z, respectively.
    mat = [row['matrix'][i::4] for i in range(4)]
    ends = [apply(mat,p) for p in points]
    return {'min':rounded(ends[i][i] for i in range(3)),
            'max':rounded(ends[i+3][i] for i in range(3))}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--models',type=Path)
    parser.add_argument('--output',type=Path,default=DEFAULT)
    parser.add_argument('--controls',type=Path,help='Optional measured survey controls keyed by room ID.')
    parser.add_argument('--check',action='store_true')
    args=parser.parse_args()
    previous=read(args.output) if args.output.exists() else {'rooms':[]}
    prior={r['id']:r for r in previous['rooms']}
    controls=read(args.controls) if args.controls else {k:v['survey'] for k,v in prior.items()}
    source_register = REGISTER / 'placements.json'
    if hashlib.sha256(source_register.read_bytes()).hexdigest() != BASELINE_REGISTER_SHA256:
        raise ValueError('F01 placement register differs from the pinned 157da29 baseline')
    sites = {r['id']: r for r in read(source_register)['replacements']}
    with (REGISTER/'tripo-originals.csv').open(newline='') as handle:
        sources=list(csv.DictReader(handle))
    if len(sources)!=111 or len({s['site'] for s in sources})!=111 or {s['room'] for s in sources}!=set(sites) or set(sites)!=set(controls):
        raise ValueError('Unexpected roster or missing controls')
    rows=[]
    for s in sources:
        room=s['room']; site=sites[room]
        if s['site'] != site['site_id']:raise ValueError(room+' site mismatch')
        rows.append(new_row(s,site,controls[room]))
    if args.models:
        request=[]
        for row in rows:
            room=row['id']; path=args.models/(room+'.glb')
            if not path.is_file():path=args.models/room/'Tripo-model'/(room+'.glb')
            request.append({'file':str(path),'matrix':row['matrix'],'size':row['sourceBytes'],'sha256':row['sourceSha256']})
        helper=Path(__file__).with_name('constellation-original-bounds.mjs')
        result=subprocess.run(['node',str(helper)],input=json.dumps(request),text=True,stdout=subprocess.PIPE,check=True)
        bounds=json.loads(result.stdout)
    else:
        bounds=[{'bounds':prior[r['id']]['bounds'],'supportPoints':prior[r['id']]['supportPoints']} for r in rows]
    for row, measured in zip(rows,bounds,strict=True):
        row.update(measured)
        row['worldBounds']=get_bounds(row,row['supportPoints'])
        # The native optimizer independently checked donor bounds in Blender coordinates.
        lo,hi=row['survey']['donorBoundsBlender']
        expected=[apply(TO_WEB,v) for v in itertools.product(*zip(lo,hi))]
        err=max(abs(row['bounds'][key][i]-fn(p[i] for p in expected))
                for key,fn in [('min',min),('max',max)] for i in range(3))
        if err>0.0001:raise ValueError(row['id']+' GLB/Blender axis or origin mismatch')
    output={'schema':1,'baselineCommit':BASELINE,
            'coordinateSystem':'Right-handed glTF / Three.js Y up. World units are metres. matrix is column-major. Apply it to a parent of the original glTF scene, keeping its node transforms.',
            'directions':'World unit vectors point outward from the subject. cameraDirection estimates an approved portrait view; frontDirection is the native facade direction.',
            'boundsMethod':'bounds encloses original scene vertices including glTF node transforms. worldBounds is measured from every decoded POSITION. supportPoints stores the six source vertices that attain the placed extrema, in minX/minY/minZ/maxX/maxY/maxZ order.',
            'registrationNotes':{'direct':'The source and placed collection share their native coordinate frame. The published landing is a registration point; physical access is not certified.',
                 'registered-hull':'The original shell uses its measured rigid hull transform inside the F01 site. The published adapter and its landing may be separate from the original door.',
                 'unchanged-exterior-frame':'The published collection included edits within this coordinate frame. The original retains its native surfaces and entrances.',
                 'native-handedness':'The original retains its handedness, hull position and facade. The mirrored or remodeled portal from the published collection is absent. Its published landing can lie away from the original door.'},
            'rooms':rows}
    payload=json.dumps(output,ensure_ascii=False,indent=2,allow_nan=False)+'\n'
    if args.check:
        if args.output.read_text()!=payload:raise ValueError('Registry differs from measured replay')
    else:
        args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(payload)
    print(f'{len(rows)} original-model placements verified')

if __name__=='__main__':
    main()

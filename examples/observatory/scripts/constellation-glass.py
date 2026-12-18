"""Rebuild glazing from the native F01 facade survey. Uses the original close-view GLBs.
Run python3 scripts/constellation-glass.py PATH/TO/assets [--check] with a C++17 compiler and NumPy.
The table records hand-surveyed opening boundaries in the orthographic elevation, left / right /
head / sill. The depth pass registers each insert just behind its own exterior frame.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE/'constellation-assets'))
from build import read_glb, accessor

WEB = HERE.parent/'web'/'constellation'
W = 480
RATIO = 218 / W
TOP = int(156 / RATIO)
# Blank openings have no supported glass bay. Never glaze an entry slot.
OPENINGS = {
'CATGPT-00': [(12,97,93,136),(129,212,93,136)],
'The Backrooms': (34,156,61,140),
'INDEX-09': (107,180,81,139),
'CLIPS-00': (51,206,58,134),
'CHAR-67': (76,205,63,132),
'AL1C3-00': (55,199,66,137),
'LATCH-03': (56,208,54,132),
'ECHO-19': (56,108,58,138),
'RAVEL-12': [],
'VESPER-04': (52,199,62,138),
'MOTH-07': (58,199,59,134),
'RUSHES-03': (26,175,56,133),
'SPLICE-01': (27,182,75,138),
'BEATMAP-21': (42,185,76,135),
'GUTTER-07': (48,203,66,138),
'SALON-06': (13,174,62,135),
'RELIEF-04': (29,188,84,138),
'HALFROLL-11': (23,181,74,138),
'SIDECAR-08': (26,174,77,139),
'DERMIS-05': (23,180,78,139),
'GHOSTBOX-67': (18,181,80,139),
'NIB-09': (31,178,76,141),
'LIVERY-83': (20,173,76,139),
'TURNAROUND-12': (25,170,68,135),
'GRAIN-02': (19,184,56,135),
'NEEDLEDROP-18': (55,201,76,140),
'FOURTRACK-17': (49,203,55,136),
'FLYPOST-22': (52,202,49,132),
'HOTMIC-15': (28,187,79,140),
'BEND-19': (45,209,72,143),
'CURFEW-23': (44,208,71,137),
'EARWORM-20': (51,205,63,139),
'SPLITSHEET-24': (30,169,57,138),
'DOGEAR-13': (53,201,56,134),
'MARGIN-14': (49,208,53,132),
'ELSEWHERE-16': [],
'PETTY-25': (66,206,55,133),
'TOPLINE-30': (23,201,52,133),
'NIGHTWIRE-32': (47,178,68,132),
'FIELDNOTE-26': (58,205,83,132),
'COUNTERFOIL-29': [(23,90,45,131),(136,205,45,131)],
'LOTMARK-31': (57,209,61,133),
'ODDLIGHT-99': (20,179,78,140),
'KINLOOM-27': [(13,91,78,118),(137,201,53,75),(138,204,105,127)],
'SIEVE-50': (24,202,57,135),
'DOCKET-28': (18,172,71,140),
'SHOEBOX-36': (29,165,74,140),
'CARRY-34': [(40,157,63,141),(157,193,72,136)],
'KEDAI-35': (51,196,61,135),
'PARALLAX-37': (32,160,50,129),
'CROSSING-49': (27,167,61,135),
'CONTRARY-33': (18,182,73,140),
'CUTDECK-46': (56,203,61,135),
'LOOPBACK-69': (60,206,52,131),
'NIGHTJAR-48': [],
'GLOSS-47': (35,167,58,135),
'COINOP-40': (26,169,53,133),
'DICEWELL-38': (46,210,48,134),
'SCENESHOP-44': (41,177,54,129),
'CHIMERA-00': (28,168,55,138),
'BLINDSTAIR-42': [(32,102,79,118),(103,164,72,132)],
'WAYBILL-39': (30,176,57,138),
'SIDECANON-45': (15,100,63,125),
'TOUCHLINE-41': (23,176,52,136),
'DRAFTLOT-71': (48,209,45,130),
'TWENTY-43': (26,174,50,130),
'PINCH-52': (24,170,57,137),
'EMBER-51': (28,183,68,135),
'COVERS-53': (17,206,58,134),
'SIXTOP-56': (43,202,66,140),
'CRISPER-54': (47,205,66,138),
'DRUMHOUR-55': (52,213,73,142),
'LASTEGG-57': (51,205,68,137),
'DAYBREAK-58': (54,205,68,139),
'GROUNDLEVEL-68': (26,178,76,139),
'LANDING-62': (22,183,77,139),
'LAYOVER-59': (26,175,71,128),
'THIRDPLACE-61': (19,163,70,141),
'FALSEWALL-66': (23,168,55,136),
'RESERVE-64': (30,166,81,141),
'FLIGHTCASE-63': (16,178,48,132),
'CHALKMARK-65': (39,207,61,139),
'CHILANGO-60': [(40,91,55,141),(91,145,62,141),(145,188,73,126)],
'ROUNDBELL-75': (42,205,81,140),
'SIGHTLINE-73': (22,184,97,143),
'PRESSBOX-74': [(62,140,53,138),(62,140,1,45)],
'BLUEICE-72': (23,179,76,140),
'SPLITTIME-70': (28,170,76,139),
'RIGBAY-91': (20,174,60,144),
'SWITCHYARD-76': (25,166,57,137),
'BREADBOARD-78': (19,174,49,136),
'CALIPER-10': (18,176,58,139),
'KERF-82': (22,178,64,132),
'DYELOT-92': (25,174,38,138),
'THUMBPRINT-81': (23,171,50,135),
'MAGPIE-77': (31,170,56,136),
'CASTING-80': (67,203,43,130),
'PORTAGE-79': [],
'GRAFT-98': (30,170,55,139),
'TIEBREAK-97': (23,161,79,140),
'PARVALUE-94': (41,205,67,136),
'VARIANT-89': (30,169,48,137),
'BACKLABEL-84': (47,209,47,128),
'BOTTLECAP-85': (17,179,56,135),
'CURBSIDE-88': (45,207,59,138),
'PARCEL-90': (22,176,57,134),
'ODDWEEK-95': (23,166,48,135),
'NAMEPLATE-87': (53,195,60,139),
'BAROMETER-96': (42,190,56,138),
'SHELFTEST-93': (19,168,58,139),
'SNAGLIST-86': (42,209,79,137),
}

def raster(path, expected, front, exe):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest()!=expected:
        raise ValueError('Mesh digest changed: '+path.name)
    doc,blob = read_glb(data)
    primitive = doc['meshes'][0]['primitives'][0]
    vertices = accessor(doc,blob,primitive['attributes']['POSITION'])
    xyz = vertices + np.asarray(doc['nodes'][0].get('translation',[0,0,0]),'f')
    right = np.cross([0,1,0],front)
    points = np.stack(((xyz@right+.52)*W,(xyz[:,1]+.01)*W,xyz@front),1).astype('f')
    indices = accessor(doc,blob,primitive['indices']).astype('I')
    header = f'{W} {len(points)} {indices.size}\n'.encode()
    out = subprocess.run([exe], input=header+points.tobytes()+indices.tobytes(),
                         stdout=subprocess.PIPE,check=True)
    return np.frombuffer(out.stdout,'f').reshape(W,W)


def glazing(name, depth, bounds):
    x1,x2,top,bottom = bounds
    lo = TOP-round(bottom/RATIO)
    hi = TOP-round(top/RATIO)
    u1,u2 = round(x1/RATIO),round(x2/RATIO)
    # Sample upper and lower rails. Keep behind the lip and clip to the measured aperture.
    section = depth[max(0,lo-14):lo+3,u1:u2]
    crown = depth[hi-3:hi+14,u1:u2]
    rails = np.maximum(section.max(axis=0),crown.max(axis=0))
    if not np.any(rails>0):
        raise ValueError(name+' is missing its frame')
    median = np.median(rails[rails>0])
    inset = .023 if name in ('GRAIN-02','CATGPT-00','TIEBREAK-97','INDEX-09') else .017
    profile = []
    curved = name in ('CATGPT-00','INDEX-09','TIEBREAK-97','CARRY-34',
                      'LOOPBACK-69','CONTRARY-33','KINLOOM-27','PARALLAX-37')
    for u in np.linspace(u1,u2,33 if curved else 2):
        x = u/W-.52
        v = round(u)-u1
        z = median
        if curved:
            z = np.median(rails[max(0,v-6):v+7])
            if z <= 0:
                z = median
        if name in ('CATGPT-00','INDEX-09'):
            z = np.sqrt(max(0,.486**2-x*x))
        if name == 'ODDLIGHT-99':
            z = .307
        if name=='CATGPT-00':
            z = np.sqrt(max(0,.463**2-x*x))+inset
        sill, head = lo/W-.01, hi/W-.01
        if name == 'PRESSBOX-74' and top==1:
            head = .815
        profile.append([round(float(n),5) for n in [x,sill,head,z-inset]])
    return profile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('assets',type=Path)
    parser.add_argument('--check',action='store_true')
    args = parser.parse_args()
    rooms = json.loads((WEB/'placements.json').read_text())['rooms']
    meta = json.loads((args.assets/'rooms.json').read_text())
    assert set(OPENINGS)==set(m['id'] for m in rooms)
    result = {}
    with tempfile.TemporaryDirectory() as temp:
        exe = Path(temp)/'depth'
        subprocess.run(['c++','-std=c++17','-O2',HERE/'constellation-depth.cpp','-o',exe],check=True)
        for m in rooms:
            name = m['id']
            assert meta[name]['original_sha256']==m['sourceSha256']
            front = np.rint(np.array(m['frontDirection']) @
                            np.asarray(m['matrix']).reshape(4,4).T[:3,:3] / m['scale'])
            depth = raster(args.assets/'rooms'/(name+'.glb'),meta[name]['sha256'],front,exe)
            apertures = OPENINGS[name]
            if isinstance(apertures,tuple):
                apertures = [apertures]
            panes = [glazing(name,depth,b) for b in apertures]
            result[name] = dict(front=front.astype(int).tolist(), panes=panes)
    output = WEB/'glass.json'
    contents = json.dumps(dict(profile=['right','sill','head','front'],rooms=result),
                          separators=(',',':'))+'\n'
    if args.check:
        assert output.read_text()==contents
    else:
        output.write_text(contents)
    print(len(result),'facades reviewed,',sum(len(r['panes']) for r in result.values()),'panes')


if __name__=='__main__':
    main()

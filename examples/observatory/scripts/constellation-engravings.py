"""Compile F01 stone plaque seats and letter outlines. Requires NumPy, FontTools with Brotli,
Shapely 2.1+ and a C++17 compiler. Survey rectangles are top-left pixels in the full 480 by 480
facade projection. Each cut follows the exact registry ID, including its case and spacing.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

import numpy as np
from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from shapely import Polygon, orient_polygons

HERE = Path(__file__).resolve().parent
WEB = HERE.parent/'web'/'constellation'
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE/'constellation-assets'))
from build import accessor, read_glb


class Outlines(BasePen):
    def __init__(self, glyphs):
        super().__init__(glyphs)
        self.contours = []

    def _moveTo(self, p):
        self.contours.append([p])

    def _lineTo(self, p):
        self.contours[-1].append(p)

    def _qCurveToOne(self, p, end):
        start = np.array(self._getCurrentPoint())
        control = np.array(p)
        stop = np.array(end)
        # Quadratic deviation stays under approximately 1.5 font units.
        count = max(2, int(np.ceil(np.sqrt(np.linalg.norm(start-2*control+stop)/6))))
        for t in np.linspace(0, 1, count+1)[1:]:
            self._lineTo((1-t)**2*start+2*t*(1-t)*control+t*t*stop)


def letters(ids):
    font = TTFont(WEB/'fonts'/'inter.woff2')
    font = instantiateVariableFont(font, {'wght':610}, inplace=True)
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    out = {}
    for letter in sorted(set(''.join(ids))):
        glyph = glyphs[cmap[ord(letter)]]
        pen = Outlines(glyphs)
        glyph.draw(pen)
        polygons = [Polygon(c).buffer(0) for c in pen.contours]
        regions = Polygon()
        for contour in sorted(polygons, key=lambda p:-p.area):
            regions = regions.difference(contour) if regions.contains(contour) else regions.union(contour)
        regions = orient_polygons(regions.simplify(1.3))
        parts = []
        for piece in getattr(regions, 'geoms', [regions]):
            if piece.is_empty:
                continue
            parts.append([np.rint(np.array(ring.coords[:-1])).astype(int).tolist()
                          for ring in [piece.exterior, *piece.interiors]])
        out[letter] = {'advance':round(glyph.width), 'shapes':parts}
    return {'cap':font['OS/2'].sCapHeight,'glyphs':out}


def depth(model, node, rect, front, exe):
    doc, blob = model
    mesh = doc['meshes'][node['mesh']]['primitives'][0]
    pos = accessor(doc,blob,mesh['attributes']['POSITION']) + np.array(node.get('translation',[0]*3),'f')
    tri = accessor(doc,blob,mesh['indices']).astype('I')
    l,t,r,b,_ = rect
    right = np.cross([0,1,0],front)
    points = np.column_stack((((pos@right+.52)*480-l)*205/(r-l),
                              ((.99-pos[:,1])*480-t)*65/(b-t),pos@front)).astype('f')
    raw = subprocess.run([exe],input=f'205 {len(pos)} {tri.size}\n'.encode()+points.tobytes()+tri.tobytes(),
                         stdout=subprocess.PIPE,check=True)
    return np.frombuffer(raw.stdout,'f').reshape(205,205)[:65]


def fit(room, rect, front, close, low, original):
    l,t,r,b,kind = rect
    width, height = (r-l)/480, (b-t)/480
    x, y = (l+r)/960-.52, .99-(t+b)/960
    # Measure horizontal and vertical gradients in the middle of the nameplate.
    def slope(a, span):
        size = a.shape[1]
        left, right = size//5, size*4//5
        return np.median((a[:,right]-a[:,left]) * size / (span*(right-left)))
    sx, sy = slope(close,width), slope(close.T,-height)
    if abs(sx)<.025:
        sx=0.
    if abs(sy)<.045:
        sy=0.
    assert abs(sx)<5 and abs(sy)<1, room['id']
    def offset(a):
        ny,nx = a.shape
        v,u = np.mgrid[:ny,:nx]
        return a-sx*width*((u+.5)/nx-.5)-sy*height*(.5-(v+.5)/ny)
    planes = [offset(d) for d in (close,low,original)]
    assert min((a>-.5).mean() for a in (close,original))>.95, room['id']
    depth = max(a.max() for a in planes)
    backing = min(np.median(a) for a in planes)
    # Keep the engraved floor clear of all three measured surfaces, including the overview.
    norm = np.sqrt(1+sx*sx+sy*sy)
    scale = room['scale']
    cut = min(.0075/scale,.025*height)
    face = depth+norm*(cut+.003/scale)
    thickness = max((face-backing)/norm+.004/scale, .024/scale)
    mm = 1000*scale/norm
    if (depth-np.median(planes[0]))*mm>42 or thickness*scale>.07:
        print(room['id'], 'peak / median offset (mm)',*[round((a.max()-np.median(planes[0]))*mm,1)
                                                  for a in planes], 'thickness',round(thickness*scale,3))
    return dict(seat=kind, front=front, center=[x,y,face], slope=[sx,sy],
                width=width*np.hypot(1,sx), height=height*np.hypot(1,sy),
                cut=cut, thickness=thickness)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('assets', type=Path)
    parser.add_argument('master_depth', type=Path)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    read = lambda p: json.loads(p.read_text())
    registry = read(WEB/'registry.json')['rooms']
    placements = read(WEB/'placements.json')['rooms']
    ids = [m['id'] for m in placements]
    survey = read(WEB/'engraving-survey.json')
    glass = read(WEB/'glass.json')['rooms']
    master = read(args.master_depth)
    rooms = read(args.assets/'rooms.json')
    assert set(ids)==set(survey)==set(master)==set(r['id'] for r in registry)
    out = dict(font=letters(ids),rooms={})
    low = read_glb((WEB/'overview-geometry.glb').read_bytes())
    nodes = {node['name']:node for node in low[0]['nodes']}
    with tempfile.TemporaryDirectory() as temp:
        exe = Path(temp)/'depth'
        subprocess.run(['c++','-std=c++17','-O2',HERE/'constellation-depth.cpp','-o',exe],check=True)
        for room in placements:
            name = room['id']
            front,rect = glass[name]['front'],survey[name]
            raw = (args.assets/'rooms'/(name+'.glb')).read_bytes()
            assert rooms[name]['original_sha256']==room['sourceSha256']
            assert hashlib.sha256(raw).hexdigest()==rooms[name]['sha256']
            model = read_glb(raw)
            close = depth(model,model[0]['nodes'][0],rect,front,exe)
            reduced = depth(low,nodes[name],rect,front,exe)
            result = fit(room,rect,front,close,reduced,np.asarray(master[name]).reshape(13,41))
            out['rooms'][name] = {k:np.round(np.asarray(v,dtype=float),8).tolist() if k not in ('seat','front') else v
                                  for k,v in result.items()}
    path = WEB/'engravings.json'
    content = json.dumps(out, separators=(',',':'),allow_nan=False)+'\n'
    if args.check:
        assert path.read_text()==content
    else:
        path.write_text(content)
    print(len(ids),'facades,',len(out['font']['glyphs']),'glyphs')


if __name__=='__main__':
    main()

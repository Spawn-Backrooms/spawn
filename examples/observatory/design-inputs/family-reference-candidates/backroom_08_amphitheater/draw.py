"""Generate hardware-independent, editable SVG review plates from model.py."""
import math
from pathlib import Path
from html import escape
from model import SHAPES,MAT
out=Path(__file__).parent/'views'
out.mkdir(exist_ok=True)
def norm(v):
    d=math.sqrt(sum(x*x for x in v)); return tuple(x/d for x in v)
def dot(v,w): return sum(x*y for x,y in zip(v,w))
def cross(v,w): return v[1]*w[2]-v[2]*w[1],v[2]*w[0]-v[0]*w[2],v[0]*w[1]-v[1]*w[0]
def rgb(color,shade): return '#'+''.join(f'{max(0,min(255,round(int(color[i:i+2],16)*shade))):02x}' for i in (1,3,5))
def draw(key, title, subtitle, eye, groups=None, labels=(), dimensions=(), focus=()):
    view=norm(eye)
    u=norm(cross((0,0,1) if abs(view[2])<.999 else (0,1,0),view))
    v=norm(cross(view,u))
    geo=[(n,p,f,m,g) for n,p,f,m,g in SHAPES if (groups is None or g in groups) and (not focus or n.startswith(focus))]
    raw=[(dot(p,u),dot(p,v)) for _,ps,_,_,_ in geo for p in ps]
    x0,x1=min(p[0] for p in raw),max(p[0] for p in raw); y0,y1=min(p[1] for p in raw),max(p[1] for p in raw)
    sc=min(690/max(1,x1-x0),465/max(1,y1-y0))
    def proj(p):
        return (520+(dot(p,u)-(x0+x1)/2)*sc,350-(dot(p,v)-(y0+y1)/2)*sc)
    def pts(pp):return ' '.join(f'{x:.2f},{y:.2f}' for x,y in pp)
    s=['<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="660" viewBox="0 0 1040 660">',
       '<title>'+escape(title)+'</title><desc>'+escape(subtitle)+'</desc>',
       '<rect width="1040" height="660" fill="#141d1a"/><rect x="24" y="24" width="992" height="612" rx="5" fill="none" stroke="#43524a"/>',
       '<g font-family="DejaVu Sans, sans-serif" fill="#e5ddd0">',
       '<path d="M 45,47h18v4H45z" fill="#4cffa9"/>',
       '<text x="76" y="54" font-size="13" letter-spacing="3">SPAWN OBSERVATORY / FAMILY 08 / REPLACEMENT SCHEMATIC</text>',
       f'<text x="44" y="88" font-size="26" font-weight="bold">{escape(title)}</text>',
       f'<text x="45" y="112" font-size="12" fill="#a2b3a8">{escape(subtitle)}</text>',
       '<path d="M44 128 H996 M44 604 H996" stroke="#43524a"/>']
    chunks=[]
    sun=norm((-.46,-.60,.95))
    for name, ps, fs, mat, group in geo:
        for f in fs:
            vs=[ps[i] for i in f]
            e=[tuple(q-p for q,p in zip(vs[j],vs[0])) for j in (1,2)]
            n=cross(*e)
            if abs(dot(n,n))<1e-14: continue
            n=norm(n)
            d=dot(n,view)
            if d<1e-8: continue
            depth=sum(dot(p,view) for p in vs)/len(vs) - (100 if name in {'Foundation','Inset_work_floor','Center_aisle'} else 0) + {'Foundation':-2,'Inset_work_floor':-1}.get(name,0)
            shade=1 if mat=='green' else .78+max(0,dot(n,sun))*.28
            chunks.append((depth,proj,vs,rgb(MAT[mat],shade),name))
    for _,_,vs,col,name in sorted(chunks,key=lambda a:a[0]):
        s.append(f'<polygon points="{pts(map(proj,vs))}" fill="{col}" stroke="{col}" stroke-width=".45" data-part="{escape(name)}"/>')
    for p,txt,x,y in labels:
        a,b=proj(p); side=1 if x<520 else -1; tip=x+side*13
        s += [f'<path d="M{a:.1f} {b:.1f} L{tip} {y+4} H{x}" fill="none" stroke="#9baea1" stroke-width="1" opacity=".8"/>',
              f'<circle cx="{a:.1f}" cy="{b:.1f}" r="3" fill="#4cffa9"/>',
              f'<text x="{x}" y="{y}" fill="#e7e2d7" paint-order="stroke" stroke="#192522" stroke-width="3" font-size="12" text-anchor="{"end" if x>520 else "start"}">{escape(txt)}</text>']
    for a,b,label,off in dimensions:
        x,y=proj(a); X,Y=proj(b)
        dx,dy=off
        tx,ty=(x+X)/2+dx,(y+Y)/2+dy
        s.append(f'<path d="M{x:.1f} {y:.1f} l{dx} {dy} M{X:.1f} {Y:.1f} l{dx} {dy} M{x+dx:.1f} {y+dy:.1f} L{X+dx:.1f} {Y+dy:.1f}" fill="none" stroke="#4cffa9" stroke-width="1.1"/>')
        s += [f'<circle fill="#4cffa9" cx="{x+dx:.1f}" cy="{y+dy:.1f}" r="2"/>', f'<circle fill="#4cffa9" cx="{X+dx:.1f}" cy="{Y+dy:.1f}" r="2"/>',
              f'<text x="{tx:.1f}" y="{ty-5:.1f}" text-anchor="middle" fill="#4cffa9" paint-order="stroke" stroke="#192522" stroke-width="4" font-size="13">{label}</text>']
    s.append('<text x="45" y="623" font-size="11" letter-spacing="1" fill="#a2b3a8">METRES · W × H × D · CONCEPT GEOMETRY, NOT AN ENGINEERING DRAWING</text>')
    s.append('</g></svg>')
    (out/(key+'.svg')).write_text('\n'.join(s)+'\n')
w=((-4.4,-3.8,0),(4.4,-3.8,0),'8.80 m W',(0,16))
h=((4.4,-3.8,0),(4.4,-3.8,5.4),'5.40 m H',(35,0))
d=((4.4,-3.8,0),(4.4,3.8,0),'7.60 m D',(0,17))
ext={'structure','roof','shell','interior'}
draw('01-front','Front elevation','Entry axis between opposing argument and hearing desks.',(0,-1,0),ext,dimensions=(w,h))
draw('02-rear','Rear elevation','Concrete posterior and continuous copper roof return.',(0,1,0),ext,dimensions=(((-4.4,3.8,0),(4.4,3.8,0),'8.80 m W',(0,16)),h))
draw('03-side','East elevation','Recessed glazing and service bays beneath the sloped wing.',(1,0,0),ext,dimensions=(d,h))
draw('04-top','Roof plan','Sloped side wings and compressed crown frame the open assembly bowl.',(0,0,1),ext,dimensions=(((-4.4,-3.8,0),(4.4,-3.8,0),'8.80 m W',(0,23)),((4.4,-3.8,0),(4.4,3.8,0),'7.60 m D',(20,0))))
draw('05-isometric','Axonometric elevation','Paired sloped canopies define a low, open deliberation bowl.',(7,-9,7),ext,dimensions=(w,d,h))
draw('06-occupied-cutaway','Occupied cutaway','Roof and glazing omitted. The seating bowl centers on the shared lectern; its two workfaces remain separate.',(2,-9,11),{'structure','interior','people'},
     labels=(((-1.54,.81,1.55),'01 / Assumptions + replies',48,189),
             ((-2.88,2.47,1.3),'02 / Minority evidence',48,162),
             ((0,.99,1.24),'03 / Moderator lectern',48,246),
             ((-.70,-2.0,.73),'04 / Tiered audience',48,489),
             ((3.04,1.85,1.25),'05 / Screened opt-in intake',985,184),
             ((1.58,.81,1.52),'06 / Participant + vote records',985,245),
             ((2.75,2.63,1.19),'07 / Ruling + precedent archive',985,155),
             ((0,-1.70,.398),'08 / Central aisle',985,489)),
     dimensions=(w,d))
draw('07-workfaces','Workbench detail','Three distinct evidence surfaces on the left; screened intake, vote and precedent on the right.',(0,-10,9),{'interior'},
     labels=(((-1.83,.81,1.52),'Assumptions',58,199),((-1.11,.81,1.52),'Replies',58,275),
             ((-2.88,2.47,2.11),'Acceptable test',58,154),((-2.89,2.47,1.29),'Minority position',58,341),
             ((1.15,.81,1.52),'Participant record',980,302),((2.03,.81,1.52),'Vote record',980,250),
             ((3.04,1.85,1.25),'Opt-in case card',980,205),((2.74,2.56,1.2),'Precedent drawers',980,158)),
     focus=('Disagreement','Assumptions','Replies','Acceptable','Minority','Hearing_controls','Separate','Restricted','Opt_in','Case_card','Ruling','Precedent'))
draw('08-service-section','Envelope and service detail','Recessed glazing, matte copper return and slim mint wayfinding; retained service route sits behind the bowl.',(7,-9,6),{'structure','roof','interior','shell'},
     labels=(((3.86,2.33,2.17),'Recessed glazing',982,265),((3.35,2.75,3.87),'Copper reveal',982,197),
             ((2.99,-.60,4.86),'Mint practical',50,162),((4.02,1.33,1.95),'Concrete bearing',982,342),
             ((-3.18,2.79,1.31),'Service access',50,338)),
     focus=('Right_','Roof_crown','Crown_','Resources','Foundation'))

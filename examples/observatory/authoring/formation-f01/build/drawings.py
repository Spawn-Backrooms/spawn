"""Draw dimensioned F01 layout plates from the measured ledger and original registered asset bounds."""
from pathlib import Path
from itertools import product
from PIL import Image, ImageDraw, ImageFont
from functools import lru_cache
import numpy as np,json,sys,math
here=Path(__file__).resolve().parent;root=here.parent
def read(path):return json.loads(path.read_text())
data=read(root/'layout/formation.json')
old=read(root/'checks/registered-placement-bounds.json')['placements']
context=read(here/'context.json')
roomlib=read(here/'rooms.json')
roomlib.update(read(here/'grain.json'))
bg='#0A1820';ink='#ECF0E8';pale='#9FB6BB';blue='#617A84';green='#4CFFA9';warm='#E2AD78';line='#28404A'
scale=2
@lru_cache(None)
def font(size,style):
    f=('/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf' if style=='mono' else '/usr/share/fonts/truetype/open-sans/OpenSans-'+style+'.ttf')
    return ImageFont.truetype(f,size*scale)
def s(v):return tuple(round(i*scale) for i in v)
def letters(x,y,t,size,color=ink,style='Regular',align='lm'):
    draw.text(s((x,y)),str(t),font=font(size,style),fill=color,anchor=align)
def stroke(points,color=line,width=1):
    draw.line([s(i) for i in points],fill=color,width=max(1,round(width*scale)),joint='curve')
def poly(points,fill,outline=None,width=1):
    draw.polygon([s(i) for i in points],fill=fill)
    if outline:stroke(list(points)+[points[0]],outline,width)
def dot(x,y,r,fill,outline=None,width=1):
    draw.ellipse(s((x-r,y-r,x+r,y+r)),fill,outline,width*scale)
def hull(points):
    def cross(o,a,b):
        return (a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0])
    def chain(points):
        a=[]
        for q in points:
            while len(a)>1 and cross(a[-2],a[-1],q)<=1.e-5:a.pop()
            a.append(q)
        return a[:-1]
    q=sorted(set(tuple(i) for i in points))
    return chain(q)+chain(q[::-1])
def corners(box):return np.array(list(product(*zip(*box))))
def number(x,y,n):
    dot(x,y,20,bg,green,2)
    letters(x,y-.5,f'{n:02d}',17,ink,'Bold','mm')
def diagram(axis,out,small=False):
    global draw
    im=Image.new('RGB',s((1840,1270)),bg);draw=ImageDraw.Draw(im)
    plan=axis==1
    letters(64,51,'SPAWN   /   OBSERVATORY',20,green,'Bold')
    letters(64,110,'Campus plan' if plan else 'South elevation',53,ink,'Semibold')
    letters(1162,52,'F01    /    01' if plan else 'F01    /    02',19,pale,'mono','rm')
    letters(1162,108,('X  /  Y     •     +Y UP' if plan else 'X  /  Z     •     +Z UP')+'      /      METRES',17,ink,'mono','rm')
    stroke([(64,162),(1777,162)]);stroke([(1206,44),(1206,1216)])
    letters(1250,51,'PROPOSED FORMATION',17,green,'Bold')
    letters(1250,106,'11 campuses',36,ink,'Semibold')
    letters(1774,108,'111 rooms',21,pale,'Regular','rm')
    sc=4.23;cx,cy=610,(667 if plan else 645);y0=51 if plan else 3
    def project(coord):
        return (cx+coord[0]*sc,cy-(coord[axis]-y0)*sc)
    def footprint(cloud):
        return hull([project(i) for i in cloud])
    top,bottom=(160,-60) if plan else (80,-80)
    for i in range(-120,121,20):
        x=project([i,0,0])[0]
        stroke([(x,project([0,top,top])[1]),(x,project([0,bottom,bottom])[1])],line if i==0 else '#162E38',1.4 if i==0 else .7)
        if i%40==0:letters(x,project([0,bottom,bottom])[1]+20,str(i),14,blue,'mono','mm')
    for i in range(bottom,top+1,20):
        y=project([0,i,i])[1]
        stroke([(cx-sc*120,y),(cx+sc*120,y)],'#3A5258' if i==0 else '#162E38',1.2 if i==0 else .7)
        letters(cx-sc*120-12,y,str(i),14,blue,'mono','rm')
    for route in context['routes']:
        stroke([project(p) for p in route['points']],'#347D70' if route['kind']=='work' else '#8E694B',1.65)
    for link in read(here/'coupler-sites.json')['connections']:
        stroke([project(q) for q in link['points']], '#ACA2DA',2.5)
    for k,v in old.items():
        a=[v['min_xyz'],v['max_xyz']]
        coords=footprint([[x,y,0] for x,y in v['footprint_xy']]) if plan else footprint(corners(a))
        if len(coords)>2:poly(coords,'#233943','#7B9399',.9)
    for c in data['campuses']:
        P=np.array(c['center']);rot=np.array([c['right'],-np.array(c['front']),c['up']])
        core=footprint(corners(c['core_bounds'])@rot+P)
        poly(core,'#386552',green,1.7)

        for r in sorted(c['rooms'],key=lambda r:r['center'][2] if plan else -r['center'][1]):
            m=roomlib[r['id']];M=np.array(r['matrix'])
            cells=footprint(corners([m['lo'],m['hi']])@M[:3,:3].T+M[:3,3])
            if r['status']=='Retained':
                poly(cells,'#674F39',warm,2)
                rx,ry=project(r['center']);gx,gy=(rx+54,ry-33) if plan else (rx+50,ry-51)
                stroke([(rx,ry),(gx-13,gy)],warm,1.2)
                letters(gx,gy,'GRAIN',15,warm,'Bold')
            else:
                poly(cells,'#143E39','#91E5BA',1.2)
                x,y=project(r['door']);dot(x,y,2,green)
        if plan:
            dx,dy,_=c['front']
            x,y=project(P);stroke([(x,y),(x+dx*29*sc/1.45,y-dy*29*sc/1.45)],'#D9F6DE',1.3)
    if plan:
        shifts=[(113,15),(-103,-56),(-87,-50),(90,-55),(-47,-116),(84,-86),(-85,-70),(-98,-50),(-3,-90),(93,49),(101,64)]
    else:
        shifts=[(-63,-89),(-68,92),(-144,137),(129,-49),(-43,-88),(86,-48),(-82,39),(-54,86),(-5,87),(31,91),(-135,24)]
    for c,(dx,dy) in zip(data['campuses'],shifts):
        x,y=project(c['center'])
        stroke([(x,y),(x+dx,y+dy)],bg,4);stroke([(x,y),(x+dx,y+dy)],green,1.55)
        dot(x,y,4.3,green,bg);number(x+dx,y+dy,c['number'])
    if not plan:
        letters(66,227,'VIEW FROM  −Y',16,green,'mono')
        letters(1160,227,'The height of each marker is offset from its core. Read the dot against the grid.',18,pale,'Regular','rm')
        letters(65,1085,'Backrooms can overlap in projection. Check the plan and the XYZ coordinates before moving a site.',19,pale)
    for i,c in enumerate(data['campuses']):
        y=207+i*90
        number(1271,y+1,c['number'])
        letters(1314,y-8,c['name'],22,ink,'Semibold')
        letters(1314,y+22,c['landmark'],18,pale)
        letters(1775,y+1,'%02d'%len(c['rooms']),22,green,'mono','rm')
        stroke([(1250,y+48),(1776,y+48)],line,.8)
    stroke([(64,1181),(1161,1181)])
    for x,clr,title in [(65,'#91E5BA','Room bounds'),(242,'#849DA2','Existing assets'),(423,warm,'GRAIN'),(531,'#48A994','Work'),(642,'#B4865C','Economy'),(785,'#ACA2DA','Service tie')]:
        stroke([(x,1214),(x+26,1214)],clr,3);letters(x+37,1214,title,16,ink)
    x=1063
    stroke([(x,1219),(x+20*sc,1219)],ink,2)
    for v in (0,10,20):stroke([(x+v*sc,1213),(x+v*sc,1223)],ink,1)
    letters(x+10*sc,1201,'20 m',14,pale,'mono','mm')
    letters(1250,1215,'Routes and service ties do not establish walkable paths.',16,pale)
    im=im.resize((1840,1270) if small else (2760,1905),Image.Resampling.LANCZOS)
    if small:im=im.resize((1104,762),Image.Resampling.LANCZOS)
    im.save(out)
if __name__=='__main__':
    for axis,name in ((1,'plan'),(2,'elevation')):
        small='--preview' in sys.argv
        diagram(axis,(Path.cwd() if small else root/'layout')/(name+'.png'),small)

"""Compose the measured access review from evaluated world sections and independent arrival measurements."""
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import simpleSplit
import math,json
root=Path(__file__).resolve().parent.parent
read=lambda f:json.loads((root/'checks'/f).read_text())
d=read('entrance-sections.json');sectors=d['records']
site=read('door-approaches.json')
assert d['world_sha256']==site['world_sha256']
logs={q['room']:q for q in site['records']}
for a,b in [('M','dejavu/DejaVuSansMono'),('R','open-sans/OpenSans-Regular'),('B','open-sans/OpenSans-Semibold')]:
    pdfmetrics.registerFont(TTFont(a,'/usr/share/fonts/truetype/'+b+'.ttf'))
notes={
 'COVERS-53':('Food & kitchens','The modeled approach meets the galley end pier and side liner before reaching the leaf. All 15 body probes hit original room geometry.','Review the public entrance against the approved view. Resolve the liner and pier together, then recheck the full approach with the chosen player dimensions.'),
 'ODDLIGHT-99':('Research & public life','An angled interior liner sits across the proposed approach. Its position changes across the width of the door. All 15 body probes hit the panel.','Check whether this leaf can serve as a public entrance. Resolve the liner or nominate another arrival, then verify clearance through the open door.'),
 'PARALLAX-37':('Learning & reflection','The original projecting base rises 0.191 m above the sampled sill at the first three tread samples. The pad covers the remaining 15 samples.','Review the sill and pad levels together. Preserve the exterior profile and test the transition against the permitted step height before accepting movement.'),
 'GRAIN-02':('Film & visual art','The retained doorstep covers the three innermost samples. There is no new landing here. No qualifying tread was measured at the other 15 samples.','Preserve the registered transform and four ports. Decide how the arrival should meet this sill, then test the connection and the return journey.')}
W,H=1270,1010
p=Canvas(str(root/'team/Entrance-review.pdf'),pagesize=(W,H),pageCompression=1)
p.setTitle('Entrance exceptions   /   Observatory F01');p.setAuthor('SPAWN Observatory')
bg='#0A191F';paper='#F1F2E9';text='#E1EEEB';m='#A3B5B6';mint='#4CFFA9';dim='#264049';issue='#FFB773';body='#72898E';support='#4ACAB6'
def t(x,y,s,size=17,style='R',c=text,a='l'):
    p.setFont(style,size);p.setFillColor(HexColor(c))
    {'l':p.drawString,'r':p.drawRightString,'m':p.drawCentredString}[a](x,H-y,s)
def lines(x,y,txt,w):
    ss=simpleSplit(txt,'R',18,w);assert len(ss)<=4
    for i,s in enumerate(ss):t(x,y+25*i,s,18)
def ln(x1,y1,x2,y2,c=dim,w=1):
    p.setLineWidth(w);p.setStrokeColor(HexColor(c));p.line(x1,H-y1,x2,H-y2)
def rect(x,y,w,h,c):
    p.setFillColor(HexColor(c));p.rect(x,H-y-h,w,h,stroke=0,fill=1)
def point(x,y,c):
    p.setStrokeColor(HexColor(bg));p.setLineWidth(1.3);p.setFillColor(HexColor(c))
    p.circle(x,H-y,4.5,fill=1,stroke=1)
def chart(X,Y,kind,sects,log):
    side=483;f=side/3
    top=kind=='plan'
    label='PLAN    /    1.05 m above sill' if top else 'SECTION    /    Through door center'
    t(X,Y-29,label,18,'B',paper)
    ox,oy=((-1.5,-.7) if top else (-.7,-2.48))
    def pt(a,b):return (X+(a-ox)*f,Y+((b if top else -b)-oy)*f)
    p.saveState()
    q=p.beginPath();q.rect(X,H-Y-side,side,side);p.clipPath(q,stroke=0)
    rect(X,Y,side,side,'#0C2027')
    x,y=pt(-.3,0) if top else pt(0,1.72)
    rect(x,y,(.60 if top else 1.80)*f,(1.80 if top else 1.72)*f,'#163639')
    for j in range(-6,11):
        xp,yp=pt(j*.25,j*.25)
        for a,b,c,e in ((xp,Y,xp,Y+side),(X,yp,X+side,yp)):
            ln(a,b,c,e,'#35515B' if j==0 else '#1C343D',1.3 if j==0 else .65)
    colors={'other':(body,.95),'support':(support,1.55),'leaf':(paper,1.7),'conflict':(issue,2.2)}
    for role,(co,width) in colors.items():
        q=p.beginPath()
        for idx,x0,y0,x1,y1 in sects[kind]:
            if sects['objects'][idx][1]!=role:continue
            x0,y0=pt(x0,y0);x1,y1=pt(x1,y1)
            q.moveTo(x0,H-y0);q.lineTo(x1,H-y1)
        p.setLineWidth(width);p.setStrokeColor(HexColor(co));p.drawPath(q,stroke=1)
    for sample in ([-.28,0,.28] if top else [.13,.48,1.05,1.42,1.72]):
        a=sample if top else 0;b=1.05 if top else sample
        hit=next((v for v in log['blocked_rays'] if abs(v['offset_m'][0]-a)<.001 and abs(v['offset_m'][1]-b)<.001),None)
        d=hit['depth_from_door_m'] if hit else .07
        start=pt(a,1.8) if top else pt(1.8,b);end=pt(a,d) if top else pt(d,b)
        p.setDash(4,4);ln(*start,*end,mint,1.2);p.setDash()
        if hit:point(*end,issue)
    if not top:
       for fwd in (.08,.3,.6,1.,1.50,1.78):
           check=next((q for q in log['unsuitable_surface_samples'] if q['offset']==[0,fwd]),None)
           if check is None:point(*pt(fwd,0),mint)
           elif check['height_relative_m'] is not None:point(*pt(fwd,check['height_relative_m']),issue)
           else:
               x,y=pt(fwd,0)
               ln(x-4,y-4,x+4,y+4,issue,1.8);ln(x-4,y+4,x+4,y-4,issue,1.8)
    p.restoreState()
    for n in range(-3,6):
        x,y=pt(n*.5,n*.5);v='%g'%(n*.5)
        if X-1<=x<=X+side+1:t(x,Y+side+20,v,12,'M',m,'m')
        if Y<=y<=Y+side:t(X-10,y+4,v,12,'M',m,'r')
    t(X+side*.5,Y+side+44,'Across the door  /  m' if top else 'Outward from the leaf  /  m',14,'R',m,'m')
    p.saveState();p.translate(X-56,H-Y-side*.5);p.rotate(90)
    t(0,H,'Outward from the leaf  /  m' if top else 'Height above sill  /  m',14,'R',m,'m');p.restoreState()
for i,(rid,(campus,condition,action)) in enumerate(notes.items(),1):
    data=sectors[rid];log=logs[rid];p.bookmarkPage(rid);p.addOutlineEntry(rid,rid)
    rect(0,0,W,H,bg)
    t(54,46,'SPAWN    /    OBSERVATORY     •     F01',16,'B',mint)
    t(W-54,46,'TRAVEL    /    #1270     •     %02d  /  04'%i,15,'M',m,'r')
    ln(54,70,W-54,70)
    t(53,132,rid,47,'B',paper)
    t(55,166,campus+'    /    '+log['site'],18,'R',m)
    for x,tag,value in ((685,'LEAF WIDTH','%.3f m'%log['leaf_width_m']),(920,'TREAD SAMPLES',str(log['supported_samples'])+' / 18'),(1157,'BODY HITS',str(len(log['blocked_rays']))+' / 15')):
        t(x,109,tag,14,'M',m,'m');t(x,150,value,28,'B',text,'m')
    chart(118,242,'plan',data,log);chart(727,242,'section',data,log)
    for x,c,title in ((54,paper,'Door leaf'),(202,support,'Sill or pad'),(363,issue,'Obstruction or missing support'),(691,mint,'Probe'),(817,body,'Other cut surfaces')):
        ln(x,805,x+23,805,c,2.8);t(x+33,810,title,15,'R',text)
    t(1214,810,'0.25 m grid',14,'M',m,'r')
    ln(54,832,W-54,832)
    t(54,866,'MEASURED CONDITION',15,'B',issue);t(671,866,'NEXT REVIEW',15,'B',mint)
    lines(54,894,condition,556);lines(671,894,action,553)
    t(54,990,'0.60 m test body    /    ±0.12 m tread window    /    Static approach samples only. Door motion and return travel remain open.',14,'R',m)
    p.showPage()
p.save()

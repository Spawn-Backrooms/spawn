"""Wrap the orthographic model render with editable dimension and study annotation."""
import base64, html, itertools, math, re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
W,H = 1150,900
U,V = 120,124
PW,PH=900,630
INK="#eff1e9"; MINT="#4CFFA9"; FADE="#a5b1a9"; COPPER="#c0997d"
ESC=html.escape
def norm(v):
    d=math.sqrt(sum(x*x for x in v))
    return [x/d for x in v]
def dot(a,b):return sum(x*y for x,y in zip(a,b))
def cross(a,b):return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
def sub(a,b):return [x-y for x,y in zip(a,b)]
def projector(eye,target,span):
    forward=norm(sub(target,eye))
    ax=norm(cross(forward,(0,0,1))) if tuple(eye[:2])!=tuple(target[:2]) else [1,0,0]
    ay=cross(ax,forward)
    def p(v):
        return (U+PW*(.5+dot(sub(v,target),ax)/span), V+PH*.5-PW*dot(sub(v,target),ay)/span)
    return p
def line(x,y,u,v,c=FADE,more=""):
    return f'<path d="M{x:.1f} {y:.1f}L{u:.1f} {v:.1f}" stroke="{c}" stroke-width="1.3" fill="none" {more}/>'
def txt(x,y,t,size=15,c=INK,**kwargs):
    attrs=" ".join(f'{k.replace("_","-")}="{v}"' for k,v in kwargs.items())
    return f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" fill="{c}" {attrs}>{ESC(t)}</text>'
texts={
    "front":("01","FRONT / SOUTH ELEVATION","Open shutter header · forward roof step · paired port witness collars",["width","height"]),
    "rear":("02","REAR / NORTH ELEVATION","Service spine · extractor load path remains on the service side",["width","height"]),
    "side":("03","RIGHT / EAST ELEVATION","Profile of high service lantern, low approach roof and service returns",["depth","height"]),
    "top":("04","TOP / ROOF PLAN","Full envelope · clerestory transition aligns to the rear work volume",["width","depth"]),
    "isometric":("05","ISOMETRIC / SHELL RELATIONSHIPS","Nominal envelope · photograph and record surfaces are shown in the section",[]),
    "occupied-cutaway":("06","OCCUPIED CUTAWAY / WORK AND CIRCULATION","Roof/front returns hidden for inspection · figures show scale only",[]),
    "hood-detail":("07","DETAIL / EXTRACTION AND THERMAL BAYS","Visible wall braces, plenum/duct connection, mounting plates and four oven cards",[]),
    "evidence-detail":("08","DETAIL / DISTINCT EVIDENCE SURFACES","DAYBREAK yield and bake record stays distinct from the EMBER blind trial and disclosure station",[]),
}
callouts={
    "occupied-cutaway":[("1",(-2.89,-1.08,1.63),(162,690)),("2",(.45,-.81,1.74),(618,705)),("3",(2.98,-1.,1.68),(969,672)),("4",(.12,1.32,3.28),(933,228))],
    "hood-detail":[("1",(-2.08,2.20,3.60),(177,219)),("2",(.12,2.45,3.55),(557,203)),("3",(.85,1.93,1.30),(972,670))],
    "evidence-detail":[("1",(-2.89,-1.22,1.75),(157,606)),("2",(-.74,-1.23,1.62),(472,678)),("3",(.47,-1.23,1.62),(634,678)),("4",(1.68,-1.23,1.62),(801,678)),("5",(2.98,-1.09,1.68),(977,623))],
}
legends={
 "occupied-cutaway":"1  Bakery yield + bake photo    2  Three blind trial bays    3  Post-trial disclosure    4  Supported hood",
 "hood-detail":"1  Bracket to service spine    2  Duct and plenum    3  Distinct oven handle, pan deck and timing",
 "evidence-detail":"1  DAYBREAK tray/photo    2–4  Anonymous separate EMBER bays    5  Dissent + disclosure-choice shelf",
}
configvals = {}
for m in re.finditer(r'^ "(.*?)":\(\(([^)]+)\),\(([^)]+)\),([\d.]+),', (ROOT/'build.py').read_text(), re.M):
    configvals[m[1]]=(tuple(map(float,m[2].split(","))),tuple(map(float,m[3].split(","))),float(m[4]))
for key,(num,title,subline,axes) in texts.items():
    encoded=base64.b64encode((ROOT/"views"/(key+".jpg")).read_bytes()).decode("ascii")
    pr=projector(*configvals[key])
    pts=[pr(v) for v in itertools.product((-4.1,4.1),(-3.3,3.3),(0,4.8))]
    xl,xr=min(x for x,y in pts),max(x for x,y in pts)
    yt,yb=min(y for x,y in pts),max(y for x,y in pts)
    body=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="DejaVu Sans,sans-serif">',f'<rect width="{W}" height="{H}" fill="#141b18"/>',
          f'<rect x="{U-1}" y="{V-1}" width="{PW+2}" height="{PH+2}" fill="none" stroke="#45574e"/>',
          f'<image x="{U}" y="{V}" width="{PW}" height="{PH}" href="data:image/jpeg;base64,{encoded}"/>',
          txt(38,42,"SPAWN OBSERVATORY   /   DISTRICT FAMILY 09",14,MINT,font_weight="600",letter_spacing="1.9"),
          txt(36,83,"GALLEY     "+title,29,INK),txt(38,108,subline,15,FADE),
          txt(1110,61,num,34,COPPER,text_anchor="end")]
    if axes:
        labels={"width":"8.20 m  /  WIDTH","height":"4.80 m  /  HEIGHT","depth":"6.60 m  /  DEPTH"}
        by=V+PH-24
        body.extend((line(xl,yb+4,xl,by+9),line(xr,yb+4,xr,by+9),line(xl,by,xr,by,MINT),line(xl-5,by+5,xl+5,by-5,MINT),line(xr-5,by+5,xr+5,by-5,MINT),
                     txt((xl+xr)/2,by-9,labels[axes[0]],14,MINT,text_anchor="middle",paint_order="stroke",stroke="#141b18",stroke_width="3")))
        bx=max(41,xl-38)
        body.extend((line(bx-9,yt,xl-5,yt),line(bx-9,yb,xl-5,yb),line(bx,yt,bx,yb,MINT),line(bx-5,yt+5,bx+5,yt-5,MINT),line(bx-5,yb+5,bx+5,yb-5,MINT),
                     txt(bx-10,(yt+yb)/2,labels[axes[1]],14,MINT,text_anchor="middle",transform=f"rotate(-90 {bx-10:.1f} {(yt+yb)/2:.1f})",paint_order="stroke",stroke="#141b18",stroke_width="3")))
    for lab,idea,(x,y) in callouts.get(key,[]):
        a,b=pr(idea)
        body.extend((line(a,b,x,y,MINT),f'<circle cx="{a:.1f}" cy="{b:.1f}" r="3.2" fill="{MINT}"/>',f'<circle cx="{x}" cy="{y}" r="14" fill="#102820" stroke="{MINT}"/>',
                     txt(x,y+5,lab,14,MINT,text_anchor="middle",font_weight="700")))
    body.extend((line(38,779,1110,779,"#4d5c53"),
                 txt(38,808,legends.get(key,"Nominal envelope: 8.20 m W  ×  4.80 m H  ×  6.60 m D"),17,INK),
                 txt(38,841,"Replacement schematic · authored proposal · no construction, accessibility or installation sign-off",14,FADE),
                 txt(1110,871,"GALLEY / 09",13,MINT,text_anchor="end",letter_spacing="1.5"),"</svg>"))
    (ROOT/"views"/(key+".svg")).write_text("\n".join(body)+"\n",encoding="utf-8")

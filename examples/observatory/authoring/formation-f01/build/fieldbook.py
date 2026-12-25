"""Assemble a navigable local PDF from the 12 actual Blender photographs and 111 room studies."""
from pathlib import Path
import sys,math,json
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import ImageReader
from reportlab.lib.utils import simpleSplit
from PIL import Image
here=Path(__file__).resolve().parent
root=here.parent
proof='--proof' in sys.argv
photos=root/'views' if not proof else Path(sys.argv[-1])
out=(root/'team/Formation-fieldbook.pdf' if not proof else Path.cwd()/'fieldbook-sample.pdf')
cs=json.loads((root/'layout/formation.json').read_text())['campuses']
ties={q['campus_id']:q for q in json.loads((root/'layout/service-ties.json').read_text())}
def loadfont(alias,file):
    pdfmetrics.registerFont(TTFont(alias,str(Path('/usr/share/fonts/truetype')/file)))
for name,fn in [('Bold','Bold'),('Book','Regular'),('Mid','Semibold')]:loadfont(name,'open-sans/OpenSans-'+fn+'.ttf')
loadfont('Mono','dejavu/DejaVuSansMono.ttf')
W,H=1480,940
P=Canvas(str(out),pagesize=(W,H),pageCompression=1)
P.setAuthor('SPAWN Observatory');P.setTitle('Campus fieldbook   /   Observatory F01');P.setSubject('A proposed placement study for 111 Backrooms')
ink='#EFF1E8';pale='#A3B9B8';muted='#779494';low='#1E373A';bg='#0A191F';mint='#4CFFA9';copper='#E6AF77'
pdfcolor=HexColor
def text(x,y,body,size=17,font='Book',color=ink,align='left',limit=None):
    width=pdfmetrics.stringWidth(body,font,size)
    assert limit is None or width<limit,(body,width,limit)
    P.setFillColor(pdfcolor(color));P.setFont(font,size)
    {'left':P.drawString,'right':P.drawRightString,'center':P.drawCentredString}[align](x,H-y,body)
def para(x,y,body,width,size=19,leading=27,font='Book',color=ink,maxlines=3):
    lines=simpleSplit(body,font,size,width)
    assert len(lines)<=maxlines,(body,lines)
    for i,txt in enumerate(lines):text(x,y+leading*i,txt,size,font,color)
def rule(x1,y1,x2,y2,color=low,s=1):
    P.setStrokeColor(pdfcolor(color));P.setLineWidth(s);P.line(x1,H-y1,x2,H-y2)
def rect(x,y,w,h,fill=low):
    P.setFillColor(pdfcolor(fill));P.rect(x,H-y-h,w,h,fill=1,stroke=0)
def place_photo(path,x,y,w,h):
    with Image.open(path) as im:iw,ih=im.size
    r=min(w/iw,h/ih);a,b=iw*r,ih*r
    P.drawImage(str(path),x+(w-a)*.5,H-y-h+(h-b)*.5,a,b)
def link(x,y,w,h,target):
    P.linkRect('Go to '+target,target,Rect=(x,H-y-h,x+w,H-y),relative=0,thickness=0)
def start(key,title,label):
    P.bookmarkPage(key);P.addOutlineEntry(title,key,level=0,closed=False)
    rect(0,0,W,H,bg)
    text(50,50,'SPAWN    /    OBSERVATORY',16,'Bold',mint)
    text(371,50,'CAMPUS  FIELDBOOK',15,'Mono',pale)
    text(W-50,50,'F01    /    PROPOSAL     •     '+label,15,'Mono',pale,'right')
    rule(50,75,W-50,75)
def end(i):
    rule(50,875,W-50,875)
    if i:
        text(50,913,'‹   Campus index',17,'Mid',mint);link(48,884,170,42,'world')
        text(306,913,'To record a decision, use the site ID and camera in Formation-handoff.xlsx.',16,'Book',pale)
        text(W-50,913,('Next campus   ›' if i<11 else 'World view   ›'),17,'Mid',mint,'right')
        link(W-225,883,175,43,'campus-%02d'%(i+1) if i<11 else 'world')
    else:
        text(50,913,'Geometry review     /     Blender 4.3.2     /     F01',16,'Mid',pale)
        text(W-50,913,'Select a campus on the right to open its sheet   ›',16,'Mid',mint,'right')
    P.showPage()
notes=[
 ('The Backrooms sits between CATGPT and INDEX on the front of the arrival mast. The offset editorial stack leaves the mast visible. RAVEL and VESPER face the quieter side.',
  'Check that the public arrival stays legible. RAVEL’s approach uses its modeled door. CHAR’s extra workflow carrier still needs a source decision.'),
 ('Two three-tier galleries flank the lens. The fitted SPLICE sits between RUSHES and BEATMAP. GRAIN stays on its original registered site with its four ports.',
  'Resolve the new SPLICE study against both existing SPLICE placements. Check its plaque clearance and review the short original GRAIN doorstep.'),
 ('The roof teeth follow the broad performance side. FLYPOST and HOTMIC occupy the central bay. DOGEAR and MARGIN share the rear with ELSEWHERE and PETTY.',
  'Inspect the roof profile from the reverse camera. Confirm that the rear writing bays have a distinct approach from the performance side.'),
 ('NIGHTWIRE rises above TOPLINE. SIEVE and DOCKET turn the left corner, with KINLOOM on the rear. The stepped archive keeps the reporting side visible.',
  'ODDLIGHT’s own side liner crosses its approach. Resolve that obstruction before approving entry and check sightlines into the sealed bays.'),
 ('Three front bays step up beneath the hearing gallery. PARALLAX occupies the middle bay above KEDAI. NIGHTJAR keeps its closed envelope at the back.',
  'Check the 0.191 m projection at PARALLAX. The NIGHTJAR review stops at the closed threshold. Keep the existing room envelope intact.'),
 ('The shuttered crown rises between the two play bays. DICEWELL sits above COINOP. TOUCHLINE, DRAFTLOT and TWENTY make the tall left edge.',
  'Read the approach from the DICEWELL side. Check BLINDSTAIR against its modeled side entrance and record that the source view does not show a unique leaf.'),
 ('The exhausts rise above the hot bays. EMBER sits over PINCH, with the tasting rooms on the second front bay. CRISPER occupies a short side return.',
  'Review the long west connection at world scale. COVERS has an obstructed doorway behind its own lining. Hold entry approval until it is clear.'),
 ('The visor and gimbal mark the far group. LANDING faces out above GROUNDLEVEL. The planning rooms turn the left corner, with logistics behind the visor.',
  'Check that the visor remains distinct from the older dome. Confirm the outward approach and the separation between public arrivals and the rear bays.'),
 ('The truss holds a compact five-room group. SIGHTLINE looks out from above ROUNDBELL, with PRESSBOX next to it. BLUEICE sits behind the truss.',
  'Inspect the long east connection from the world view. Check PRESSBOX against the player’s clearance needs. Its modeled width is only 0.67 m.'),
 ('Two three-tier work bays step past one another. SWITCHYARD sits above RIGBAY. The hoist and narrow side stacks give the pier a vertical profile.',
  'Keep the external lifting rail visible from the oblique view. Check the clearance of projecting parts and the low return under THUMBPRINT.'),
 ('The archive rises behind the public offer bays. The right stack ends in PARCEL. BAROMETER sits at the top of the three-room rear stack.',
  'Check the rear stack in the reverse view. Preserve the distinction between the copper economy curves and the mint work signals when lighting the vault.')]
start('world','World index','01  /  12')
text(48,148,'The assembled Observatory',53,'Mid')
text(50,198,'11 campuses    /    111 Backrooms    /    97 existing placements retained',21,'Book',pale)
place_photo(photos/'world-hero.png',50,225,966,560)
text(50,820,'Review each campus silhouette first, then the rooms in its profile.',22,'Mid',ink)
text(50,851,'These geometry views omit private textures. Work lines, economy routes and service ties do not establish walking access.',17,'Book',pale)
text(1070,134,'CAMPUS',15,'Bold',mint)
text(1430,134,'ROOMS',15,'Bold',mint,'right')
for i,c in enumerate(cs):
    top=153+i*64
    rule(1070,top,1430,top)
    text(1070,top+40,'%02d'%(i+1),18,'Mono',mint)
    text(1118,top+40,c['name'],20,'Mid',ink,limit=262)
    text(1430,top+40,'%02d'%len(c['rooms']),19,'Mono',pale,'right')
    link(1062,top,378,64,'campus-%02d'%(i+1))
rule(1070,857,1430,857)
end(0)
for c in cs:
    i=c['number'];key='campus-%02d'%i;unit='%02d'%i;title=unit+'   /   '+c['name']
    start(key,title,'%02d  /  12'%(i+1))
    text(49,140,unit,38,'Mono',mint);text(122,140,c['name'],46,'Mid',limit=664)
    text(50,180,c['landmark']+'    /    '+str(len(c['rooms']))+' rooms',21,'Book',pale)
    f=photos/(key+'.png')
    if f.exists():place_photo(f,50,203,745,492)
    elif not proof:raise FileNotFoundError(f)
    else:rect(50,203,745,492)
    text(50,726,'WHAT TO LOOK FOR',14,'Bold',mint)
    para(50,755,notes[i-1][0],738,18,24,maxlines=3)
    t=ties[c['id']]
    text(50,847,'Service tie   /   '+t['registered_instance_id']+'    •    %.2f m'%t['centerline_length_m'],15,'Mono',pale,limit=745)
    text(840,125,'ROOM SITES',15,'Bold',mint);text(1430,125,'FACET   /   BAY   /   TIER',14,'Mono',pale,'right')
    text(840,155,'Tiers count upward from the lowest room in each bay.',17,'Book',pale)
    for j,r in enumerate(c['rooms']):
        col,row=divmod(j,math.ceil(len(c['rooms'])/2))
        x=840+304*col;y=181+78*row
        rule(x,y,x+286,y)
        place_photo(root/'atlas/rooms'/r['id'].replace(' ','_')/'working.jpg',x,y+10,102,57.375)
        text(x+115,y+24,r['id'],16,'Mid',ink,limit=174)
        text(x+115,y+45,r['site_id'],13,'Mono',mint)
        if r['status']=='Retained':location='Original site'
        else:location={'F':'Front','B':'Rear','L':'Left','R':'Right'}[r['facet']]+'  /  %d  /  %d'%(r['bay'],r['tier'])
        text(x+115,y+64,location,13,'Book',pale)
    rule(840,725,1430,725)
    text(840,755,'REVIEW PRIORITY',14,'Bold',copper)
    para(840,786,notes[i-1][1],590,17,23,maxlines=3)
    end(i)
P.save()
print(out,out.stat().st_size)

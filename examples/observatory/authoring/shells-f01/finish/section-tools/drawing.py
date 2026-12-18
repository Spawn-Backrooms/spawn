"""Standalone, offline SVG plotting for actual room sections, in installed metres."""
from html import escape
import math


def drawing(s,views):
    W,D,H=(s['dimensions_m'][k] for k in ('width','outer_depth','height'));x=s['longitudinal_station_m'];z=s['plan_height_m'];run=s['selected_clear_run'];edge=s['projected_width_across_depth_m'];u=s['longitudinal_station_fraction'];room=escape(s['room']);site=escape(s['site']);campus=escape(s['campus']);n=lambda v:f'{v:.2f}';pct=lambda v:f'{100*v:.0f}%' ;near,far=s['exterior_edges_on_selected_lane_m'];scale=min(495/max(W,D),280/max(D,H));mint='#65efac';silver='#c7d9d1';muted='#95a9a1';blue='#a1bbb3';paper='#15221f';bg='#101a17';out=[];put=out.append
    put(f'<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="838" viewBox="0 0 1280 838" role="img" aria-labelledby="title description"><title id="title">{room} · measured shell sections</title><desc id="description">A horizontal cut and a longitudinal cut through the actual installed shell, drawn at the same scale. Full exterior depth {n(D)} metres.</desc>')
    put('<style>text{font-family:Arial,Helvetica,sans-serif;fill:#e7eee8}.mono{font-family:monospace}.label{font-weight:600;letter-spacing:1.7px}.title{font-weight:650}</style>')
    def rect(px,py,w,h,fill):put(f'<rect x="{px:.2f}" y="{py:.2f}" width="{w:.2f}" height="{h:.2f}" fill="{fill}"/>')
    def text(px,py,string,sz=14,fill=None,cls='',anchor='start'):
        put(f'<text x="{px:.2f}" y="{py:.2f}" font-size="{sz}" class="{cls}" text-anchor="{anchor}"'+(f' style="fill:{fill}"' if fill else '')+'>'+str(string)+'</text>')
    def ln(x1,y1,x2,y2,color='#33473e',width=1,dash=''):
        put(f'<path d="M{x1:.2f} {y1:.2f}L{x2:.2f} {y2:.2f}" fill="none" stroke="{color}" stroke-width="{width}"'+(f' stroke-dasharray="{dash}"' if dash else '')+'/>')
    def dim(cx,y,length,title):
        a=cx-length*.5;b=cx+length*.5;ln(a,y,b,y,muted);ln(a,y-4,a,y+4,muted);ln(b,y-4,b,y+4,muted);text(cx,y+18,title,13,silver,'mono','middle')
    def tick_bar(x,y):
        length=next((v for v in [5,2,1,.5,.25,.10,.05] if 48<=scale*v<=130),max(.1,round(85/scale,1)));w=length*scale;rect(x,y,w/2,4,silver);rect(x+w/2,y,w/2,4,'#657a6e');ln(x,y-3,x,y+6,silver);ln(x+w,y-3,x+w,y+6,silver);text(x+w+12,y+5,f'{length:g} m',13,silver,'mono')
    rect(0,0,1280,838,bg);text(38,39,'SPAWN  /  OBSERVATORY',14,mint,'label');text(38,99,room,46,None,'title');text(1243,46,site,19,silver,'mono','end');text(1243,75,campus,17,muted,'','end');ln(36,122,1244,122)
    cx=[331,949];left=[36,656];titles=['Horizontal section','Longitudinal section'];subtitles=[f'{n(z)} m above the lowest mesh edge',f'At {pct(u)} of the width from the front-left edge'];dims=[(W,D),(D,H)]
    for k in range(2):
        rect(left[k],145,588,429,paper);text(left[k]+21,180,titles[k],24,None,'title');text(left[k]+21,205,subtitles[k],14,muted);w,h=dims[k];x0=cx[k]-w*scale/2;y0=376+h*scale/2;rx=lambda t:x0+t*scale;ry=lambda t:y0-t*scale
        # The full measured envelope is only a dotted reference; the solid contours are the mesh cuts.
        put(f'<rect x="{rx(0):.2f}" y="{ry(h):.2f}" width="{w*scale:.2f}" height="{h*scale:.2f}" fill="none" stroke="#465a50" stroke-dasharray="2 5"/>')
        for obj in views[k]:
            for want_closed in (True,False):
                paths=[]
                for closed,points in obj:
                    if bool(closed)!=want_closed:continue
                    seq=points[:-1] if closed else points
                    if len(seq)<2:continue
                    paths.append('M'+'L'.join(f'{rx(a):.2f},{ry(b):.2f}' for a,b in seq)+('Z' if closed else ''))
                if paths:put(f'<path d="{"".join(paths)}" fill="'+('#395346' if want_closed else 'none')+'" fill-rule="evenodd" stroke="#c1cfc2" stroke-width="1.05" stroke-linejoin="round"/>')
        if k==0:
            ln(rx(x),ry(D)-5,rx(x),ry(0)+5,blue,.85,'6 5');text(rx(W)+6,ry(0)-2,'F',12,muted,'mono');text(rx(W)+6,ry(D)+10,'R',12,muted,'mono')
            if run:
                a,b=run['start_m'],run['end_m'];ln(rx(x),ry(a),rx(x),ry(b),mint,2.7);ln(rx(x)-4,ry(a),rx(x)+4,ry(a),mint,1.3);ln(rx(x)-4,ry(b),rx(x)+4,ry(b),mint,1.3)
            dim(cx[k],548,scale*W,f'Full width  {n(W)} m')
        else:
            ln(rx(0)-5,ry(z),rx(D)+5,ry(z),blue,.85,'6 5')
            if run:
                a,b=run['start_m'],run['end_m'];ln(rx(a),ry(z),rx(b),ry(z),mint,2.7);ln(rx(a),ry(z)-4,rx(a),ry(z)+4,mint,1.3);ln(rx(b),ry(z)-4,rx(b),ry(z)+4,mint,1.3)
            text(rx(0),ry(0)+14,'FRONT',10,muted,'label');text(rx(D),ry(0)+14,'REAR',10,muted,'label','end');dim(cx[k],548,scale*D,f'Outer depth  {n(D)} m')
    by=603;text(38,by,'SAMPLED CLEAR DEPTH',13,mint,'label');text(38,by+43,(n(run['length_m'])+' m') if run else 'Unverified',35,None,'title');text(38,by+70,(f'From {n(run["start_m"])} to {n(run["end_m"])} m behind the front edge.' if run else 'No neighboring lanes verify a room-sized span.'),14,muted)
    text(485,by,'EXTERIOR WIDTH NEAR EACH END',13,silver,'label');text(485,by+33,'Front  '+n(edge['0.05'])+' m',21);text(485,by+61,'Rear   '+n(edge['0.95'])+' m',21);text(485,by+86,'Full-height footprint at 5% and 95% of depth.',13,muted)
    text(942,by,'LANE EDGE POSITIONS',13,silver,'label');text(942,by+33,'Front  '+n(near)+' m',20);text(942,by+60,'Rear   '+n(far)+' m',20);text(942,by+86,'Measured from the frontmost exterior.',13,muted)
    ln(36,714,1244,714);ln(39,743,70,743,silver,2.1);text(83,748,'Mesh section',15,silver);ln(244,743,275,743,mint,2.7);text(289,748,'Surveyed clear run',15,silver);ln(507,743,538,743,blue,1,'5 4');text(551,748,'Companion cut',15,silver);tick_bar(1007,739)
    text(38,787,(f'Longest verified sampled run. Endpoint uncertainty is one local sample pitch, approximately {n(run["sample_pitch_m"])} m.' if run else 'The center lane is shown where a supported clear run could not be established.'),14,muted);text(38,811,'Front (F) is the registered facade. Rear (R) is opposite. Both drawings share one physical scale.',14,muted);put('</svg>');return '\n'.join(out)


def stroke_hashes(svg):
    """Record only painter's order; all section paths are recomputed from the mesh."""
    import hashlib
    return [hashlib.sha256(line.encode()).hexdigest() for line in svg.splitlines()
            if line.startswith('<path ') and 'stroke="#c1cfc2"' in line]


def order_strokes(svg, fingerprints):
    from collections import Counter
    import hashlib
    lines = svg.splitlines()
    indices = [index for index, line in enumerate(lines)
               if line.startswith('<path ') and 'stroke="#c1cfc2"' in line]
    original = stroke_hashes(svg)
    if Counter(original) != Counter(fingerprints):
        raise ValueError('Public geometry produced a different set of projected section paths')
    paths = {key: lines[index] for key, index in zip(original, indices)}
    for index, key in zip(indices, fingerprints):
        lines[index] = paths[key]
    return '\n'.join(lines)

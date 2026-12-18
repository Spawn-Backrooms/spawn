"""Rebuild the F01 proposals from measured Blender geometry. Run with Python 3 + NumPy."""
from pathlib import Path
import numpy as np, math, json, csv, itertools, io
from compositions import PLAN
p=Path(__file__).resolve().parent; root=p.parent
load=lambda fn:json.loads(fn.read_text())
measured=load(p/'rooms.json')
measured.update(load(p/'grain.json'))
context=load(p/'context.json')
registered=load(root/'checks/registered-placement-bounds.json')
old=registered['placements']
ids={k.split('-')[0] if k!='The Backrooms' else 'HOME':k for k in measured}
def rot(degrees):
    a=np.deg2rad(degrees); c,s=np.cos(a),np.sin(a)
    return np.array([[c,-s,0],[s,c,0],[0,0,1]])
def corners(lo,hi):
    return np.array(list(itertools.product(*zip(lo,hi))))
def bounds(points):
    return np.array([np.min(points,axis=0),np.max(points,axis=0)])
def midpoint(box):
    return np.mean(box,axis=0)
def plain(v):
    if isinstance(v,np.ndarray):return np.round(v,9).tolist()
    if isinstance(v,(np.floating,float)):return round(float(v),9)
    if isinstance(v,(tuple,list)):return [plain(x) for x in v]
    if isinstance(v,dict):return {k:plain(x) for k,x in v.items()}
    return v
avoid=[np.array([a['min_xyz'],a['max_xyz']]) for a in [*old.values(),*registered['unassigned_geometry']['other'].values()]]
# Protect each straight chord, including the two-point runs. Dividing a long chord
# into conservative sub-boxes avoids reserving the whole diagonal rectangle.
for e in context['routes']:
    for a,b in zip(e['points'],e['points'][1:]):
        a,b=np.array(a),np.array(b)
        n=max(1,math.ceil(np.linalg.norm(b-a)/3))
        for i in range(n):
            avoid.append(bounds([a+(b-a)*i/n,a+(b-a)*(i+1)/n])+np.array([[-1],[1]])*e['radius'])
def choose_site(goal,cluster):
    boxes=np.array(avoid)
    lo=boxes[:,0]-cluster[1]-1.25; hi=boxes[:,1]-cluster[0]+1.25
    # Nearest unoccupied grid position. Test all registered objects, work/economy
    # curve envelopes, review frames and previously placed new construction.
    for extent,step in [(14,1),(32,1.5),(64,2.5)]:
        stepgrid=np.arange(-math.floor(extent/step),math.floor(extent/step)+1)*step
        grid=np.array(np.meshgrid(*([stepgrid]*3))).reshape(3,-1).T
        grid=grid[np.argsort(np.linalg.norm(grid*[1,1,1.17],axis=1),kind='stable')]+goal
        nearby=np.where(np.all((lo<goal+extent)&(hi>goal-extent),axis=1))[0]
        for i in range(0,len(grid),512):
            pool=grid[i:i+512]
            for j in nearby:
                if not len(pool):break
                pool=pool[np.any((pool<=lo[j])|(pool>=hi[j]),axis=1)]
            if len(pool):return pool[0]
    raise ValueError(goal)
def create(number, design):
    code,goal,neighbor,landmark,why,hero,rows=design
    base=rot(goal[3]);lookup=context['campuses'][code]
    stacks={k:[] for k in 'FRBL'}
    for facet,shift,keys in rows:
        block=[]
        for label in keys.split():
            rid=ids[label]; m=measured[rid]
            assert context['members'][rid]==code,(rid,code)
            # Rotate concealed rear/side leaves and the steepest diagonal entrances out.
            orient=rot({'RAVEL':180,'BLINDSTAIR':-90,'COVERS':90,'TOPLINE':-90,'TIEBREAK':-90,'INDEX':90,'ODDLIGHT':-90}.get(label,0))
            box=bounds(corners(m['lo'],m['hi'])@orient.T)
            block.append((rid,box,orient))
        stacks[facet].append((shift,block,max((b[1]-b[0])[0] for _,b,_ in block)))
    spans={k:sum(s[2] for s in v)+max(0,len(v)-1)*1.35 for k,v in stacks.items()}
    X=max(3.9,max(spans['F'],spans['B'])/2-1.65);Y=max(3.4,max(spans['L'],spans['R'])/2+.65)
    rooms=[];edge=[];heights=[]
    for face in 'FRBL':
        lane=-spans[face]/2
        turn=rot({'F':0,'B':180,'R':90,'L':-90}[face])
        outward=turn@np.array([0,-1,0]);side=turn[:,0]
        for j,(shift,block,wmax) in enumerate(stacks[face]):
            gaps=[1.12+((number+2*j+level)%4)*.27 for level in range(len(block)-1)]
            z=shift-(sum((b[1]-b[0])[2] for _,b,_ in block)+sum(gaps))/2
            for level,(rid,b,ori) in enumerate(block):
                m=measured[rid]
                sid=f'F01-{number:02d}-{len(rooms)+1:02d}'
                w,d,h=b[1]-b[0]
                lateral=lane+wmax/2+[-.24,.26,0,.13,-.08][(level+2*j+number)%5]
                setback=[.62,1.43,2.6,.8,1.75,1.06][(level*2+number+j+2*'FRBL'.index(face))%6]
                back=side*lateral+outward*((Y if face in 'FB' else X)+setback)+[0,0,z]
                off=back-turn@np.array([midpoint(b)[0],b[1,1],b[0,2]])
                mat=np.eye(4);mat[:3,:3]=base@turn@ori;mat[:3,3]=base@off
                box=bounds(corners(m['lo'],m['hi'])@mat[:3,:3].T+mat[:3,3]);edge.extend(box)
                heights.extend([z,z+h])
                rooms.append(dict(id=rid,site_id=sid,back=base@back,outward=base@outward,
                    width=w,height=h,depth=d,center=midpoint(box),bounds=box,door=mat[:3,:3]@m['door']+mat[:3,3],
                    normal=mat[:3,:3]@m['normal'],matrix=mat,path=m['path'],status='Proposed',
                    instance=sid+' | '+rid,sha256=m['sha256'],library_sha256=m['library_sha256'],library=m['library'],
                    facet=face,bay=j+1,tier=level+1,door_width=m['door_width'],arrival_note=m['arrivals_exception'] or m['door_basis']))
                z+=h+(gaps[level] if level<len(gaps) else 0)
            lane+=wmax+1.35
    core=np.array([[-X,-Y,min(heights)-1.9],[X,Y,max(heights)+5.5]])
    edge.extend(corners(*core)@base.T)
    ext=bounds(edge)
    center=choose_site(np.array(goal[:3]),ext);avoid.append(ext+center)
    for room in rooms:
        for k in ('back','center','door','bounds'):room[k]+=center
        room['matrix'][:3,3]+=center
    if code=='visual':
        gid='GRAIN-02'; prev=old['grain-restoration-primary'];m=measured[gid]
        mx=np.array(prev['root_matrix_world']);box=np.array([prev['min_xyz'],prev['max_xyz']])
        xyz=lambda q:mx[:3,:3]@q+mx[:3,3]
        w,d,h=np.array(m['hi'])-m['lo']
        rooms.append(dict(id=gid,site_id='F01-02-14',back=xyz([(m['hi'][0]+m['lo'][0])/2,m['hi'][1],m['lo'][2]]),
          outward=-mx[:3,1],width=w,height=h,depth=d,center=midpoint(box),bounds=box,door=xyz(m['door']),normal=mx[:3,:3]@m['normal'],matrix=mx,
          path=m['path'],status='Retained',instance=prev['root_name'],sha256=m['sha256'],facet='Original',bay=0,tier=0,
          arrival_note=m.get('door_basis','Original GRAIN site. Preserve the four port sockets.'),door_width=m.get('door_width')))
    focal=next(a for a in rooms if a['id']==ids[hero])
    print(f'{number:02d} {code:15s}',len(rooms),'center',center,'size',np.round(ext[1]-ext[0],1),'core width/depth',round(X*2,1),round(Y*2,1))
    return dict(id=code,number=number,name=lookup['name'],center=center,right=base[:,0],front=-base[:,1],up=base[:,2],
        core_bounds=core,rooms=rooms,bounds=bounds([*(ext+center),*(q for r in rooms for q in r['bounds'])]),wing_bounds=ext+center,
        entry=focal['door']+focal['normal']*1.1,flagship=focal['id'],direction=lookup['direction'],landmark=landmark,rationale=why,neighbor_group=neighbor)
campuses=[create(i,s) for i,s in enumerate(PLAN,1)]
assert sorted([q['id'] for c in campuses for q in c['rooms']])==sorted(context['members'])
data=plain(dict(revision='F01',status='Proposed',units='metres / right-handed Blender XYZ / Z up',baseline_sha256=registered['baseline_sha256'],campuses=campuses))
assert data==load(root/'layout/formation.json'), 'The site records differ from the frozen proposal.'
with io.StringIO(newline="") as out:
    writer=csv.writer(out)
    writer.writerow('site_id campus_id campus room_id status landmark facet bay tier center_x center_y center_z door_x door_y door_z normal_x normal_y normal_z width_m depth_m height_m instance arrival_note original_model original_sha256'.split())
    for c in data['campuses']:
        for r in c['rooms']:
            writer.writerow([r['site_id'],c['id'],c['name'],r['id'],r['status'],c['landmark'],r['facet'],r['bay'],r['tier'],*r['center'],*r['door'],*r['normal'],r['width'],r['depth'],r['height'],r['instance'],r['arrival_note'],r['path'],r['sha256']])
    assert out.getvalue().encode('utf-8-sig')==(root/'layout/sites.csv').read_bytes(), 'Site export differs from the frozen proposal.'
print('All 111 proposed or retained site records match the JSON and CSV ledger.')

"""Slice actual evaluated room geometry, using the installed survey's coordinate frame."""
from collections import defaultdict
import argparse,hashlib,json,os,sys
from pathlib import Path
import bpy
import numpy as np
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).parent.resolve()))
from drawing import drawing, stroke_hashes, order_strokes


def load(p):return json.loads(p.read_bytes())
def sha(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()


def select_lanes(survey):
    supported=survey['interior']['room_scale_span_supported']
    runs=[]
    for lane in survey['interior']['lanes']:
        if not supported or not lane['room_depth_supported_on_lane']:continue
        for height in lane['height_probes']:
            run=height['longest_open_run']
            if not run:continue
            length=run['sampled_clear_run']['installed_m']
            # Stable tie break, preferring the central aisle and a mid-height section.
            runs.append((round(length,6),-abs(lane['across_front_fraction']-.50),-abs(height['height_fraction']-.5),lane,height,run))
    if runs:
        _,_,_,lane,level,run=max(runs,key=lambda a:a[:3]);return lane,level,run
    lane=min(survey['interior']['lanes'],key=lambda a:abs(a['across_front_fraction']-.5))
    return lane,min(lane['height_probes'],key=lambda a:abs(a['height_fraction']-.5)),None


def simplify(points,tol=.0014):
    vec=np.asarray(points);n=len(vec)
    if n<4:return vec
    todo=[(0,n-1)];keep={0,n-1}
    while todo:
        a,b=todo.pop()
        if b<=a+1:continue
        u=vec[a];v=vec[b];ab=v-u;vv=vec[a+1:b]-u;l=ab@ab
        errors=vv if l<1e-18 else vv-np.clip(vv@ab/l,0,1)[:,None]*ab
        square=np.einsum('ij,ij->i',errors,errors);i=int(square.argmax());idx=a+1+i
        if square[i]>tol*tol:keep.add(idx);todo.extend([(a,idx),(idx,b)])
    return vec[sorted(keep)]


def linework(vertices,faces,axis,p,plane_axes):
    # Symbolically put vertices coinciding with the plane on its positive side.
    # A stable half-open rule avoids duplicated whole coplanar triangles.
    values=vertices[:,axis]-p
    values[np.abs(values)<1e-9]=1e-9
    sel=values[faces];use=(sel.min(axis=1)<0)&(sel.max(axis=1)>0)
    inds=faces[use];v=vertices[inds][:,:,list(plane_axes)];d=values[inds]
    hits=np.empty((len(inds),2,2));fill=np.zeros(len(inds),dtype=np.int8)
    for i,j in ((0,1),(1,2),(2,0)):
        mask=(d[:,i]>0)!=(d[:,j]>0);ids=np.flatnonzero(mask);q=d[mask,i]/(d[mask,i]-d[mask,j]);hits[ids,fill[ids]]=v[mask,i]+q[:,None]*(v[mask,j]-v[mask,i]);fill[ids]+=1
    assert (fill==2).all()
    adj=defaultdict(set);positions={};segments=set();keys=np.rint(hits*1_000_000).astype(np.int64)
    for pair,ends in zip(keys,hits):
        a,b=map(tuple,pair)
        if a==b:continue
        a,b=tuple(map(int,a)),tuple(map(int,b));k=(a,b) if a<b else (b,a)
        if k in segments:continue
        segments.add(k);adj[a].add(b);adj[b].add(a);positions[a]=ends[0];positions[b]=ends[1]
    contours=[]
    # Degree-one or branching ends first, then the closed manifold contours.
    nodes=sorted(adj,key=lambda k:(len(adj[k])==2,k))
    for start in nodes:
        while adj[start]:
            walk=[start];current=start
            while adj[current]:
                nxt=min(adj[current]);adj[current].remove(nxt);adj[nxt].remove(current);walk.append(nxt);current=nxt
                if current==start or len(adj[current])!=1:break
            closed=len(walk)>=4 and walk[-1]==walk[0];points=simplify([positions[i] for i in walk]);
            if len(points)>=(4 if closed else 2):contours.append((closed,points.tolist()))
    return contours,len(inds)


def room_contours(source,name,basis,origin,scale,x,z):
    bpy.ops.wm.open_mainfile(filepath=str(source),load_ui=False,use_scripts=False)
    coll=bpy.data.collections['Shell | '+name];scene=bpy.data.scenes.new('Section survey');holder=bpy.data.objects.new('Slice source',None);scene.collection.objects.link(holder);holder.instance_type='COLLECTION';holder.instance_collection=coll
    drawings=[[],[]];cross=[0,0];size=[np.full(3,np.inf),np.full(3,-np.inf)];nf=0
    try:
        with bpy.context.temp_override(scene=scene,view_layer=scene.view_layers[0]):
            deps=bpy.context.evaluated_depsgraph_get()
            for it in deps.object_instances:
                o=it.object
                if not it.is_instance or o.type!='MESH' or o.hide_render:continue
                me=o.data;me.calc_loop_triangles();xyz=np.empty(3*len(me.vertices),np.float32);me.vertices.foreach_get('co',xyz);M=np.asarray(it.matrix_world);vv=((xyz.reshape(-1,3)@M[:3,:3].T+M[:3,3])@basis.T-origin)*scale
                faces=np.empty(3*len(me.loop_triangles),np.int32);me.loop_triangles.foreach_get('vertices',faces);faces=faces.reshape(-1,3);nf+=len(faces)
                if not len(faces):continue
                size[0]=np.minimum(size[0],vv.min(0));size[1]=np.maximum(size[1],vv.max(0))
                for k,(axis,plane,other) in enumerate(((2,z,(0,1)),(0,x,(1,2)))):
                    paths,edges=linework(vv,faces,axis,plane,other);cross[k]+=edges
                    if paths:drawings[k].append(paths)
    finally:
        bpy.data.objects.remove(holder,do_unlink=True);bpy.data.scenes.remove(scene)
    return drawings,cross,nf,size


def prepare(base,rows,installed,name):
    p=base/'proxies'/(name+'.blend');sp=base/'measurements'/(name+'.depth.json');s=load(sp);r=installed[name];scale=s['installed_scale_m_per_proxy_unit'];actual=sha(p)
    if not scale or not s.get('installed_binding') or not(actual==r['proxy_sha256']==s['proxy_sha256']) or abs(scale-r['fit']['uniform_scale'])>1e-6 or s['installed_binding']['site_id']!=r['site_id'] or s['front']!=r['front']:
        raise ValueError('Proxy/depth/installation mismatch: '+name)
    registered=rows[name];assert registered['site']==r['site_id'] and s['id']==name
    return p,sp,s,r,registered


def make(room,base,output,rows,installed,placement_sha):
    p,sp,s,r,rr=prepare(base,rows,installed,room);ext=s['exterior'];lane,level,run=select_lanes(s);m=lambda a:a['installed_m']
    scale=s['installed_scale_m_per_proxy_unit'];x=m(lane['station_from_left']);z=m(level['height_above_mesh_bottom']);dims=[m(ext[k]) for k in ('width_left_to_right','depth_front_to_back','height')];widths={e['station_fraction']:m(e['outer_span']) for e in ext['width_sections_front_to_rear']}
    bod,cut,nf,bounds=room_contours(p,room,np.array(s['basis']['axes_in_proxy_blender_world']),np.array(s['basis']['projected_front_left_bottom_origin']),scale,x,z)
    assert min(cut)>0 and nf==s['triangle_count'],(room,cut,nf,s['triangle_count']);assert np.allclose(bounds[0],0,rtol=0,atol=.00035) and np.allclose(bounds[1],dims,rtol=0,atol=.00035),(room,bounds,dims)
    val=None if run is None else dict(start_m=m(run['start_from_front']),end_m=m(run['end_from_front']),length_m=m(run['sampled_clear_run']),sample_pitch_m=m(lane['sample_pitch']),minimum_headroom_m=m(run['minimum_clear_height']))
    if val:
        assert abs(val['length_m']-(val['end_m']-val['start_m']))<1e-5
        largest=m(s['interior']['largest_supported_lane_span']);assert abs(largest-val['length_m'])<=1e-5
    info=dict(room=room,site=rr['site'],campus=rr['campus'],proxy_sha256=s['proxy_sha256'],survey_sha256=sha(sp),placement_receipt_sha256=placement_sha,installed_scale_m_per_proxy_unit=scale,axis_basis=s['basis'],facade_axis=s['front'],dimensions_m=dict(zip(('width','outer_depth','height'),dims)),
              plan_height_m=z,longitudinal_station_m=x,longitudinal_station_fraction=lane['across_front_fraction'],selected_clear_run=val,
              projected_width_across_depth_m={str(k):widths[k] for k in (0,.05,.95,1)},exterior_edges_on_selected_lane_m=[m(lane['exterior_near_from_front']),m(lane['exterior_far_from_front'])],
              triangle_count=nf,cut_triangles={'plan':cut[0],'longitudinal':cut[1]},closed_contours=[sum(c for obj in view for c,_ in obj) for view in bod],
              geometry_method='Transformed triangles of the evaluated Blender shell collection intersected at both stated planes. Coordinates transformed by measured survey axes and uniform installed scale. Display line simplification tolerance 1.4 mm.',
              measurement='Maximum verified run among sampled lanes and heights. Values reference the envelope front plane. Widths at 5% and 95% include all projected exterior features, irrespective of plan cut height.')
    svg=drawing(info,bod);dest=output/room;dest.mkdir(parents=True,exist_ok=True)
    # Multiple independent mesh objects may be visited in different orders after library relocation.
    # Store hashes of the projected strokes only, so a public replay can reproduce painter's order.
    previous=dest/'section.json'
    if previous.is_file():
        prior=load(previous)
        if prior.get('proxy_sha256')==info['proxy_sha256'] and prior.get('survey_sha256')==info['survey_sha256'] and prior.get('svg_stroke_order_sha256'):
            svg=order_strokes(svg,prior['svg_stroke_order_sha256'])
    info['svg_stroke_order_sha256']=stroke_hashes(svg)
    pic=svg.encode();info['svg_sha256']=hashlib.sha256(pic).hexdigest()
    for name,content in [('section.svg',pic),('section.json',(json.dumps(info,indent=2)+'\n').encode())]:
        tmp=dest/(name+'.tmp');tmp.write_bytes(content);os.replace(tmp,dest/name)
    return info


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--root',type=Path,required=True,help='Room roster, measurements and proxy folder')
    parser.add_argument('--install',type=Path,help='Placement manifest; defaults to the assembly under --root')
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--rooms',nargs='+',help='Exact registered room IDs; default is the whole roster')
    arg=parser.parse_args(sys.argv[sys.argv.index('--')+1:]);base=arg.root;output=arg.output
    rows={r['id']:r for r in load(base/'roster.json')};ip=arg.install or base/'assembly/Observatory-Shells.install.json';ins=load(ip);installed={r['id']:r for r in ins['rooms']};names=arg.rooms or list(rows)
    assert set(rows)==set(installed) and len(names)==len(set(names)) and set(names)<=set(rows)
    placement_sha=sha(ip)
    for name in names:prepare(base,rows,installed,name)
    for name in names:
        info=make(name,base,output,rows,installed,placement_sha);print('SECTION',name,info['cut_triangles'],flush=True)

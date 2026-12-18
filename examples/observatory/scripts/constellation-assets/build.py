"""Build browser-ready campus room outlines and albedo atlases from verified original reductions."""
import argparse
import concurrent.futures
import hashlib
import io
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile
from urllib.parse import unquote

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

HERE = Path(__file__).resolve().parent


def sha(blob):
    return hashlib.sha256(blob).hexdigest()


def read_glb(data):
    magic, version, total, length, tag = struct.unpack_from('<4sIII4s', data)
    if (magic, version, total, tag) != (b'glTF', 2, len(data), b'JSON'):
        raise ValueError('Invalid GLB')
    end = 20 + length
    doc = json.loads(data[20:end])
    size, kind = struct.unpack_from('<I4s', data, end)
    if kind != b'BIN\0' or end + 8 + size != len(data):
        raise ValueError('Invalid GLB binary chunk')
    return doc, memoryview(data)[end+8:]


def accessor(doc, binary, index):
    row = doc['accessors'][index]
    view = doc['bufferViews'][row['bufferView']]
    dtype = np.dtype({5120:'i1',5121:'u1',5122:'<i2',5123:'<u2',5125:'<u4',5126:'<f4'}[row['componentType']])
    count = {'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}[row['type']]
    offset = view.get('byteOffset',0) + row.get('byteOffset',0)
    out = np.ndarray((row['count'],count),dtype=dtype,buffer=binary,offset=offset,
                     strides=(view.get('byteStride',dtype.itemsize*count),dtype.itemsize))
    if row.get('normalized'):
        return np.maximum(out.astype('f')/np.iinfo(dtype).max, -1)
    return out


def extract(model, receipt, work):
    doc, buf = read_glb(model)
    nodes = doc['nodes']
    if len(nodes) != 1 or len(doc['meshes']) != 1 or len(doc['meshes'][0]['primitives']) != 1:
        raise ValueError('Expected one original Tripo room mesh')
    node = nodes[0]
    if node.keys() & {'matrix','scale','rotation','children'}:
        raise ValueError('Unexpected transform in original reduction')
    primitive = doc['meshes'][node['mesh']]['primitives'][0]
    attrs = primitive['attributes']
    xyz = accessor(doc,buf,attrs['POSITION']).astype('f')
    xyz += np.asarray(node.get('translation',[0,0,0]),'f')
    bounds = np.array([xyz.min(0),xyz.max(0)])
    if not np.allclose(bounds,receipt['bounds'],atol=2e-6,rtol=0):
        raise ValueError('Position frame disagrees with original reduction receipt')
    idx = accessor(doc,buf,primitive['indices']).astype('<u4').ravel()
    if len(idx) != receipt['triangles']*3:
        raise ValueError('Source triangle count differs')
    xyz.tofile(work/'position'); idx.tofile(work/'index')
    accessor(doc,buf,attrs['TEXCOORD_0']).astype('<f4').tofile(work/'uv')
    pbr = doc['materials'][primitive['material']]['pbrMetallicRoughness']
    if pbr.get('baseColorFactor',[1,1,1,1]) != [1,1,1,1]:
        raise ValueError('Original albedo factor requires color transfer')
    view = doc['bufferViews'][doc['images'][doc['textures'][pbr['baseColorTexture']['index']]['source']]['bufferView']]
    start = view.get('byteOffset',0)
    jpeg = buf[start:start+view['byteLength']]
    if sha(jpeg) != receipt['maps']['baseColor']:
        raise ValueError('Source albedo digest differs')
    tex = Image.open(io.BytesIO(jpeg)).convert('RGB')
    (work/'source-rgb').write_bytes(tex.tobytes())
    return tex.size


def compress_normals(xyz,uv,tri):
    # Smooth adjoining surfaces up to 40 degrees. Keep broader architectural creases sharp.
    p = xyz[tri]
    faces = np.cross(p[:,1]-p[:,0],p[:,2]-p[:,0])
    lengths = np.linalg.norm(faces,axis=1)
    units = faces/np.maximum(lengths[:,None],1e-16)
    unique, ids = np.unique(xyz,axis=0,return_inverse=True)
    adj = [[] for _ in unique]
    for f, vertices in enumerate(ids[tri]):
        for v in vertices: adj[v].append(f)
    corner = np.empty((len(tri),3,3),'i1')
    for f, vertices in enumerate(ids[tri]):
        for c,v in enumerate(vertices):
            ns = np.asarray(adj[v])
            n = faces[ns[units[ns]@units[f]>.766]].sum(0)
            corner[f,c] = np.rint(127*n/max(np.linalg.norm(n),1e-15)).astype('i1')
    flat = tri.ravel()
    unique_idx, index = np.unique(np.column_stack([flat,corner.reshape(-1,3)]),axis=0,return_inverse=True)
    return xyz[unique_idx[:,0]], uv[unique_idx[:,0]], unique_idx[:,1:].astype('i1'), index.astype('<u2')


def build_room(room, source, args):
    rid = room['id']
    with (args.originals/rid/'Tripo-model'/(rid+'.glb')).open('rb') as raw:
        if hashlib.file_digest(raw,'sha256').hexdigest() != source['original_sha256']:
            raise ValueError(f'{rid}: original GLB provenance mismatch')
    close = (args.inputs/unquote(source['file'])).read_bytes()
    if sha(close) != source['sha256']:
        raise ValueError(f'{rid}: close-view reduction changed')
    with tempfile.TemporaryDirectory(dir=args.work) as td:
        work = Path(td)
        dims = extract(close,source,work)
        subprocess.run(['node',str(HERE/'reduce.cjs'),str(work),str(args.triangles),str(args.size)],check=True)
        # Supersample at twice atlas resolution so neighboring color samples are filtered before mipmapping.
        size = args.size*2
        subprocess.run([str(args.baker),str(work),str(size),str(dims[0]),str(dims[1])],check=True)
        raw = np.fromfile(work/'baked-rgba','u1').reshape(size,size,4)
        empty = raw[:,:,3]==0
        if empty.all(): raise ValueError('Baked atlas has no coverage')
        nearest = distance_transform_edt(empty,return_distances=False,return_indices=True)
        rgb = raw[nearest[0],nearest[1],:3]
        image = Image.fromarray(rgb).resize((args.size,args.size),Image.Resampling.LANCZOS)
        output = io.BytesIO(); image.save(output,format='JPEG',quality=81,subsampling=0,optimize=True)
        xyz = np.fromfile(work/'low-position','<f4').reshape(-1,3)
        uv = np.fromfile(work/'low-uv','<f4').reshape(-1,2)
        tri = np.fromfile(work/'low-index','<u4').reshape(-1,3)
        xyz,uv,normals,indices = compress_normals(xyz,uv,tri)
        if len(xyz)>65535: raise ValueError('LOD exceeds unsigned-short index range')
        props = json.loads((work/'simplification.json').read_text())
        bounds = np.array([xyz.min(0),xyz.max(0)])
        orig = np.asarray(source['original_bounds'])
        delta = float(np.abs(bounds-orig).max())
        if delta>np.ptp(orig,axis=0).max()*.035:
            raise ValueError(f'{rid}: silhouette bounds drift {delta:.6f}')
        record = {'id':rid,'campus':room['site'].split('-')[1], 'triangles':len(indices)//3,
                  'bounds':bounds.tolist(),'originalBounds':orig.tolist(),'maximumBoundsChange':delta,
                  'sourceSha256':source['original_sha256'],'closeSha256':source['sha256'],
                  'relativeSimplificationError':props['relativeError']}
        return {'record':record,'xyz':xyz,'uv':np.rint(uv*65535).clip(0,65535).astype('<u2'),
                'normal':normals,'index':indices,'jpeg':output.getvalue()}


class Bundle:
    def __init__(self,textured):
        self.textured=textured
        self.doc={'asset':{'version':'2.0','generator':'SPAWN constellation overview'},
                  'scene':0,'scenes':[{'nodes':[]}],'nodes':[],'meshes':[],'accessors':[],'bufferViews':[],
                  'extensionsUsed':['KHR_mesh_quantization'],'extensionsRequired':['KHR_mesh_quantization']}
        self.binary=bytearray()
        if textured:
            self.doc.update(materials=[],images=[],textures=[],samplers=[{'magFilter':9729,'minFilter':9987,'wrapS':33071,'wrapT':33071}])

    def view(self,data,**kwargs):
        b=self.binary
        b.extend(b'\0'*(-len(b)%4))
        row={'buffer':0,'byteOffset':len(b),'byteLength':len(data),**kwargs}
        self.doc['bufferViews'].append(row); b.extend(data)
        return len(self.doc['bufferViews'])-1

    def attr(self,arr,kind,components,**kwargs):
        stride=kwargs.pop('stride',None)
        if stride: view=self.view(arr.tobytes(),target=34962,byteStride=stride)
        else: view=self.view(arr.tobytes(),target=34963 if components=='SCALAR' else 34962)
        self.doc['accessors'].append({'bufferView':view,'componentType':kind,'type':components,'count':len(arr),**kwargs})
        return len(self.doc['accessors'])-1

    def room(self,room):
        rec=room['record'];rid=rec['id'];xyz=room['xyz'];n=room['normal'];idx=room['index']
        pos=self.attr(xyz,5126,'VEC3',min=rec['bounds'][0],max=rec['bounds'][1])
        padded=np.column_stack([n,np.zeros(len(n),'i1')]).astype('i1')
        normal=self.attr(padded,5120,'VEC3',stride=4,normalized=True)
        prim={'attributes':{'POSITION':pos,'NORMAL':normal},'indices':self.attr(idx,5123,'SCALAR')}
        if self.textured:
            prim['attributes']['TEXCOORD_0']=self.attr(room['uv'],5123,'VEC2',normalized=True)
            i=len(self.doc['images'])
            self.doc['images'].append({'bufferView':self.view(room['jpeg']),'mimeType':'image/jpeg'})
            self.doc['textures'].append({'source':i,'sampler':0})
            self.doc['materials'].append({'name':rid,'doubleSided':True,'pbrMetallicRoughness':{
                'baseColorTexture':{'index':i},'metallicFactor':0,'roughnessFactor':.87}})
            prim['material']=i
        i=len(self.doc['nodes'])
        self.doc['meshes'].append({'name':rid,'primitives':[prim]})
        self.doc['nodes'].append({'name':rid,'mesh':i,'extras':{'roomId':rid}})
        self.doc['scenes'][0]['nodes'].append(i)

    def save(self,path):
        self.doc['buffers']=[{'byteLength':len(self.binary)}]
        js=json.dumps(self.doc,ensure_ascii=False,separators=(',',':')).encode()
        js+=b' '*(-len(js)%4);self.binary.extend(b'\0'*(-len(self.binary)%4))
        blob=struct.pack('<4sIII4s',b'glTF',2,28+len(js)+len(self.binary),len(js),b'JSON')+js+struct.pack('<I4s',len(self.binary),b'BIN\0')+self.binary
        path.parent.mkdir(parents=True,exist_ok=True)
        tmp=path.with_suffix('.pending');tmp.write_bytes(blob);tmp.replace(path)
        return {'file':path.name,'bytes':len(blob),'sha256':sha(blob)}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for key in ('roster','inputs','originals','out','untextured','work'):
        parser.add_argument('--'+key,required=True,type=Path)
    parser.add_argument('--ids',nargs='*',help='Run an isolated subset into separate output directories.')
    parser.add_argument('--triangles',type=int,default=1800)
    parser.add_argument('--size',type=int,default=256)
    parser.add_argument('--jobs',type=int,choices=(1,2),default=2)
    args=parser.parse_args()
    args.work.mkdir(parents=True,exist_ok=True);args.out.mkdir(parents=True,exist_ok=True)
    args.baker=(args.work/'constellation-bake').resolve()
    subprocess.run(['c++','-O3','-std=c++17',str(HERE/'bake.cpp'),'-o',str(args.baker)],check=True)
    roster=sorted(json.loads(args.roster.read_text()),key=lambda r:r['site'])
    if args.ids:
        roster=[r for r in roster if r['id'] in args.ids]
        if len(roster)!=len(set(args.ids)):raise ValueError('Subset includes an unknown room')
    receipt=json.loads((args.inputs/'rooms.json').read_text())
    public=Bundle(False);campuses={};rooms={}
    for campus in sorted({r['site'].split('-')[1] for r in roster}):
        entries=[r for r in roster if r['site'].split('-')[1]==campus]
        pack=Bundle(True)
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as pool:
            for f in [pool.submit(build_room,r,receipt[r['id']],args) for r in entries]:
                room=f.result();pack.room(room);public.room(room)
                record=room['record'];rid=record.pop('id')
                rooms[rid]={**record,'node':rid,'file':f'campus-{campus}.glb'}
                print('Pack',rid,record['triangles'],round(record['maximumBoundsChange'],6),flush=True)
        campuses[campus]=pack.save(args.out/f'campus-{campus}.glb')
    fallback=public.save(args.untextured/'overview-geometry.glb')
    index={'schemaVersion':1,'coordinateSystem':'Source glTF Y-up, baked source-node transform, no site placement',
           'textureSize':args.size,'campuses':campuses,'rooms':rooms}
    (args.out/'overview-index.json').write_text(json.dumps(index,ensure_ascii=False,indent=2)+'\n')
    print('Wrote',len(rooms),'room nodes;',sum(f['bytes'] for f in campuses.values()),'textured bytes;',fallback['bytes'],'geometry-only bytes.',flush=True)

if __name__=='__main__':
    main()

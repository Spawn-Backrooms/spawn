"""Verify campus downloads and the geometry-only mirror without launching a renderer."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import sys
sys.dont_write_bytecode = True
import numpy as np
from PIL import Image
from build import read_glb, accessor


def mesh_map(doc):
    if doc['scenes'][doc['scene']]['nodes']!=list(range(len(doc['nodes']))):
        raise ValueError('Expected one direct scene child per room')
    result={}
    for node in doc['nodes']:
        if set(node)!={'name','mesh','extras'} or node['extras']!={'roomId':node['name']}:
            raise ValueError('Missing identity node or unexpected placement transform')
        rid=node['name']
        if rid in result:raise ValueError('Duplicate room node')
        mesh=doc['meshes'][node['mesh']]
        if mesh['name']!=rid or len(mesh['primitives'])!=1:raise ValueError('Invalid room primitive')
        result[rid]=mesh['primitives'][0]
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--assets',type=Path,required=True)
    parser.add_argument('--untextured',type=Path,required=True)
    parser.add_argument('--report',type=Path,required=True)
    args=parser.parse_args()
    index=json.loads((args.assets/'overview-index.json').read_text())
    source=json.loads((args.assets/'rooms.json').read_text())
    if set(index['rooms'])!=set(source):raise ValueError('Room roster differs')
    pub_bytes=args.untextured.read_bytes();pdoc,pbin=read_glb(pub_bytes)
    forbidden={'images','textures','samplers','materials','cameras','lights'}
    if forbidden.intersection(pdoc):raise ValueError('Public fallback has a surface asset')
    public=mesh_map(pdoc);seen=set();triangle_count=0;total_size=0;campus_files=[]
    for campus,record in index['campuses'].items():
        data=(args.assets/record['file']).read_bytes()
        if hashlib.sha256(data).hexdigest()!=record['sha256'] or len(data)!=record['bytes']:
            raise ValueError('Campus download integrity failed')
        doc,binary=read_glb(data);rooms=mesh_map(doc)
        for rid,prim in rooms.items():
            entry=index['rooms'][rid];base=source[rid]
            if rid in seen or entry['campus']!=campus or entry['file']!=record['file'] or entry['node']!=rid:
                raise ValueError('Duplicate room or unexpected campus')
            if entry['sourceSha256']!=base['original_sha256'] or entry['closeSha256']!=base['sha256']:
                raise ValueError('Original model provenance failed')
            seen.add(rid)
            pm=public[rid]
            if set(pm['attributes'])!={'POSITION','NORMAL'} or 'material' in pm:
                raise ValueError('Public fallback has a nongeometry attribute')
            for key in ['POSITION','NORMAL','indices']:
                ia=prim['indices'] if key=='indices' else prim['attributes'][key]
                ib=pm['indices'] if key=='indices' else pm['attributes'][key]
                if not np.array_equal(accessor(doc,binary,ia),accessor(pdoc,pbin,ib)):
                    raise ValueError('Public geometry differs for '+rid)
            xyz=accessor(doc,binary,prim['attributes']['POSITION'])
            idx=accessor(doc,binary,prim['indices'])
            if idx.size!=entry['triangles']*3 or idx.max()>=len(xyz) or not np.isfinite(xyz).all():
                raise ValueError('Invalid mesh indices or vertices')
            if not np.allclose([xyz.min(0),xyz.max(0)],entry['bounds'],rtol=0,atol=1e-7):
                raise ValueError('Room coordinates changed')
            pbr=doc['materials'][prim['material']]['pbrMetallicRoughness']
            ref=doc['textures'][pbr['baseColorTexture']['index']]
            im=doc['images'][ref['source']]
            if set(im)!={'mimeType','bufferView'} or im['mimeType']!='image/jpeg':raise ValueError('External or unexpected image')
            bv=doc['bufferViews'][im['bufferView']];start=bv.get('byteOffset',0)
            with Image.open(io.BytesIO(binary[start:start+bv['byteLength']])) as jpeg:
                jpeg.load()
                if jpeg.size!=(index['textureSize'],index['textureSize']) or jpeg.getexif():
                    raise ValueError('Wrong image size or unexpected metadata')
            triangle_count+=entry['triangles']
        total_size+=len(data);campus_files.append({**record,'rooms':len(rooms)})
    if seen!=set(index['rooms']) or seen!=set(public):raise ValueError('Missing room')
    report={'verifiedRooms':len(seen),'triangles':triangle_count,'texturedBytes':total_size,
            'campuses':campus_files,'geometryOnlyBytes':len(pub_bytes),
            'geometryOnlySha256':hashlib.sha256(pub_bytes).hexdigest(),'identicalPositionsNormalsAndIndices':True,
            'noTexturesUvsVertexColorsOrMaterialsInGeometryOnlyGlb':True}
    args.report.write_text(json.dumps(report,indent=2)+'\n')
    print(f'Verified {len(seen)} rooms, {triangle_count:,} triangles and {total_size:,} textured bytes.')


if __name__=='__main__':
    main()

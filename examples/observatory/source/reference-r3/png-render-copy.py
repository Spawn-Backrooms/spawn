"""Create a render-only GLB copy with identical decoded image pixels.

Web delivery retains the source master parts unchanged. Blender's importer uses
PNG through core glTF; WebP extension inputs are expanded losslessly here.
"""
import sys,json,struct,io,hashlib
from pathlib import Path
from PIL import Image

src,out=map(Path,sys.argv[1:3]); raw=src.read_bytes()
n=struct.unpack_from('<I',raw,12)[0]; data=json.loads(raw[20:20+n]); binary=bytearray(raw[28+n:])
report=[]
for index,image in enumerate(data.get('images',[])):
    if image.get('mimeType')!='image/webp': continue
    view=data['bufferViews'][image['bufferView']]
    blob=bytes(binary[view.get('byteOffset',0):view.get('byteOffset',0)+view['byteLength']])
    original=Image.open(io.BytesIO(blob)).convert('RGBA')
    stream=io.BytesIO(); original.save(stream,format='PNG',compress_level=6); png=stream.getvalue()
    check=Image.open(io.BytesIO(png)).convert('RGBA')
    assert original.tobytes()==check.tobytes()
    binary.extend(b'\0'*((-len(binary))%4)); offset=len(binary); binary.extend(png)
    image['mimeType']='image/png'; image['bufferView']=len(data['bufferViews'])
    data['bufferViews'].append({'buffer':0,'byteOffset':offset,'byteLength':len(png)})
    report.append({'image':index,'size':original.size,'pixelsSHA256':hashlib.sha256(original.tobytes()).hexdigest()})
for texture in data.get('textures',[]):
    ext=texture.get('extensions',{}).pop('EXT_texture_webp',None)
    if ext: texture['source']=ext['source']
    if 'extensions' in texture and not texture['extensions']: del texture['extensions']
for key in ['extensionsUsed','extensionsRequired']:
    if key in data:
        data[key]=[v for v in data[key] if v!='EXT_texture_webp']
        if not data[key]:del data[key]
data['buffers']=[{'byteLength':len(binary)}]
js=json.dumps(data,separators=(',',':')).encode(); js+=b' '*((-len(js))%4)
binary+=b'\0'*((-len(binary))%4)
out.write_bytes(struct.pack('<III',0x46546c67,2,28+len(js)+len(binary))+struct.pack('<II',len(js),0x4e4f534a)+js+struct.pack('<II',len(binary),0x004e4942)+binary)
print(json.dumps({'renderCopy':str(out),'pixelChecks':report}))

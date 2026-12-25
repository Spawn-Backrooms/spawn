import hashlib,json,re,sys
from pathlib import Path
p=Path(sys.argv[1])
target=p/'web/reference'
src=target/'scene.js'
source=src.read_text()
def add(a,b):
 global source
 assert source.count(a)==1,a
 source=source.replace(a,b)
add("import * as THREE from '../vendor/three.module.js';","import * as THREE from '../vendor/three.module.js';\nimport { makeReferenceArt } from './reference-art-r6.mjs';")
add('  const assetScenes = new Map();','  const assetScenes = new Map();\n  const art = makeReferenceArt(THREE);\n  const authoredInstances = new Set(payload.instances.map(row => row.id));')
add("    const light = new THREE.PointLight(row.color || '#ffd3a3', row.intensity ?? 1, row.distance ?? 0, row.decay ?? 2);", "    const authored = new THREE.Color(row.color || '#ffd3a3');\n    const light = new THREE.PointLight(authored, (row.intensity ?? 1) * .58, row.distance ?? 0, row.decay ?? 2);")
add('thinGlassMaterials.optimize(practicalLightMaterials.optimize(material), instance.assetId)','thinGlassMaterials.optimize(practicalLightMaterials.optimize(art.material(instance.assetId, object.name, material)), instance.assetId)')
add('      placed.add(copy); scene.add(placed); instanceCount++;','      placed.add(copy); art.silhouette(instance, placed, copy); scene.add(placed); instanceCount++;')
add("      if (kind === 'work') {","      if (kind === 'work') {\n        art.endpoints(route, groups.work, authoredInstances);")
add('          canvas: { width: canvas.width, height: canvas.height },','          art: art.evidence(),\n          canvas: { width: canvas.width, height: canvas.height },')
(target/'scene-art-r6.mjs').write_text(source)
(target/'reference-art-r6.mjs').write_bytes((Path(__file__).parent/'reference-art-r6.mjs').read_bytes())
assets={'grain':['assets/reference-r3/grain-room-r3.glb'],'kit':['assets/reference-r3/cluster-kit-r3.glb'],'masters':[f'assets/cluster-02-web.part{i:02d}.bin' for i in range(1,4)]}
pins={file:hashlib.sha256((p/'web'/file).read_bytes()).hexdigest() for files in assets.values() for file in files}
s=(target/'scene-r3.json').read_bytes()
pins['reference/scene-r3.json']=hashlib.sha256(s).hexdigest()
master=b''.join((p/'web'/file).read_bytes() for file in assets['masters'])
assert hashlib.sha256(master).hexdigest()==next(r['sha256'] for r in json.loads(s)['assets'] if r['id']=='masters')
html="""<!doctype html><html><meta charset="utf-8"><title>GRAIN exact-source art study</title>
<style>html,body,#host{margin:0;width:100%;height:100%;overflow:hidden;background:#101b22}canvas{display:block}</style><div id="host"></div>
<script type="module">
const params=new URLSearchParams(location.search);
const art=params.get('art')==='1';
const {createReferenceScene}=await import(art?'./scene-art-r6.mjs':'./scene.js');
const pins=__PINS__, assets=__ASSETS__;
async function read(file){
 const r=await fetch('../'+file,{cache:'no-store'}); if(!r.ok) throw Error(file+' '+r.status);
 const b=await r.arrayBuffer(); const h=[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
 if(h!==pins[file]) throw Error('Input hash mismatch '+file); return b;
}
try{
 const payload=JSON.parse(new TextDecoder().decode(await read('reference/scene-r3.json')));
 const loadVerifiedAsset=async (arg) => {
  const id=typeof arg==='string'?arg:arg.id;
  const a=await Promise.all(assets[id].map(read)), b=new Uint8Array(a.reduce((sum,p)=>sum+p.byteLength,0));
  let at=0;for(const part of a){b.set(new Uint8Array(part),at);at+=part.byteLength;}
  return b.buffer;
 };
 const viewer=await createReferenceScene({host:document.querySelector('#host'),payload,loadVerifiedAsset,onError:e=>{window.fail=String(e);}});
 window.viewer=viewer; document.body.dataset.ready='true';
}catch(e){window.fail=String(e.stack||e); document.body.dataset.ready='error';}
</script>"""
(target/'art-r6-preview.html').write_text(html.replace('__PINS__',json.dumps(pins)).replace('__ASSETS__',json.dumps(assets)))

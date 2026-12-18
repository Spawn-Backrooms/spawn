import { splitModel } from './split-model.mjs';
/** Reproducible web delivery copy; authoring masters are never modified. */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, weld, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import { Matrix4, Vector3, Quaternion } from 'three';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceRoot = path.resolve(process.argv[2] || path.join(project, 'authoring'));
const sourcePath = path.join(sourceRoot, 'spawn-family-02/cluster-02.glb');
const manifestPath = path.join(sourceRoot, 'spawn-family-02/cluster-02-manifest.json');
const out = path.join(project, 'web/assets');
await fs.mkdir(out, {recursive:true});
await fs.mkdir(path.join(project, 'qa'), {recursive:true});
const sourceBytes = await fs.readFile(sourcePath);
const sourceSHA256 = crypto.createHash('sha256').update(sourceBytes).digest('hex');
const sourceJSONLength = sourceBytes.readUInt32LE(12);
const gltf = JSON.parse(sourceBytes.subarray(20, 20 + sourceJSONLength).toString('utf8'));
const binary = sourceBytes.subarray(28 + sourceJSONLength);
const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
const sourceNodes = gltf.nodes;
const parents = new Map();
sourceNodes.forEach((n, i) => (n.children || []).forEach(c => parents.set(c, i)));
const matrices = new Map();
function worldMatrix(index) {
  if (matrices.has(index)) return matrices.get(index);
  const node = sourceNodes[index];
  const local = node.matrix ? new Matrix4().fromArray(node.matrix) : new Matrix4().compose(
    new Vector3().fromArray(node.translation || [0,0,0]),
    new Quaternion().fromArray(node.rotation || [0,0,0,1]),
    new Vector3().fromArray(node.scale || [1,1,1])
  );
  const world = parents.has(index) ? worldMatrix(parents.get(index)).clone().multiply(local) : local;
  matrices.set(index,world); return world;
}
function rawAccessor(index) {
  const a = gltf.accessors[index], v = gltf.bufferViews[a.bufferView];
  const width = {SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[a.type];
  const bytes = {5120:1,5121:1,5122:2,5123:2,5125:4,5126:4}[a.componentType];
  const stride = v.byteStride || width * bytes;
  const start = (v.byteOffset || 0) + (a.byteOffset || 0);
  const readers = {5120:'readInt8',5121:'readUInt8',5122:'readInt16LE',5123:'readUInt16LE',5125:'readUInt32LE',5126:'readFloatLE'};
  return {count:a.count, get:(i) => Array.from({length:width}, (_,j) => binary[readers[a.componentType]](start + i*stride + j*bytes))};
}
function emptyBounds() { return {min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]}; }
function extend(bounds,p) { for(let i=0;i<3;i++){bounds.min[i]=Math.min(bounds.min[i],p[i]);bounds.max[i]=Math.max(bounds.max[i],p[i]);} }
function sourceBoundsForNode(index) {
  const bounds=emptyBounds(); let triangles=0;
  function visit(i) {
    const node=sourceNodes[i];
    if(node.mesh !== undefined) for(const primitive of gltf.meshes[node.mesh].primitives){
      const positions=rawAccessor(primitive.attributes.POSITION); const matrix=worldMatrix(i);
      for(let k=0;k<positions.count;k++)extend(bounds,new Vector3().fromArray(positions.get(k)).applyMatrix4(matrix).toArray());
      triangles += (primitive.indices !== undefined ? gltf.accessors[primitive.indices].count : positions.count)/3;
    }
    (node.children||[]).forEach(visit);
  }
  visit(index);return {bounds,triangles};
}
const buildingCopy = {
  'splice-01': {role:'Film / editorial room',description:'An open editing room with a working desk, storyboard wall, archive and four physical connection ports.',features:['Editing room and storyboard wall','Archive, desk and production equipment','Independent input, output, economic and policy ports']},
  'dome-01': {role:'Coordination chamber',description:'A six-seat collaboration space beneath a triangulated glass canopy. Proposed meeting point for incoming work and synthesis.',features:['Geodesic canopy with inset glazing','Six-seat collaboration interior','Underslung copper service manifold']},
  'pyramid-01': {role:'Policy terraces',description:'A terraced stone structure with a continuous stair, upper chamber and two furnished lower bays. Proposed home for review and policy.',features:['Seven terraces and a 21-riser stair','Upper chamber and furnished lower bays','Service annex and copper loops']},
  'tower-01': {role:'Infrastructure stack',description:'Three staggered service volumes around an exposed structural spine, with a maintenance room, server drawers and a green beacon.',features:['Three staggered service volumes','Maintenance room and server drawers','Copper risers, antennae and beacon']}
};
const portDescriptions = {
  IN:'Incoming work attachment', OUT:'Outgoing work attachment',
  ECON:'Economic connection attachment', GOV:'Policy and permission attachment'
};
const buildings=Object.keys(buildingCopy).map(id=>{
  const index=sourceNodes.findIndex(n=>n.name===`INSTANCE_${id}`);
  const {bounds,triangles}=sourceBoundsForNode(index);
  const ports=Object.fromEntries(['IN','OUT','ECON','GOV'].map(key=>{
    const node=`${id}::Anchor_${key}`; const nodeIndex=sourceNodes.findIndex(n=>n.name===node);
    const matrix=worldMatrix(nodeIndex);
    return [key,{node,label:key,description:portDescriptions[key],position:new Vector3().setFromMatrixPosition(matrix).toArray(),direction:new Vector3(0,1,0).transformDirection(matrix).toArray()}];
  }));
  return {id,label:id.toUpperCase(),node:`INSTANCE_${id}`,surfaceNode:`${id}::Surfaces`,...buildingCopy[id],roleStatus:'Proposed design role',center:bounds.min.map((v,i)=>(v+bounds.max[i])/2),bounds,triangles,ports};
});
const buildingMap=Object.fromEntries(buildings.map(b=>[b.id,b]));
const toGLTF=p=>[p[0],p[2],-p[1]];
function workCurve(a,b,ad,bd){
  const start=new Vector3().fromArray(a),end=new Vector3().fromArray(b);
  const lead=Math.min(4,Math.max(2.3,start.distanceTo(end)*.2));
  return [a,start.clone().addScaledVector(new Vector3().fromArray(ad),lead).add(new Vector3(0,.8,0)).toArray(),end.clone().addScaledVector(new Vector3().fromArray(bd),lead).add(new Vector3(0,.8,0)).toArray(),b];
}
const workRoutes=manifest.connections.filter(c=>c.kind==='work').map((c,i)=>{
  const source=c.source.split('::')[0],target=c.destination.split('::')[0];
  // The original cubic uses manifest anchor positions, with +0.8m world lift.
  const points=workCurve(toGLTF(c.from_blender),toGLTF(c.to_blender),buildingMap[source].ports.OUT.direction,buildingMap[target].ports.IN.direction);
  return {id:`work-${i+1}`,node:`WORK_ROUTE_${i+1}`,source,target,sourcePort:'OUT',targetPort:'IN',points,meaning:'Proposed work exchange',evidence:'Illustrative; no observed delivery'};
});
const economicLinks=manifest.connections.filter(c=>c.kind==='economic_attachment').map((c,i)=>{
  const source=c.source.split('::')[0],target=c.destination.split('::')[0];
  const a=new Vector3().fromArray(c.from_blender),b=new Vector3().fromArray(c.to_blender),delta=b.clone().sub(a);
  const side=new Vector3(-delta.y,delta.x,0).normalize(); const sag=Math.min(6,Math.max(2.2,delta.length()*.19));
  const curves=Array.from({length:3},(_,lane)=>{
    const aa=a.clone().addScaledVector(side,(lane-1)*.16),bb=b.clone().addScaledVector(side,(lane-1)*.16);
    const p1=aa.clone().addScaledVector(delta,.27).add(new Vector3(0,0,-sag)),p2=aa.clone().addScaledVector(delta,.73).add(new Vector3(0,0,-sag));
    return {node:`ECON_CABLE_${i+1}_${lane+1}`,points:[aa,p1,p2,bb].map(p=>toGLTF(p.toArray()))};
  });
  return {id:`econ-${i+1}`,source,target,sourcePort:'ECON',targetPort:'ECON',nodes:curves.map(c=>c.node),curves,meaning:'Proposed economic attachment',evidence:'Illustrative; no balances, payment amounts or settlement claims'};
});

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const document=await io.read(sourcePath);
// Geometry remains full-detail: no decimation, simplification, joining or pruning.
// Every original named anchor and building group remains available for inspection.
await document.transform(dedup(),weld(),meshopt({encoder:MeshoptEncoder,level:'medium',quantizePosition:16,quantizeNormal:14,quantizeTexcoord:16,quantizeColor:12,quantizeWeight:16}));
for(const texture of document.getRoot().listTextures()){
  const encoded=await sharp(texture.getImage()).webp({lossless:true,effort:6}).toBuffer();
  texture.setImage(encoded).setMimeType('image/webp');
}
// A required WebP extension is emitted so decoders can identify the image type.
const {EXTTextureWebP}=await import('@gltf-transform/extensions');
document.createExtension(EXTTextureWebP).setRequired(true);
const webPath=path.join(out,'cluster-02-web.glb');
await io.write(webPath,document);
await sharp(path.join(sourceRoot,'spawn-family-02/cluster-02-hero.png')).resize({width:1600,withoutEnlargement:true}).jpeg({quality:89,mozjpeg:true}).toFile(path.join(out,'cluster-poster.jpg'));

// Reopen the delivered bytes, including decompression, for structural checks.
const decoded=await io.read(webPath);
const decodedRoot=decoded.getRoot();
const issues=[];
const texturePixelChecks=[];
let decodedTextureBytesRGBA=0;
for(const texture of decodedRoot.listTextures()){
  const original=gltf.images.find(image=>image.name===texture.getName());
  if(!original){issues.push(`Unknown texture ${texture.getName()}`);continue;}
  const view=gltf.bufferViews[original.bufferView];
  const originalEncoded=binary.subarray(view.byteOffset||0,(view.byteOffset||0)+view.byteLength);
  const before=await sharp(originalEncoded).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const after=await sharp(texture.getImage()).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const identical=before.data.equals(after.data)&&before.info.width===after.info.width&&before.info.height===after.info.height;
  decodedTextureBytesRGBA+=after.data.length;
  texturePixelChecks.push({name:texture.getName(),width:after.info.width,height:after.info.height,decodedPixelsIdentical:identical});
  if(!identical)issues.push(`Texture pixels changed ${texture.getName()}`);
}
const decodedNodes=new Map(decodedRoot.listNodes().map(n=>[n.getName(),n]));
const decodedMaterials=new Map(decodedRoot.listMaterials().map(m=>[m.getName(),m]));
let decodedTriangles=0;
for(const n of decodedRoot.listNodes())if(n.getMesh())for(const p of n.getMesh().listPrimitives())decodedTriangles+=(p.getIndices()?.getCount()??p.getAttribute('POSITION').getCount())/3;
if(decodedTriangles!==manifest.evaluated_triangles)issues.push(`Triangle count changed: ${decodedTriangles}`);
let maxAnchorError=0;
for(const b of buildings)for(const port of Object.values(b.ports)){
  const node=decodedNodes.get(port.node);
  if(!node){issues.push(`Missing anchor ${port.node}`);continue;}
  const actual=new Vector3().setFromMatrixPosition(new Matrix4().fromArray(node.getWorldMatrix())).toArray();
  const error=Math.hypot(...actual.map((x,i)=>x-port.position[i]));maxAnchorError=Math.max(maxAnchorError,error);
  if(error>1e-5)issues.push(`Anchor shifted ${port.node}: ${error}`);
}
for(const b of buildings){
  const node=decodedNodes.get(b.node);
  if(!node||node.getExtras().asset_id!==b.id)issues.push(`Missing building identity ${b.id}`);
}
for(const name of [...workRoutes.map(r=>r.node),...economicLinks.flatMap(r=>r.nodes)])if(!decodedNodes.has(name))issues.push(`Missing route ${name}`);
const expectedGreen=[0.07227185368537903,1,0.3967552185058594];
for(const material of decodedRoot.listMaterials()){
  const e=material.getEmissiveFactor();
  if(e.some(v=>v>0)&&e.some((v,i)=>Math.abs(v-expectedGreen[i])>1e-6))issues.push(`Non-SPAWN emitter ${material.getName()}`);
  if(/copper/i.test(material.getName())&&e.some(v=>v!==0))issues.push('Copper gained emission');
}
// Match scalar material properties that are relevant to preservation of the source.
for(const original of gltf.materials){
  const current=decodedMaterials.get(original.name);if(!current){issues.push(`Lost material ${original.name}`);continue;}
  const base=original.pbrMetallicRoughness?.baseColorFactor||[1,1,1,1];
  if(current.getBaseColorFactor().some((v,i)=>Math.abs(v-base[i])>1e-7))issues.push(`Base color changed ${original.name}`);
}
function decodedBounds(node){
  const bounds=emptyBounds();
  node.traverse(n=>{if(n.getMesh())for(const p of n.getMesh().listPrimitives()){
    const pos=p.getAttribute('POSITION'),matrix=new Matrix4().fromArray(n.getWorldMatrix());
    for(let i=0;i<pos.getCount();i++)extend(bounds,new Vector3().fromArray(pos.getElement(i,[])).applyMatrix4(matrix).toArray());
  }});return bounds;
}
const boundDeltas={};let maxBoundsError=0;
for(const b of buildings){
  const actual=decodedBounds(decodedNodes.get(b.node));
  const error=Math.max(...['min','max'].flatMap(k=>actual[k].map((v,i)=>Math.abs(v-b.bounds[k][i]))));
  boundDeltas[b.id]=error;maxBoundsError=Math.max(maxBoundsError,error);
  if(error>.002)issues.push(`Bounds discrepancy >2mm ${b.id}: ${error}`);
}
const bytes=(await fs.stat(webPath)).size;
if(bytes>=25*1024*1024)issues.push('Optimized asset exceeds 25MiB');
const sourceTextureBytes=gltf.images.reduce((sum,image)=>sum+gltf.bufferViews[image.bufferView].byteLength,0);
let maxPositionGridStep=0;
for(let i=0;i<sourceNodes.length;i++){
  const node=sourceNodes[i];if(node.mesh===undefined)continue;
  const bounds=emptyBounds();
  for(const primitive of gltf.meshes[node.mesh].primitives){
    const accessor=gltf.accessors[primitive.attributes.POSITION];extend(bounds,accessor.min);extend(bounds,accessor.max);
  }
  const extent=Math.max(...bounds.max.map((v,j)=>v-bounds.min[j]));
  const scale=new Vector3().setFromMatrixScale(worldMatrix(i));
  maxPositionGridStep=Math.max(maxPositionGridStep,extent/65534*Math.max(scale.x,scale.y,scale.z));
}
const maxTheoreticalPositionError=Math.sqrt(3)*.5*maxPositionGridStep;
const decompressedAccessorBytes=decodedRoot.listAccessors().reduce((sum,a)=>sum+(a.getArray()?.byteLength||0),0);
const webBytes=await fs.readFile(webPath);const webJSON=JSON.parse(webBytes.subarray(20,20+webBytes.readUInt32LE(12)).toString());
const sourceLights=gltf.extensions?.KHR_lights_punctual?.lights||[],deliveredLights=webJSON.extensions?.KHR_lights_punctual?.lights||[];
const lightsPreserved=sourceLights.length===deliveredLights.length&&sourceLights.every(light=>{
  const other=deliveredLights.find(o=>o.name===light.name);
  return other&&JSON.stringify(other.color)===JSON.stringify(light.color)&&other.intensity===light.intensity&&other.type===light.type;
});
if(!lightsPreserved)issues.push('Exported practical lights changed');
const report={status:issues.length?'FAIL':'PASS',source:{file:'cluster-02.glb',sha256:sourceSHA256,bytes:sourceBytes.length,triangles:manifest.evaluated_triangles},output:{file:'cluster-02-web.glb',bytes,sha256:crypto.createHash('sha256').update(webBytes).digest('hex'),triangles:decodedTriangles},geometry:{simplification:false,positionQuantizationBits:16,normalQuantizationBits:14,textureCoordinateQuantizationBits:16,anchorCount:16,maxAnchorDisplacementMeters:maxAnchorError,maxBuildingBoundsDiscrepancyMeters:maxBoundsError,buildingBoundsDiscrepancyMeters:boundDeltas,maxPositionGridStepMeters:maxPositionGridStep,maxTheoreticalRoundingErrorMeters:maxTheoreticalPositionError,roundingBoundExplanation:'Per-mesh longest local extent / 65534; the 3D rounding bound is sqrt(3) times half the grid step, excluding float arithmetic rounding.',decompressedAccessorBytes},materials:{green:'#4CFFA9',copperEmissive:false,baseColorFactorsPreserved:true,textures:'Lossless WebP, original pixel dimensions',texturePixelChecks,sourceEmbeddedTextureBytes:sourceTextureBytes,decodedTextureBytesRGBA,approxTextureBytesWithMipmaps:Math.ceil(decodedTextureBytesRGBA*4/3),practicalLightCount:deliveredLights.length,practicalLightsPreserved:lightsPreserved},dependencies:{three:'0.180.0',gltfTransform:'4.2.1',meshoptimizer:'0.24.0'},issues};
await fs.writeFile(path.join(project,'qa/asset-validation.json'),JSON.stringify(report,null,2)+'\n');
if(issues.length)throw new Error(issues.join('\n'));
const playback={
  "duration": 24,
  "positionUnit": "Normalized progress from 0 to 1",
  "clock": "Application-owned elapsed active playback time; pauses when page is hidden",
  "meaning": "Illustrative work handoff, shown one route at a time. One bead indicates the currently demonstrated handoff; no quantity, speed, capacity or performance measurement.",
  "stages": [
    {
      "at": 0,
      "title": "Ready to trace",
      "detail": "An illustrative sequence across three proposed work routes."
    },
    {
      "at": 0.08,
      "title": "Infrastructure handoff",
      "detail": "TOWER-01 OUT to DOME-01 IN"
    },
    {
      "at": 0.28,
      "title": "Editorial handoff",
      "detail": "SPLICE-01 OUT to DOME-01 IN"
    },
    {
      "at": 0.5,
      "title": "Coordination",
      "detail": "Incoming work meets in DOME-01."
    },
    {
      "at": 0.58,
      "title": "Review handoff",
      "detail": "DOME-01 OUT to PYRAMID-01 IN"
    },
    {
      "at": 0.8,
      "title": "Review point",
      "detail": "The proposed workflow reaches PYRAMID-01."
    },
    {
      "at": 1,
      "title": "Sequence complete",
      "detail": "Replay or scrub to inspect the illustrative handoffs."
    }
  ],
  "routeWindows": [
    {
      "route": "work-1",
      "start": 0.08,
      "end": 0.28
    },
    {
      "route": "work-2",
      "start": 0.28,
      "end": 0.5
    },
    {
      "route": "work-3",
      "start": 0.58,
      "end": 0.8
    }
  ]
};
const world={version:1,title:'SPAWN / Observatory',assetId:manifest.asset_id,units:'meters',coordinateSystem:'glTF Y-up; Blender (x,y,z) becomes (x,z,-y)',status:'Interactive design prototype',evidence:'Illustrative assembly and playback; no live task, permission, balance or payment data',roleDisclosure:'Building roles are proposed design assignments.',model:{url:'./assets/model-parts.json',delivery:'SHA-256 verified binary parts; exact GLB reassembly',bytes,triangles:decodedTriangles,compression:'Meshopt; no simplification; 16-bit position quantization',sourceSHA256,poster:'./assets/cluster-poster.jpg'},bounds:{min:toGLTF([manifest.bounds_blender.min[0],manifest.bounds_blender.max[1],manifest.bounds_blender.min[2]]),max:toGLTF([manifest.bounds_blender.max[0],manifest.bounds_blender.min[1],manifest.bounds_blender.max[2]])},buildings,workRoutes,economicLinks,portDescriptions,legend:{work:{color:'#4CFFA9',meaning:'Proposed work route; moving bead marks demo progress, not observed traffic'},economic:{color:'#B97946',meaning:'Natural copper attachment; no amount or transfer rate encoded'},selection:{color:'#4CFFA9',meaning:'Selected building or selected port'}},playback};
await fs.writeFile(path.join(out,'world.json'),JSON.stringify(world,null,2)+'\n');
console.log(JSON.stringify({status:report.status,bytes,triangles:decodedTriangles,anchors:16,maxAnchorError,maxBoundsError,world:path.join(out,'world.json')},null,2));

await splitModel(webPath);

// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Group, Matrix4, Vector3} from '../web/vendor/three.module.js';
import {GLTFLoader} from '../web/vendor/GLTFLoader.js';
import {checkPropBytes, checkPropDocument, makePropLayer, readPropManifest} from '../web/constellation/props.js';
import {verifyPropBundle} from './constellation-prop-bundle.mjs';
import {makeStudyLayer, readStudyManifest} from '../web/constellation/studies.js';

const roomIds = new Set(['PARCEL-90','The Backrooms']);
const doc = {
  asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,translation:[0,.2,0]}],
  meshes:[{primitives:[{attributes:{POSITION:0}}]}], buffers:[{byteLength:36}],
  bufferViews:[{buffer:0,byteOffset:0,byteLength:36}],accessors:[{
    bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]
  }]
};
function triangle() {
  const json = Buffer.from(JSON.stringify(doc)), size = Math.ceil(json.length / 4) * 4;
  const bytes = Buffer.alloc(20 + size + 8 + 36);
  bytes.write('glTF'); bytes.writeUInt32LE(2,4); bytes.writeUInt32LE(bytes.length,8);
  bytes.writeUInt32LE(size,12); bytes.write('JSON',16);
  bytes.fill(32,20,20+size); json.copy(bytes,20);
  bytes.writeUInt32LE(36,20+size); bytes.write('BIN\0',24+size);
  Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).copy(bytes,28+size);
  return bytes;
}
const binary = triangle();
const parse = () => new GLTFLoader().parseAsync(binary.buffer.slice(binary.byteOffset,binary.byteOffset+binary.byteLength),'').then(gltf=>gltf.scene);
function manifest() {
  return {version:1,assets:{trial:{file:'trial.glb',bytes:binary.length,sha256:createHash('sha256').update(binary).digest('hex')}},
    instances:[1,2].map(i=>({id:'tray-' + i,roomId:'PARCEL-90',assetId:'trial',matrix:new Matrix4().makeTranslation(i,0,0).toArray()}))};
}
function site(id) {
  const root = new Group(); root.scale.setScalar(6); root.position.set(10,2,-3);
  return {room:{id},root};
}

test('schema binds registered rooms, safe filenames, finite positive affine transforms and unique instances',()=>{
  assert.equal(readPropManifest(manifest(),roomIds).rooms.size,1);
  for (const change of [
    m=>m.instances.push(m.instances[0]),m=>m.instances[0].assetId='missing',
    m=>m.instances[0].roomId='Other',m=>m.instances[0].matrix[15]=0,
    m=>m.instances[0].matrix[0]=-1,m=>m.instances[0].matrix[5]=NaN,
    m=>m.assets.trial.file='../a.glb',m=>m.assets.trial.file='https://example.org/a.glb',
    m=>m.assets.trial.sha256='bad', m=>m.assets.trial.bytes=0
  ]) {const m=manifest();change(m);assert.throws(()=>readPropManifest(m,roomIds));}
  for (const bad of [{images:[{uri:'foo.png'}]},{buffers:[{uri:'image.bin'}]},{animations:[{}]},{cameras:[{}]}]) {
    assert.throws(()=>checkPropDocument({...doc,...bad}));
  }
  assert.throws(()=>checkPropBytes(new ArrayBuffer(9)));
});

test('real Three.js GLB scene preserves native offset and composes site transform exactly once',async()=>{
  const parcel=site('PARCEL-90'), other=site('The Backrooms'), shell=new Group(); parcel.root.add(shell);
  let loads=0, disposed=0;
  const layer=makePropLayer(readPropManifest(manifest(),roomIds),async()=>{
    loads++;
    const root=await parse();root.children[0].geometry.addEventListener('dispose',()=>disposed++);
    return root;
  },()=>{},assert.fail);
  await layer.show(parcel); await layer.show(parcel);
  const members=parcel.root.children[1].children;
  assert.deepEqual(members.map(m=>m.name),['tray-1','tray-2']);
  assert.equal(loads,1);
  const mesh=members[0].children[0].children[0];
  assert.equal(mesh.geometry,members[1].children[0].children[0].geometry);
  assert.ok(mesh.getWorldPosition(new Vector3()).distanceTo(new Vector3(16,3.2,-3))<1e-9);
  await layer.show(other);
  assert.deepEqual(parcel.root.children,[shell]); assert.equal(other.root.children.length,0); assert.equal(disposed,1);
});

test('navigation cancels an outstanding transfer and disposes a late parse without attaching it',async()=>{
  let finish, signal, disposed=0;
  const model=await parse();model.children[0].geometry.addEventListener('dispose',()=>disposed++);
  const parcel=site('PARCEL-90');
  const layer=makePropLayer(readPropManifest(manifest(),roomIds),(_,s)=>{
    signal=s;return new Promise(resolve=>{finish=resolve;});
  },()=>{},assert.fail);
  const pending=layer.show(parcel);
  await layer.show(null);assert.ok(signal.aborted);
  finish(model);await pending;
  assert.equal(disposed,1);assert.equal(parcel.root.children.length,0);
});

test('isolated asset failures leave other props and shell intact; returning retries',async()=>{
  const m=manifest();m.assets.other={...m.assets.trial};m.instances[0].assetId='other';
  const parcel=site('PARCEL-90'), warnings=[];let tryAgain=false;
  const layer=makePropLayer(readPropManifest(m,roomIds),async record=>{
    if (record===m.assets.other && !tryAgain) throw Error('failed');
    return parse();
  },()=>{},id=>warnings.push(id));
  await layer.show(parcel);assert.equal(parcel.root.children[0].children.length,1);
  assert.deepEqual(warnings,['other']);layer.clear();tryAgain=true;
  await layer.show(parcel);assert.equal(parcel.root.children[0].children.length,2);layer.clear();
});

test('studio package verifies optional presence, exact binary digests and directory inventory',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'observatory-props-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  assert.equal(await verifyPropBundle(path.join(dir,'absent'),roomIds),null);
  await writeFile(path.join(dir,'trial.glb'),binary);
  await writeFile(path.join(dir,'placements.json'),JSON.stringify(manifest()));
  assert.deepEqual(await verifyPropBundle(dir,roomIds),{rooms:1,assets:1,instances:2});
  const edited=Buffer.from(binary);edited[edited.length-1]^=1;
  await writeFile(path.join(dir,'trial.glb'),edited);
  await assert.rejects(verifyPropBundle(dir,roomIds),/digest/);
  await writeFile(path.join(dir,'trial.glb'),binary);await writeFile(path.join(dir,'unlisted.png'),'x');
  await assert.rejects(verifyPropBundle(dir,roomIds),/Unlisted/);
});

const sources = new Map([['PARCEL-90','a'.repeat(64)]]);
function study() {
  const m = manifest();
  m.sourceHashes = Object.fromEntries(sources);
  m.assets.shell = {...m.assets.trial, file:'interior.glb'};
  for (const row of m.instances) row.kind = 'prop';
  m.instances.unshift({id:'interior',roomId:'PARCEL-90',assetId:'shell',kind:'interior',
    matrix:new Matrix4().toArray()});
  return m;
}

test('interior study requires one shell at identity, signed source match and separate props',()=>{
  assert.equal(readStudyManifest(study(),sources).interiors.size,1);
  for (const edit of [
    m => delete m.sourceHashes, m => m.sourceHashes['PARCEL-90']='f'.repeat(64),
    m => m.instances[0].matrix[13]=.12, m => m.instances.splice(1),
    m => m.instances[1].kind='interior', m => m.instances[1].assetId='shell',
    m => m.instances.shift(), m => delete m.instances[1].kind
  ]) {
    const m=study(); edit(m);
    assert.throws(()=>readStudyManifest(m,sources));
  }
});

test('a study commits after all models load, with independent prop visibility and clean return',async()=>{
  const s=site('PARCEL-90'), donor=new Group();
  s.root.add(donor);
  let count=0, releases=0;
  const layer=makeStudyLayer(readStudyManifest(study(),sources),async()=>{
    assert.deepEqual(s.root.children,[donor]);
    const m=await parse();
    m.children[0].geometry.addEventListener('dispose',()=>releases++);
    return m;
  },(_,n)=>{count=n;},assert.fail);
  await layer.show(s);
  assert.equal(count,2);
  const [furniture, shell]=s.root.children[1].children;
  assert.equal(furniture.name,'Props | PARCEL-90');
  assert.equal(furniture.children.length,2);
  assert.equal(shell.name,'interior');
  assert.equal(shell.parent.parent,s.root);
  assert.deepEqual(shell.getWorldPosition(new Vector3()).toArray(),[10,2,-3]);
  await layer.show(null);
  assert.equal(releases,2);
  assert.deepEqual(s.root.children,[donor]);
  assert.equal(count,0);
});

test('failure or cancellation midway never overlays a partial interior',async()=>{
  for(const abort of [true,false]) {
    const s=site('PARCEL-90');
    let release=0, errors=0;
    const layer=makeStudyLayer(readStudyManifest(study(),sources),async(record,signal)=>{
      if(record.file==='trial.glb') {
        if (!abort) throw Error('Missing furniture');
        layer.clear();
        assert(signal.aborted);
      }
      const m=await parse();
      m.children[0].geometry.addEventListener('dispose',()=>release++);
      return m;
    },(_,n)=>assert.equal(n,0),()=>errors++);
    await layer.show(s);
    assert.equal(s.root.children.length,0);
    assert.equal(release,abort?2:1);
    assert.equal(errors,abort?0:1);
  }
});

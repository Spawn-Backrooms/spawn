// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { CatalogLiteralParser, parsePublicCatalog, validatePublicCatalog, validatePublicCatalogEvidence } from './extract-public-catalog.mjs';
import { ATLAS_CATALOG_BYTES, ATLAS_CATALOG_PIN, validateAtlasCatalog, loadAtlasCatalog } from '../web/atlas/catalog.js';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url);
const [bundle, metadataBytes, atlas, receipt] = await Promise.all([
  readFile(new URL('coverage/sources/public-catalog/catalog-BMntsbsg.js', root),'utf8'),
  readFile(new URL('web/fixtures/atlas-metadata.v1.json', root)),
  readFile(new URL('../../../backrooms/catalogue/bull-atlas.v1.json', import.meta.url),'utf8').then(JSON.parse),
  readFile(new URL('coverage/sources/public-catalog/source-receipt.json', root),'utf8').then(JSON.parse),
]);
const metadata = JSON.parse(metadataBytes);
const validate = catalog => validatePublicCatalog(catalog, metadata, atlas, receipt);

test('data-only source extraction reproduces every full definition hash and all atlas fields',()=>{
  assert.deepEqual(validate(parsePublicCatalog(bundle)),{blueprints:100,definitionHashMatches:100,districts:10,topics:31,proposedAgentRoles:184,proposedHumanRoles:97,stageRoleBindings:325,directedRequests:101,nativeTargets:8,bundleExecuted:false});
  assert.equal(metadataBytes.length,ATLAS_CATALOG_BYTES);
  assert.equal(createHash('sha256').update(metadataBytes).digest('hex'),ATLAS_CATALOG_PIN);
});
test('literal parser rejects calls, interpolations, spreads, duplicate keys and unsafe object keys',()=>{
  for(const text of ['{id:globalThis.execute()}','{id:`${globalThis.execute()}`}','[{...source}]','{id:`one`,id:`two`}','{__proto__:{polluted:true}}','{id:1e999}']) assert.throws(()=>new CatalogLiteralParser(text).value(),/public-catalog:/);
  assert.deepEqual({...new CatalogLiteralParser('{id:`a`,labels:[`b`,"c"],flag:false}').value()},{id:'a',labels:['b','c'],flag:false});
});
test('bundle parser refuses changed declaration and computed field grammar without executing code',()=>{
  assert.throws(()=>parsePublicCatalog(bundle.replace('id:`SPLICE-01`','id:globalThis.execute()')),/nonliteral expression/);
  assert.throws(()=>parsePublicCatalog(bundle.replace('instruction:e.workflow.filter','instruction:e.workflow.map')),/instruction expansion changed/);
  assert.throws(()=>parsePublicCatalog('\ufeff'+bundle),/BOM/);
});
test('source role bindings, classification and native identities must match the pinned atlas',()=>{
  for(const [change,pattern] of [
    [catalog=>{catalog.rooms[0].workflow[0].roleId='missing';},/role binding mismatch/],
    [catalog=>{catalog.rooms[0].residents.push({...catalog.rooms[0].residents[0]});},/duplicate roles/],
    [catalog=>{catalog.rooms[0].topic='finance';},/district\/topic mismatch/],
    [catalog=>{catalog.rooms[0].workflow.reverse();},/atlas projection mismatch/],
    [catalog=>{catalog.native_targets[0].room_id='room_wrong';},/native identity mismatch/],
  ]){const catalog=parsePublicCatalog(bundle);change(catalog);assert.throws(()=>validate(catalog),pattern);}
});
test('exact browser source pin rejects altered classification, BOM and truncated or oversized delivery',()=>{
  const valid=validateAtlasCatalog(metadataBytes);
  assert.equal(valid.blueprints.length,100);assert.ok(Object.isFrozen(valid.blueprints[0].residents[0]));
  const altered=Buffer.from(metadataBytes);altered[altered.indexOf('BACKLABEL-84')]='X'.charCodeAt(0);
  assert.throws(()=>validateAtlasCatalog(altered),/CATALOG_SOURCE/);
  for(const bytes of [metadataBytes.subarray(1),Buffer.concat([metadataBytes,Buffer.from(' ')]),Buffer.concat([Buffer.from([239,187,191]),metadataBytes])])assert.throws(()=>validateAtlasCatalog(bytes),/CATALOG_SIZE/);
});
test('catalog loader uses one fixed credential-free nonredirecting URL and returns exact data',async()=>{
  const catalog=await loadAtlasCatalog({fetchImpl:async(url,options)=>{
    assert.equal(url.pathname.endsWith('/web/fixtures/atlas-metadata.v1.json'),true);
    assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');
    return new Response(metadataBytes,{headers:{'content-type':'application/json','content-length':String(ATLAS_CATALOG_BYTES)}});
  }});
  assert.deepEqual(catalog,metadata);
});
test('catalog loader rejects failure, redirects, invalid MIME and false size headers',async()=>{
  const redirected=new Response(metadataBytes,{headers:{'content-type':'application/json'}});Object.defineProperty(redirected,'redirected',{value:true});
  for(const response of [new Response('',{status:404}),redirected,new Response(metadataBytes,{headers:{'content-type':'text/javascript'}}),new Response(metadataBytes,{headers:{'content-type':'application/json','content-length':'no'}}),new Response(metadataBytes,{headers:{'content-type':'application/json','content-length':'1'}})])await assert.rejects(loadAtlasCatalog({fetchImpl:async()=>response}),/CATALOG_/);
});
test('catalog streaming bound cancels oversized delivery and aborted reads',async()=>{
  let cancelled=false;
  const stream=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(ATLAS_CATALOG_BYTES+1));},cancel(){cancelled=true;}});
  await assert.rejects(loadAtlasCatalog({fetchImpl:async()=>new Response(stream,{headers:{'content-type':'application/json'}})}),/CATALOG_SIZE/);
  assert.equal(cancelled,true);
  const controller=new AbortController();controller.abort();
  await assert.rejects(loadAtlasCatalog({signal:controller.signal,fetchImpl:async()=>new Response(metadataBytes,{headers:{'content-type':'application/json'}})}),/CATALOG_ABORTED/);
});
test('admission receipt rejects paths outside its fixed retained evidence inventory',async()=>{
  const changed=structuredClone(receipt);changed.files[0].path='../outside.html';
  await assert.rejects(validatePublicCatalogEvidence(changed,new URL('../',import.meta.url).pathname),/evidence inventory changed/);
});
test('linked original and rendered evidence bytes are checked separately',async()=>{
  const scratch=await mkdtemp(join(tmpdir(),'observatory-source-'));
  try{
    for(const pin of receipt.files){const path=join(scratch,pin.path);await mkdir(dirname(path),{recursive:true});await writeFile(path,await readFile(new URL(pin.path,root)));}
    await validatePublicCatalogEvidence(receipt,scratch);
    await writeFile(join(scratch,receipt.files[0].path),'changed original document');
    await assert.rejects(validatePublicCatalogEvidence(receipt,scratch),/admission evidence is stale/);
  }finally{await rm(scratch,{recursive:true,force:true});}
});

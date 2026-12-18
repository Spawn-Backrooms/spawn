import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {endpointPlan,isPracticalDiffuser} from './reference-art-r6.mjs';
const scene=JSON.parse(readFileSync(new URL('../preview/web/reference/scene-r3.json',import.meta.url),'utf8'));
const ids=new Set(scene.instances.map(row=>row.id));
const work=scene.routes.filter(row=>row.kind==='work');
const seen=new Set();
for(const route of work){
 const fittings=endpointPlan(route);
 assert.equal(fittings.length,2,route.id);
 for(const [i,row] of fittings.entries()){
  assert.ok(ids.has(row.socket.instanceId));
  assert.deepEqual(row.point,route.points.at(i?-1:0));
  assert.ok(Math.abs(Math.hypot(...row.outward)-1)<1e-10);
  seen.add(row.socket.instanceId+'/'+row.socket.socket);
 }
}
assert.equal(work.length,30);assert.equal(seen.size,54);
assert.ok(scene.routes.filter(row=>row.kind!=='work').every(row=>endpointPlan(row).length===0));
assert.equal(endpointPlan({kind:'work',points:[[0,0,0],[0,0,0]],attachments:work[0].attachments}).length,0);
for(const mat of ['Practical_warm_amber','SPAWN_green_4CFFA9_practical']){
 assert.ok(isPracticalDiffuser('grain',mat));
 assert.ok(isPracticalDiffuser('kit',mat));
 assert.ok(!isPracticalDiffuser('masters',mat));
}
for(const mat of ['Concrete_neutral_formwork','Copper_natural_nonemissive','Glass_thin_transmission_slate','Desk_warm_birch']) assert.ok(!isPracticalDiffuser('grain',mat));
console.log('PASS: 30 routes, 54 anchored fittings, no economy or source material substitutions');

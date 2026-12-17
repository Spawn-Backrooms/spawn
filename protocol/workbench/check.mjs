import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isAbsolute, relative, resolve, sep } from 'node:path';

const root = realpathSync(fileURLToPath(new URL('../../',import.meta.url)));
const within = (base, path) => { const r = relative(base, path); return r === '' || (!isAbsolute(r) && r !== '..' && !r.startsWith('..' + sep)); };
const usage = 'Usage: node protocol/workbench/check.mjs [--verify-upstream] [--direct|--all]';
const args = process.argv.slice(2);
const seen = new Set();
for (const a of args) {
  if (!['--verify-upstream','--direct','--all'].includes(a) || seen.has(a)) throw Error(usage);
  seen.add(a);
}
if (seen.has('--direct') && seen.has('--all')) throw Error(usage);
if (seen.has('--verify-upstream')) {
  const pins=JSON.parse(readFileSync(new URL('./upstream-pins.json',import.meta.url),'utf8'));
  const filePins=pins.files??{},fullPins=pins.fullFiles??{};
  const selected=seen.has('--all')?{...filePins,...fullPins}:filePins;
  // The documented profiles pin exactly 7 (--direct/default) or 19 (--all)
  // blobs, and bundle.mjs refuses any other inventory size. Verifying only
  // the entries that happen to remain would silently downgrade the check.
  // The full profile is the 7 direct pins plus 12 more: a fullFiles entry
  // repeating a direct pin (with a thirteenth entry making the merged
  // count back up to 19) is not that profile, and the repeated pin would
  // silently shadow the direct hash.
  if(Object.keys(filePins).length!==7||(seen.has('--all')&&(Object.keys(fullPins).length!==12||Object.keys(fullPins).some(path=>Object.hasOwn(filePins,path)))))throw Error('Incomplete upstream inventory');
  for(const [path,expected] of Object.entries(selected)){
    const target=resolve(root,path);
    const actualPath=realpathSync(target);
    if(!within(root,actualPath)||actualPath!==target||!statSync(actualPath).isFile())throw Error('Unsafe upstream pin path: '+path);
    const b=readFileSync(actualPath);
    const actual=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
    if(actual!==expected)throw Error('Upstream source changed: '+path);
  }
  console.log('Exact upstream source pins verified: '+Object.keys(selected).length+'.');
}
const suites=['offline-workbench.test.mjs'];
if(seen.has('--direct')||seen.has('--all'))suites.push('research-thread-transport.test.mjs','research-local-capacity.test.mjs');
if(seen.has('--all'))suites.push('research-cross-workspace.test.mjs','research-file-handoff.test.mjs','research-private-release.test.mjs','private-engineering-automation.test.mjs','private-engineering-coordination.test.mjs');
const tests=suites.map(name=>fileURLToPath(new URL('../spawn-backend/tests/'+name,import.meta.url)));
const result=spawnSync(process.execPath,['--experimental-sqlite','--test',...tests],{stdio:'inherit'});
if(result.error)throw result.error;
process.exitCode=result.status??1;

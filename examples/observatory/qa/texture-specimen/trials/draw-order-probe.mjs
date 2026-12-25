import { chromium } from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
import { createPreviewServer } from '/workspace/scratch/b3e88b97904d/spawn-texture-specimen/examples/observatory/scripts/serve.mjs';
import { readFile,writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const root='/workspace/scratch/b3e88b97904d/spawn-texture-specimen/examples/observatory/';
const out='/workspace/scratch/b3e88b97904d/texture-order-probe/';
const record={scope:'targeted comparison after deterministic per-mesh renderOrder; same Lanczos payloads as trial1',inputHashes:{},startedAt:new Date().toISOString()};
for(const name of ['web/texture-specimen/app.js','web/texture-specimen/profile.js','web/assets/texture-specimen-v1/specimen.json'])record.inputHashes[name]=sha(await readFile(root+name));
const server=await createPreviewServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({headless:true,executablePath:'/workspace/scratch/b3e88b97904d/texture-browser-cache/chrome-headless-shell-linux64/chrome-headless-shell',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
const page=await browser.newPage({viewport:{width:1120,height:1160}});page.on('pageerror',e=>console.log('PAGEERROR',e.message));
await page.goto('http://127.0.0.1:'+server.address().port+'/texture-specimen/index.html');await page.evaluate(()=>window.__textureSpecimen.ready);console.log('Ready');
record.environment=await page.evaluate(()=>window.__textureSpecimen.getState().environment);
record.comparison=await page.evaluate(()=>window.__textureSpecimen.compare(0,1));
for(const [variant,url] of Object.entries(record.comparison.captures)){const bytes=Buffer.from(url.split(',')[1],'base64');const file='lod0-near-'+variant+'.png';await writeFile(out+file,bytes);record.comparison.captures[variant]={file,sha256:sha(bytes)};}
console.log('Comparison',JSON.stringify(record.comparison.differences));
record.materialResponse=await page.evaluate(()=>window.__textureSpecimen.materialResponse('ktx2'));console.log('Material response',JSON.stringify(record.materialResponse.alpha));
record.status='PASS';
}catch(error){record.status='FAIL';record.error=String(error.stack||error);console.error(record.error);}
finally{await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));record.finishedAt=new Date().toISOString();await writeFile(out+'probe.json',JSON.stringify(record,null,2)+'\n');console.log(record.status);}

import { chromium } from '../tools/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdir,writeFile,readFile } from 'node:fs/promises';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url);
const out=new URL('renders/',root);
await mkdir(out,{recursive:true});
const executablePath=process.env.GRAIN_CHROMIUM;
const args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'];
const browser=await chromium.launch({headless:true,executablePath,args});
const prior=process.env.GRAIN_CANDIDATE_ONLY?JSON.parse(await readFile(new URL('first-trial/receipt.json',root),'utf8')):null;
const errors=[],report={source:(await readFile(new URL('head',root),'utf8')).trim(),browser:browser.version(),scope:'isolated art candidate; not full hosted qualification',views:prior?Object.fromEntries(Object.entries(prior.views).filter(([k])=>k.endsWith('-baseline.png'))):{},errors};
const origin='http://127.0.0.1:4376';
try {
 const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1});
 await context.route('**/*',r=>new URL(r.request().url()).origin===origin&&r.request().method()==='GET'?r.continue():r.abort());
 const page=await context.newPage();
 page.on('pageerror',e=>errors.push(String(e)));
 for(const art of prior?[1]:[0,1]){
  await page.goto(origin+'/reference/art-r6-preview.html?art='+art,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.body.dataset.ready,{},{timeout:120000});
  assert.equal(await page.locator('body').getAttribute('data-ready'),'true',await page.evaluate(()=>window.fail));
  for(const view of ['world','room','interior','neutral']){
   const ev=await page.evaluate((view)=>{const e=window.viewer.getFrameEvidence(); window.viewer.setCamera(view);return e.frameCount},view);
   await page.waitForFunction(({view,ev})=>{const e=window.viewer.getFrameEvidence();return e.view===view && e.frameCount>ev},{view,ev},{timeout:90000});
   const evidence=await page.evaluate(()=>window.viewer.getFrameEvidence());
   const name=`${view}-${art?'candidate':'baseline'}.png`;
   const bytes=await page.locator('canvas').screenshot({path:new URL(name,out).pathname,timeout:30000});
   report.views[name]={sha256:createHash('sha256').update(bytes).digest('hex'),...evidence};
  }
  if(art){
   const ev=await page.evaluate(()=>{const o=window.viewer.getFrameEvidence();window.viewer.setLayer('work',false);return o.frameCount});
   await page.waitForFunction((n)=>{const o=window.viewer.getFrameEvidence();return o.frameCount>n&&!o.layers.work},ev,{timeout:90000});
   await page.locator('canvas').screenshot({path:new URL('neutral-work-layer-off.png',out).pathname});
  }
  await page.evaluate(()=>window.viewer.dispose());
 }
 for(const name of ['world','room','interior','neutral']){
  const a=report.views[name+'-baseline.png'],b=report.views[name+'-candidate.png'];
  assert.deepEqual(b.camera,a.camera,name+' camera'); assert.deepEqual(b.routes,a.routes,name+' routes');
  assert.deepEqual(b.canvas,a.canvas); assert.equal(b.instances,a.instances); assert.equal(b.art.caps,4);
  assert.ok(b.art.fittings>0&&b.art.diffusers>0,JSON.stringify(b.art));
  assert.notEqual(b.sha256,a.sha256,'candidate must be drawn '+name);
 }
 assert.deepEqual(errors,[]);
 report.status='PASS';
} catch(e) { report.status='FAIL'; report.failure=e.stack; throw e; }
finally {await writeFile(new URL('receipt.json',out),JSON.stringify(report,null,2));await browser.close();}

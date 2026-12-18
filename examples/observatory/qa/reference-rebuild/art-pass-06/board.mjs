import {chromium} from '../tools/node_modules/playwright/index.mjs';
import {readFile} from 'node:fs/promises';
const d=new URL('../',import.meta.url);
const read = async(p,m='png')=>'data:image/'+m+';base64,'+(await readFile(new URL(p,d))).toString('base64');
const html=[];
for (const view of ['world','room','interior','neutral']){
 const before=await read('renders/'+view+'-baseline.png'),after=await read('renders/'+view+'-candidate.png');
 const approved=view==='world'||view==='room'?await read('preview/web/reference/approved-'+view+(view==='world'?'.jpg':'.webp'),view==='world'?'jpeg':'webp'):null;
 html.push(`<section><h2>${view}</h2><div class="grid ${approved?'triple':''}">${approved?`<figure><figcaption>Approved reference</figcaption><img src="${approved}"></figure>`:''}<figure><figcaption>Baseline · cf9d22ba</figcaption><img src="${before}"></figure><figure><figcaption>Art candidate · isolated preview</figcaption><img src="${after}"></figure></div></section>`);
}
const b=await chromium.launch({headless:true,executablePath:process.env.GRAIN_CHROMIUM});
try{
const page=await b.newPage({viewport:{width:1500,height:1000}});
await page.setContent(`<!doctype html><html><style>*{box-sizing:border-box}body{padding:34px;background:#101819;color:#e5efeb;font:16px system-ui;margin:0}h1{color:#4CFFA9;font-size:36px;margin:0}h2{text-transform:uppercase;letter-spacing:.12em;color:#4CFFA9;font-size:15px}section{margin-top:25px}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}.triple{grid-template-columns:repeat(3,1fr)}figure{margin:0}figcaption{font-weight:600;margin-bottom:8px}img{width:100%;aspect-ratio:16/9;display:block;object-fit:contain;background:#081211}p,footer{color:#adbfba}footer{margin-top:20px}</style><h1>GRAIN · ART PASS 06</h1><p>Fixed baseline and candidate cameras · actual Chromium WebGL · no production approval</p>${html.join('')}<footer>Approved reference images and original architectural assets were not edited. Reference artwork uses its native framing.</footer></html>`);
await page.locator('img').last().waitFor();
await page.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())));
await page.screenshot({path:new URL('SPAWN-GRAIN-Art-Pass-06.jpg',d).pathname,fullPage:true,type:'jpeg',quality:92});
}finally{await b.close()}

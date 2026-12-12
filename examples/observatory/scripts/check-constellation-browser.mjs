// Optional browser replay. Start the local server before running this script.
// node scripts/check-constellation-browser.mjs [http://127.0.0.1:3000/]
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const { chromium } = createRequire(import.meta.url)('playwright');
const registry = JSON.parse(await readFile(new URL('../web/constellation/registry.json',import.meta.url)));
const url = new URL(process.argv[2] || 'http://127.0.0.1:4173/constellation.html');
assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
const browser = await chromium.launch({
  headless:true, executablePath:process.env.CHROMIUM_PATH || undefined,
  args:process.env.SOFTWARE_GL ? ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] : [],
});
try {
  const page = await browser.newPage({reducedMotion:'reduce',viewport:{width:960,height:680}});
  const errors = [], visited = new Set(), loaded = new Set();
  page.on('pageerror',e => errors.push(e.message));
  page.on('response',r => {
    const path = decodeURIComponent(new URL(r.url()).pathname);
    if (r.status() >= 400 || path.startsWith('/api/')) errors.push(path);
    if (path.includes('/assets/rooms/')) loaded.add(path);
  });
  await page.goto(url.href);
  await page.waitForSelector('#viewport[data-quality="overview"]');
  const studio = await page.evaluate(() => document.documentElement.dataset.edition === 'studio');
  const quality = studio ? 'detail' : 'overview';
  assert.equal(loaded.size,0,'No close models on the initial view');
  assert.equal(await page.locator('.map-label:visible').count(),11);
  const route = async (kind,id,expected) => {
    await page.evaluate(([kind,id]) => { location.hash = kind+'/'+encodeURIComponent(id); },[kind,id]);
    await page.waitForFunction(([expected,quality]) =>
      document.querySelector('#panel h2')?.textContent === expected &&
      document.querySelector('#viewport').dataset.quality === quality,
      [expected,kind === 'room' ? quality : 'overview'],{timeout:20000});
  };
  for (const campus of registry.campuses) {
    await route('campus',campus.id,campus.name);
    assert.equal(await page.locator('#panel [data-room]').count(),campus.roomCount);
    for (const room of registry.rooms.filter(r => r.campusId === campus.id)) {
      await route('room',room.id,room.id);
      const actual = await page.evaluate(() => {
        const click = name => document.querySelector('[data-tab="'+name+'"]').click();
        const stages = document.querySelectorAll('.reading ol li').length;
        click('Connections');
        const links = [...document.querySelectorAll('.reading [data-room]')].map(el => el.dataset.room);
        const traces = [...document.querySelectorAll('.reading a.trace')].map(el => el.hash);
        click('Details');
        return { stages, links, traces, site:document.querySelector('.reading strong')?.textContent };
      });
      assert.equal(actual.stages,room.blueprint?.stages.length || 0,room.id);
      assert.equal(actual.site,room.site);
      const expected = registry.edges.flatMap(e => e.from === room.id ? [e.to] : e.to === room.id ? [e.from] : []);
      assert.deepEqual(actual.links.sort(),expected.sort(),room.id);
      const traces = registry.edges.filter(e => [e.from,e.to].includes(room.id)).map(e => '#trace/'+e.from+'/'+e.to);
      assert.deepEqual(actual.traces.sort(),traces.sort(),room.id);
      visited.add(room.id);
    }
    console.log(campus.name,visited.size);
  }
  await route('room','GRAIN-02','GRAIN-02');
  await page.click('#inspect');
  await page.waitForURL(url => url.hash === '#engraving/GRAIN-02');
  await page.waitForSelector('#inspect[aria-pressed=true]');
  await page.click('#tune');
  await page.click('[data-effect="engraving"]');
  assert.equal(await page.isChecked('[data-effect="engraving"]'), false);
  await page.click('#restore');
  assert.equal(await page.isChecked('[data-effect="engraving"]'), true);
  await page.click('button[data-step][aria-label="Next Backroom"]');
  await page.waitForFunction(() => location.hash.startsWith('#engraving/') && location.hash !== '#engraving/GRAIN-02');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => location.hash.startsWith('#room/'));
  await route('room','GRAIN-02','GRAIN-02');
  await page.click('[data-tab="Connections"]');
  await page.click('.trace[href="#trace/GRAIN-02/SPLICE-01"]');
  const badge = page.locator('#panel [data-beam]');
  assert.equal(await badge.innerText(),'Active · paused');
  await page.click('#motion');
  assert.equal(await badge.innerText(),'Active · sending');
  await page.click('[data-end="SPLICE-01"][data-value="error"]');
  assert.equal(await badge.innerText(),'Error · transfer blocked');
  await page.click('[data-end="GRAIN-02"][data-value="inactive"]');
  assert.equal(await badge.getAttribute('data-status'),'error');
  await page.click('[data-end="SPLICE-01"][data-value="active"]');
  assert.equal(await badge.getAttribute('data-status'),'inactive');
  await page.click('#tune');
  await page.click('[data-effect="cables"]');
  assert.equal(await badge.getAttribute('data-status'),'off');
  await page.click('#restore');
  assert.equal(await badge.innerText(),'Active · paused');
  await page.click('#signal');
  assert.equal(await badge.innerText(),'Preview off');
  assert.equal(await page.locator('#signalBar').isVisible(),false);
  await page.click('#signal');
  assert.equal(await badge.innerText(),'Active · paused');
  await page.click('#leaveTrace');
  await page.click('.reading [data-room="SPLICE-01"]');
  await page.waitForSelector('h2:text("SPLICE-01")');
  assert.equal(visited.size,111);
  assert.equal(loaded.size,studio ? 111 : 0);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({browser:browser.version(),backend:await page.locator('#viewport').getAttribute('data-backend'),
    visited:visited.size, closeFiles:loaded.size, errors}));
} finally { await browser.close(); }

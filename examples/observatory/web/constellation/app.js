// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { makePreview, modeTitle, signalState, states } from './signal-state.js';
import { createWorld, readJSON } from './world.js';
import { directoryLookup } from './directory.js';
import { readObservations } from './observations.js';
import { workTab, connectionsTab, detailsTab } from './work.js';

const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2,'0');
const esc = value => String(value).replace(/[&<>"']/g,c => '&#' + c.charCodeAt(0) + ';');
const glyph = {
  pulse:'M2 12h5l3-8 4 16 3-8h5',
  pause:'M8 5v14M16 5v14',play:'M7 4l12 8-12 8z',
  tune:'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  search:'M17 17l4 4 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0',
  radio:'M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M8 8a6 6 0 0 0 0 8M16 8a6 6 0 0 1 0 8M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2.3c-1.2.9-2 1.2-2 2.7M12 17h.01',
  list:'M3 5h1M3 12h1M3 19h1M8 5h13M8 12h13M8 19h13',
  layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  label:'M3 3h10l9 9-10 10-9-9zM9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  minus:'M5 12h14',plus:'M5 12h14M12 5v14',fit:'M9 3H3v6M15 3h6v6M3 15v6h6M15 21h6v-6M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  full:'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',close:'M5 5l14 14M19 5 5 19',
  back:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',arrow:'M11 5l-7 7 7 7M4 12h16',
};
const icon = name => '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="'+glyph[name]+'"/></svg>';
for (const i of document.querySelectorAll('[data-icon]')) i.outerHTML = icon(i.dataset.icon);
const modal = $('modal'), panel = $('panel');
const close = '<button class="icon" data-dismiss aria-label="Close">'+icon('close')+'</button>';
let timer;
function notify(message) {
  clearTimeout(timer);
  $('message').textContent = message;
  $('message').hidden = false;
  timer = setTimeout(() => { $('message').hidden = true; },4500);
}

function dialog(title,content) {
  $('layerPanel').hidden = true;
  $('layers').setAttribute('aria-expanded','false');
  modal.innerHTML = '<div class="topline"><h2 id="dialogTitle">'+esc(title)+'</h2>'+close+
    '</div><div class="body">'+content+'</div>';
  if (!modal.open) modal.showModal();
}
function starfield() {
  const sky = document.querySelector('.sky');
  const surface = document.createElement('canvas');
  surface.width = 2048;
  surface.height = 1280;
  const context = surface.getContext('2d');
  let seed = 39281;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 2550; n++) {
    const radius = random() ** 3 * 1.05 + .33;
    context.fillStyle = 'rgba(192,233,241,'+(random()*.29+.07)+')';
    context.beginPath();
    context.arc(random()*surface.width,random()*surface.height,radius,0,Math.PI*2);
    context.fill();
  }
  sky.append(surface);
}

async function start() {
  starfield();
  const [data,placements] = await Promise.all(['./registry.json','./placements.json'].map(readJSON));
  const rooms = new Map(data.rooms.map(r => [r.id,r]));
  const services = document.documentElement.dataset.directory === 'snapshot'
    ? directoryLookup(await readJSON('../assets/directory.json').catch(() => null), rooms) : new Map();
  const matches = [...services.values()].filter(s => s.services.length);
  const campuses = new Map(data.campuses.map(c => [c.id,c]));
  const position = new Map(placements.rooms.map(p => [p.id,p]));
  let campus, room, members, tab = 'Work', observed = new Map(), snapshot = '', activeRequest, expire;
  let pair, returnTab, inspecting, studying;
  const preview = makePreview(data.rooms,matchMedia('(prefers-reduced-motion: reduce)').matches);
  const world = await createWorld(data,placements,navigate,notify,preview);

  function targetIds() {
    if (pair) return [pair.from,pair.to];
    return room ? [room.id] : campus ? members.map(r=>r.id) : [...rooms.keys()];
  }

  function traceLink(edge) {
    return '#trace/'+encodeURIComponent(edge.from)+'/'+encodeURIComponent(edge.to);
  }
  function signalControls() {
    const ids=targetIds(), current=preview.state(ids[0]);
    const same=ids.every(id=>preview.state(id)===current);
    const scope=pair?'Both rooms':room?room.id:campus?'Campus '+pad(campus.number):'All Backrooms';
    $('stage').dataset.scope=pair?'pair':room?'room':campus?'campus':'world';
    $('signalBar').hidden=!preview.enabled;
    $('signal').setAttribute('aria-pressed',preview.enabled);
    $('previewCaption').textContent='Preview  /  '+scope;
    for (const button of document.querySelectorAll('[data-state]')) {
      button.setAttribute('aria-pressed',same && button.dataset.state===current);
      button.title='Preview '+scope+' as '+modeTitle[button.dataset.state];
    }
    $('motion').innerHTML=icon(preview.paused?'play':'pause');
    $('motion').title=preview.paused?'Play pulses':'Pause pulses';
    $('motion').setAttribute('aria-label',$('motion').title);
    $('motion').disabled=!(preview.beams && preview.cables);
    $('speed').value=preview.speed;
    $('rate').value=preview.speed+'×';
    for (const box of document.querySelectorAll('[data-effect]')) {
      const key=box.dataset.effect;
      box.checked=preview[key];
      box.disabled=(!preview.cables && ['beams','full','backbone'].includes(key)) ||
        (campus && ['full','backbone'].includes(key)) || (!campus && key==='glass');
    }
    for (const dot of document.querySelectorAll('[data-lamp]')) {
      dot.dataset.status=preview.enabled?preview.state(dot.dataset.lamp):'off';
      dot.title=preview.enabled?'Preview · '+modeTitle[dot.dataset.status]:'Preview off';
    }
    for (const control of panel.querySelectorAll('[data-end]')) {
      control.setAttribute('aria-pressed',preview.enabled && preview.state(control.dataset.end)===control.dataset.value);
    }
    for (const badge of panel.querySelectorAll('[data-beam]')) {
      const edge=data.edges.find(e=>e.id===badge.dataset.beam);
      const state=signalState(preview,edge);
      badge.dataset.status=state;
      badge.textContent=!preview.enabled?'Preview off':state==='off'?'Connectors off':state==='error'?'Error · transfer blocked':
        state==='inactive'?'Inactive · no transfer':!preview.beams?'Pulses off':preview.paused?'Active · paused':'Active · sending';
    }
  }
  function refresh() {
    signalControls();
    world.refresh();
  }
  function tuning(open) {
    $('tuning').hidden=!open;
    $('tune').setAttribute('aria-expanded',open);
  }
  $('signal').onclick=()=>{
    preview.enabled=!preview.enabled;
    refresh();
  };
  $('tune').onclick=()=>tuning($('tuning').hidden);
  $('closeTuning').onclick=()=>{tuning(false);$('tune').focus();};
  for (const control of document.querySelectorAll('[data-state]')) control.onclick=()=>{
    preview.set(targetIds(),control.dataset.state);
    refresh();
  };
  for (const box of document.querySelectorAll('[data-effect]')) box.onchange=()=>{
    preview[box.dataset.effect]=box.checked;
    refresh();
  };
  $('motion').onclick=()=>{preview.paused=!preview.paused; refresh();};
  $('restore').onclick=()=>{preview.reset(); refresh();tuning(false);};
  $('speed').oninput=()=>{preview.speed=Number($('speed').value);refresh();};

  function pairPanel() {
    const endpoint=(id,title)=>'<section class="section"><h3 class="subhead">'+title+'</h3>'+
      '<button class="item" data-room="'+esc(id)+'">'+esc(id)+icon('next')+'</button>'+
      '<div class="end-states">'+states.map(s=>'<button data-end="'+esc(id)+'" data-value="'+s+'">'+modeTitle[s]+'</button>').join('')+'</div></section>';
    return '<div class="panel-head"><div class="topline"><span class="eyebrow">Request preview</span>'+close+
      '</div><h2>Signal path</h2><div class="sub" data-beam="'+esc(pair.id)+'"></div></div>'+
      '<div class="reading scroller">'+endpoint(pair.from,'From')+endpoint(pair.to,'To')+
      '<section class="section"><h3 class="subhead">Declared request</h3><p>'+esc(pair.request)+'</p></section>'+
      '<p class="sub">This is a proposed physical route. The pulse simulates a transfer when both rooms are active.</p></div>'+
      '<div class="panel-foot"><button class="action" id="leaveTrace">'+icon('back')+'Connections</button></div>';
  }


  function navigate(kind,id) {
    if (modal.open) modal.close();
    const target = kind === 'world' ? '#world' : '#' + kind + '/' + encodeURIComponent(id);
    if (location.hash !== target) location.hash = target;
    else route();
  }
  function up() {
    if (inspecting || studying) {
      navigate('room',room.id);
    } else if (pair) {
      returnTab='Connections';
      navigate('room',room.id);
    } else if (room) navigate('campus',room.campusId);
    else if (campus) navigate('world');
  }
  function route() {
    const [kind,id] = location.hash.slice(1).split('/');
    const prior=room;
    pair = kind==='trace' && data.edges.find(e=>traceLink(e)===location.hash && world.routes.some(r=>r.id===e.id));
    if (pair) {
      preview.enabled=true;
      preview.cables=true;
      preview.beams=true;
    }
    tuning(false);
    let key;
    try { key = decodeURIComponent(id || ''); } catch { key = ''; }
    room = pair ? rooms.get(prior && [pair.from,pair.to].includes(prior.id) ? prior.id : pair.from) :
      ['room','engraving','study'].includes(kind) && rooms.get(key);
    studying=kind==='study' && !!room && world.studyRooms.has(room.id);
    if (kind==='study' && !studying) notify('Interior study unavailable.');
    inspecting=kind==='engraving' && !!room;
    if (inspecting) preview.enabled=preview.engraving=true;
    campus = room ? campuses.get(room.campusId) : kind === 'campus' && campuses.get(key);
    members = campus ? data.rooms.filter(r => r.campusId === campus.id) : [];
    if (!campus && ['room','campus','engraving'].includes(kind)) notify('Unknown destination. Showing the constellation.');
    tab = returnTab || 'Work';
    returnTab = null;
    $('info').hidden = !!campus;
    $('trail').innerHTML = campus ? '<button data-world>'+icon('arrow')+'Constellation</button>' +
      (room ? icon('next')+'<button data-campus="'+esc(campus.id)+'">'+esc(campus.name)+'</button>' : '') : '';
    $('layerPanel').hidden = true;
    $('layers').setAttribute('aria-expanded','false');
    document.title = (room?.id || campus?.name || 'Constellation') + ' · SPAWN Observatory';
    renderPanel();
    signalControls();
    $('names').hidden=!!room && !pair;
    $('layers').hidden=!!room && !pair;
    $('inspect').hidden=!room || !!pair;
    $('inspect').setAttribute('aria-pressed',!!inspecting);
    $('inspect').title=inspecting?'Return to room':'Inspect engraved name';
    $('inspect').innerHTML=icon(inspecting?'back':'search')+(inspecting?'Room':'Engraving');
    world.show(campus,room,pair,inspecting,studying);
  }
  function roomRow(r,n,secondary) {
    return '<button data-room="'+esc(r.id)+'" class="room-row'+(observed.has(r.id)?' reported':'')+'">'+
      '<span class="idx">'+pad(n)+'</span><span>'+esc(r.id)+'<small>'+esc(secondary)+'</small></span><b data-lamp="'+esc(r.id)+'"></b>'+icon('next')+'</button>';
  }
  function purpose(r) { return r.blueprint?.purpose || services.get(r.id)?.services.join(' · ') || (r.nativeTarget ? 'Native target' : 'Native Backroom'); }
  function renderPanel() {
    panel.hidden = !campus;
    if (!campus) { panel.replaceChildren(); return; }
    if (pair) { panel.innerHTML=pairPanel(); signalControls(); return; }
    const head = '<div class="panel-head"><div class="topline"><span class="eyebrow">'+
      (room ? esc(room.site) : 'Campus '+pad(campus.number))+'</span>'+close+'</div><h2>'+
      esc(room ? room.id : campus.name)+(room?'<b data-lamp="'+esc(room.id)+'"></b>':'')+'</h2><div class="sub">'+
      (room ? esc(purpose(room)) : members.length+' Backrooms')+'</div></div>';
    if (!room) {
      panel.innerHTML = head+'<div class="scroller room-list">'+members.map((r,i)=>roomRow(r,i+1,purpose(r))).join('')+'</div>';
      return;
    }
    const i = members.indexOf(room);
    const tabs = ['Work','Connections','Details'].map(name => '<button data-tab="'+name+
      '" aria-pressed="'+(name===tab)+'">'+name+'</button>').join('');
    const step = (delta,label) => '<button class="icon" aria-label="'+label+' Backroom" data-step data-room="'+
      esc(members[(i+members.length+delta)%members.length].id)+'">'+icon(delta===1?'next':'back')+'</button>';
    panel.innerHTML = head+'<div class="tabs">'+tabs+'</div><div class="reading scroller"></div>'+
      '<div class="panel-foot"><span class="sub">'+(i+1)+' of '+members.length+' in campus</span>'+
      step(-1,'Previous')+step(1,'Next')+'</div>';
    if (world.studyRooms.has(room.id) && !inspecting) {
      const button = document.createElement('button');
      button.id = 'study';
      button.className = 'action';
      button.textContent = studying ? 'Study · Return to original' : 'View interior study';
      button.setAttribute('aria-pressed',String(studying));
      button.onclick = () => navigate(studying ? 'room' : 'study',room.id);
      panel.querySelector('.panel-head').append(button);
    }
    fillTab();
  }
  function fillTab() {
    const body = panel.querySelector('.reading');
    body.innerHTML = tab === 'Work' ? workTab(room,observed.get(room.id),services.get(room.id)) : tab === 'Connections' ?
      connectionsTab(room,data.edges) : detailsTab(room,position.get(room.id));
    for (const link of body.querySelectorAll('button[data-room]')) link.insertAdjacentHTML('beforeend',icon('next'));
    if (tab==='Connections') for (const link of body.querySelectorAll('button[data-room]')) {
      const edge=data.edges.find(e=>e.id===link.dataset.request);
      if (!edge || !world.routes.some(r=>r.id===edge.id)) continue;
      link.insertAdjacentHTML('afterend','<a class="trace" href="'+traceLink(edge)+'">'+icon('pulse')+
        'Trace '+esc(edge.from)+' → '+esc(edge.to)+'</a>');
    }
    body.scrollTop = 0;
    signalControls();
    for (const button of panel.querySelectorAll('[data-tab]')) button.setAttribute('aria-pressed',button.dataset.tab===tab);
  }
  function directory(search) {
    dialog(search ? 'Find a Backroom' : 'Campus directory',
      '<input autofocus id="query" type="search" aria-label="Search by name, campus or work" placeholder="Search by name, campus or work…">'+
      '<div class="results"></div>');
    const el = $('query'), results = modal.querySelector('.results');
    function filter() {
      const q = el.value.trim().toLowerCase();
      const list = data.rooms.filter(r => [r.id,r.campus,r.site,purpose(r),r.blueprint?.method]
        .some(value => value?.toLowerCase().includes(q)));
      results.innerHTML = !search && !q ?
        data.campuses.map(c => '<button class="item" data-campus="'+esc(c.id)+'"><span class="idx">'+
          pad(c.number)+'</span>'+esc(c.name)+'<span class="pill">'+c.roomCount+'</span>'+icon('next')+'</button>').join('') :
        list.map((r,i) => roomRow(r,i+1,r.campus+' · '+purpose(r))).join('') || '<p>No matching Backrooms.</p>';
      results.scrollTop = 0;
    }
    filter();
    el.oninput = filter;
    el.onkeydown = e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      results.querySelector('button')?.click();
    };
    el.focus();
  }
  function help() {
    const row = (text, keys) => '<div class="row"><span>'+text+'</span><span class="sub">'+keys+'</span></div>';
    dialog('Explore the constellation',
      row('Orbit','Drag')+row('Zoom','Wheel or pinch')+row('Pan','Right drag or two fingers')+
      row('Search','/ or ⌘ K')+row('Step back','Esc')+row('Reset view','F')+
      '<p>Select a campus, then a Backroom. Open Connections to follow an authored request. Use Map layers in the world view to see all 101 requests.</p>'+
      '<p>Original Tripo models, reduced for display. Select Engraving below a room to inspect its plaque. Preview adds reversible lettering, glass, lighting and proposed conduits to the original assembly. Choose a state here or at either end of a trace. Only active pairs send pulses. This simulation never starts or changes work.</p>'+
      '<p>'+world.status.edition+' · Three.js r180 · '+world.status.gpu+' · '+world.status.engine+'</p>');
  }
  function sourceDialog(message = '') {
    dialog('Data sources',
      '<div class="row"><span>F01 formation</span><span class="sub">111 rooms</span></div>'+
      '<div class="row"><span>Workflow catalog</span><span class="sub">100 blueprints</span></div>'+
      '<div class="row"><span>Declared requests</span><span class="sub">101 connections</span></div>'+
      (matches.length ? '<div class="section"><h3 class="subhead">Public services · '+esc(matches[0].checked)+'</h3>'+
        matches.map((s,i) => roomRow(rooms.get(s.id),i+1,s.services.join(' · '))).join('')+
        '<p>These rooms matched a directory search on that date. Availability can change. No work was commissioned.</p></div>' : '')+
      '<p>Catalog entries describe the intended work. A signed-in SPAWN project can also show rooms with verified checkpoints and reviewed returns.</p>'+
      '<p>Read-only. The snapshot clears after five minutes or when you leave this tab.</p>'+
      (snapshot ? '<p class="role">'+observed.size+' rooms with evidence · '+esc(snapshot)+'</p>' : '')+
      (message ? '<p class="sub warn" role="status">'+esc(message)+'</p>' : '')+
      '<button class="action" id="observe">'+icon('radio')+(snapshot?'Refresh snapshot':'Check project access')+'</button>'+
      (snapshot?' <button class="action" id="disconnect">Clear</button>':'')+
      (observed.size ? '<div class="snapshot">'+[...observed.values()].map((r,i) => roomRow(rooms.get(r.id),i+1,
        r.stages.length+' current checkpoints · '+r.reviewedReturnCount+' reviewed returns')).join('')+'</div>' : ''));
    $('observe').onclick = connect;
    if (snapshot) $('disconnect').onclick = () => { clearSnapshot(); sourceDialog(); };
  }
  function updateSnapshot() {
    $('data').classList.toggle('live',!!snapshot);
    $('data').querySelector('span').textContent = snapshot ? 'Project · '+observed.size : 'Catalog';
    world.setObserved(new Set(observed.keys()));
    renderPanel();
    signalControls();
  }
  function clearSnapshot() {
    clearTimeout(expire);
    activeRequest?.abort();
    activeRequest = null;
    observed.clear();
    snapshot = '';
    updateSnapshot();
    if ($('observe') && modal.open) sourceDialog();
  }
  async function connect() {
    clearSnapshot();
    const controller = new AbortController();
    activeRequest = controller;
    const wait = setTimeout(() => controller.abort(),12000);
    $('observe').disabled = true;
    $('observe').textContent = 'Checking project…';
    const result = await readObservations({signal:controller.signal}).catch(() => null);
    clearTimeout(wait);
    if (activeRequest !== controller) return;
    activeRequest = null;
    if (result?.status === 'available' && !document.hidden && !controller.signal.aborted) {
      observed = new Map(result.rooms.map(r => [r.id,r]));
      snapshot = new Date().toLocaleTimeString();
      expire = setTimeout(clearSnapshot,300000);
      updateSnapshot();
    }
    if (modal.open && $('observe')) sourceDialog(snapshot ? '' :
      'No verified project snapshot here. Open this viewer on the signed-in SPAWN host to read work. Catalog mode remains available.');
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && (snapshot || activeRequest)) clearSnapshot(); });
  window.addEventListener('pagehide',clearSnapshot);
  modal.addEventListener('close',() => { if (activeRequest) clearSnapshot(); });
  modal.addEventListener('click',e => { if (e.target === modal) modal.close(); });
  $('data').onclick = () => sourceDialog();
  $('find').onclick = () => directory(true);
  $('browse').onclick = () => directory(false);
  $('help').onclick = help;
  $('inspect').onclick=()=>navigate(inspecting?'room':'engraving',room.id);
  $('fit').onclick = world.fit;
  $('plus').onclick = () => world.zoom(.8);
  $('minus').onclick = () => world.zoom(1.25);
  $('full').hidden = !document.fullscreenEnabled;
  $('full').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { notify('Full screen unavailable in this window.'); }
  };
  $('layers').onclick = () => {
    $('layerPanel').hidden = !$('layerPanel').hidden;
    $('layers').setAttribute('aria-expanded',!$('layerPanel').hidden);
  };
  $('names').onclick = () => {
    $('labels').hidden = !$('labels').hidden;
    $('names').setAttribute('aria-pressed',!$('labels').hidden);
    world.setObserved(new Set(observed.keys()));
  };
  document.addEventListener('click',e => {
    if (!e.target.closest('#tuning,#tune')) tuning(false);
    if (!$('layerPanel').hidden && !e.target.closest('#layerPanel,#layers')) $('layers').click();
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.end) { preview.set([b.dataset.end],b.dataset.value); refresh(); }
    if (b.id==='leaveTrace') up();
    if (b.hasAttribute('data-dismiss')) { if (modal.open) modal.close(); else up(); }
    if (b.hasAttribute('data-world')) navigate('world');
    if (b.dataset.campus) navigate('campus',b.dataset.campus);
    if (b.dataset.room) navigate(inspecting && b.hasAttribute('data-step')?'engraving':'room',b.dataset.room);
    if (b.dataset.tab) { tab = b.dataset.tab; fillTab(); }
  });
  document.addEventListener('keydown',e => {
    if (modal.open) return;
    if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
      e.preventDefault();
      directory(true);
    } else if (e.key === 'Escape') {
      if (!$('tuning').hidden) tuning(false); else if (!$('layerPanel').hidden) $('layers').click(); else up();
    } else if (!e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'f') world.fit();
  });
  window.addEventListener('hashchange',route);
  route();
}

start().catch(error => {
  console.error(error);
  $('progress').textContent = 'Unable to load the world. Check the package and reload.';
});

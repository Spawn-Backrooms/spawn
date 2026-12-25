'use strict';
(() => {
  const data=window.FORMATION;
  if (!data) return;
  const q=(s,root=document)=>root.querySelector(s);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const two=n=>String(n).padStart(2,'0');
  const roomMap=new Map(data.rooms.map(r=>[r.id,r]));
  const campusMap=new Map(data.campuses.map(c=>[c.id,c]));
  const idUrl=(type,id)=>'#'+type+'='+encodeURIComponent(id);
  const issue=n=>'https://github.com/Spawn-Backrooms/spawn/issues/'+n;
  const ext='target="_blank" rel="noopener noreferrer"';
  const M=window.matchMedia('(max-width: 540px)');
  const fmt=v=>v.map(n=>Number(n).toFixed(1)).join(' / ');
  const getRoomTag=r=>r.site_id+' · '+r.campus_name;
  const linkRow=(url,label,cap,extra='')=>'<a class="link-row" href="'+esc(url)+'" '+extra+'><span>'+esc(label)+'</span><span>'+esc(cap)+'</span></a>';
  const metricList=rows=>'<dl class="data-table">'+rows.filter(([,v])=>v!==null&&v!==undefined&&v!=='').map(([label,v])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>';
  const state={view:0,labels:true,shown:12,section:'world',modal:null};
  const detail=q('#detail');
  const cmp=(a,b)=>a.site_id.localeCompare(b.site_id);
  const sortedRooms=[...data.rooms].sort(cmp);
  const indexedRooms=new Map(data.rooms.map(r=>[r.id,[r.id,r.campus,r.campus_name,r.site_id].join(' ').toLowerCase()]));
  function labelPins(map, photo, entries, kind) {
    map.querySelectorAll('.map-overlay,.pin').forEach(v=>v.remove());
    if (!state.labels && kind==='campus') return;
    const rect=map.getBoundingClientRect();
    if (!photo||rect.width<2||rect.height<2) return;
    const width=rect.width,height=rect.height;
    const distance=M.matches?22:kind==='room'?25:29;
    const vals=entries.filter(x=>Array.isArray(x.uv)&&x.uv.every(Number.isFinite)).map(x=>({...x,
      x:x.uv[0]*width,y:x.uv[1]*height,tx:x.uv[0]*width,ty:x.uv[1]*height}));
    const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
    for(let iter=0;iter<70;iter++){
      for(let a=0;a<vals.length;a++){
        for(let b=a+1;b<vals.length;b++){
          const p=vals[a],qv=vals[b],dx=qv.x-p.x,dy=qv.y-p.y;
          const d=Math.hypot(dx,dy);
          if(d<distance){
            const ang=(a+1)*2.4+b*.17;
            const ux=d>0.01?dx/d:Math.cos(ang),uy=d>0.01?dy/d:Math.sin(ang);
            const m=(distance-d)/2+.04;
            p.x-=ux*m;p.y-=uy*m;qv.x+=ux*m;qv.y+=uy*m;
          }
        }
      }
      vals.forEach(p=>{p.x=clamp(p.x,13,width-13);p.y=clamp(p.y,13,height-13)});
    }
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 '+width+' '+height);svg.setAttribute('aria-hidden','true');svg.classList.add('map-overlay');
    for(const p of vals){
      if(Math.hypot(p.x-p.tx,p.y-p.ty)>3){
        const line=document.createElementNS(svg.namespaceURI,'line');
        for(const [k,v] of Object.entries({x1:p.tx,y1:p.ty,x2:p.x,y2:p.y}))line.setAttribute(k,v);
        svg.append(line);
      }
    }
    map.append(svg);
    for(const p of vals){
      const a=document.createElement('a');
      a.href=idUrl(kind,p.id);a.className='pin '+(kind==='room'?'campus-pin':'');
      a.style.left=(100*p.x/width)+'%';a.style.top=(100*p.y/height)+'%';
      a.textContent=p.num;a.dataset.tip=p.name;a.setAttribute('aria-label',p.name+' · open '+kind);map.append(a);
    }
  }
  const mapStates=new WeakMap();
  const observer=new ResizeObserver(entries=>entries.forEach(e=>{
    const s=mapStates.get(e.target);if(s)labelPins(e.target,s.shot,s.entries,s.kind);
  }));
  function drawMap(map, shot, entries, kind, alt) {
    observer.unobserve(map);map.replaceChildren();
    if(!shot)return;
    const img=document.createElement('img');img.src=shot.display||shot.src;img.alt=alt;
    img.width=shot.size[0];img.height=shot.size[1];map.append(img);
    const s={shot,entries,kind};mapStates.set(map,s);observer.observe(map);
    requestAnimationFrame(()=>labelPins(map,shot,entries,kind));
  }
  function renderWorld(){
    const item=data.worlds[state.view];if(!item)return;
    q('#view-tabs').innerHTML=data.worlds.map((v,i)=>'<button type="button" data-view="'+i+'" aria-pressed="'+(i===state.view)+'">'+esc(v.label)+'</button>').join('');
    drawMap(q('#world-map'),item,data.campuses.map(c=>({uv:item.campuses[c.id],id:c.id,num:two(c.number),name:c.name})),'campus','Blender '+item.label.toLowerCase()+' view of the assembled Observatory formation');
    q('#world-caption').textContent=item.label+' · '+item.size.join(' × ')+' px';
    q('#world-full').href=item.src;
    q('#world-caption').href=item.receipt;
    const lab=q('#labels');lab.setAttribute('aria-pressed',String(state.labels));lab.textContent=state.labels?'Hide campus labels':'Show campus labels';
  }
  q('#view-tabs').addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(b){state.view=Number(b.dataset.view);renderWorld();q('[data-view="'+state.view+'"]').focus()}});
  q('#labels').addEventListener('click',()=>{state.labels=!state.labels;renderWorld()});
  q('#revision').textContent=data.revision+' / Public geometry / '+data.status;
  const campusLink=c=>idUrl('campus',c.id);
  q('#campus-key-list').innerHTML=data.campuses.map(c=>'<a class="key-item" href="'+campusLink(c)+'"><span class="ord">'+two(c.number)+'</span><span class="name">'+esc(c.name)+'</span><span class="count">'+c.members.length+'</span></a>').join('');
  q('#campus-grid').innerHTML=data.campuses.map(c=>'<a class="campus-card" href="'+campusLink(c)+'">'+(c.shot?'<div class="preview"><img loading="lazy" src="'+esc(c.shot.thumb||c.shot.src)+'" width="'+c.shot.size[0]+'" height="'+c.shot.size[1]+'" alt="'+esc(c.name)+' campus in the Blender formation"></div>':'')+'<div class="title-line"><span class="ord">'+two(c.number)+'</span><span class="campus-title">'+esc(c.name)+'</span></div><span class="sub">'+c.members.length+' room sites</span></a>').join('');
  q('#campus-filter').innerHTML+=[...data.campuses].map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
  function roomsList(){
    const query=q('#query').value.trim().toLowerCase().split(/\s+/).filter(Boolean), campus=q('#campus-filter').value;
    const matches=sortedRooms.filter(r=>(!campus||r.campus===campus)&&query.every(s=>indexedRooms.get(r.id).includes(s)));
    const subset=matches.slice(0,state.shown);
    q('#room-total').textContent=matches.length+' '+(matches.length===1?'room':'rooms')+(matches.length>subset.length?' · showing '+subset.length:'');
    q('#room-empty').hidden=!!matches.length;
    q('#room-list').innerHTML=subset.map(r=>'<a class="room-row" href="'+idUrl('room',r.id)+'"><img loading="lazy" src="'+esc(r.views.thumbnail||r.views.facing.url)+'" width="57" height="39" alt=""><span><strong>'+esc(r.id)+'</strong><small>'+esc(getRoomTag(r))+'</small></span><span aria-hidden="true">↗</span></a>').join('');
    const more=q('#room-more');more.hidden=matches.length<=subset.length;
    more.textContent='Show all '+matches.length+' rooms';
  }
  q('#filter-form').addEventListener('submit',e=>e.preventDefault());
  q('#filter-form').addEventListener('input',()=>{state.shown=12;roomsList()});
  q('#clear').onclick=()=>{q('#filter-form').reset();state.shown=12;roomsList();q('#query').focus()};
  q('#room-more').onclick=()=>{state.shown=Infinity;roomsList()};
  q('#exception-grid').innerHTML=data.rooms.filter(r=>r.entranceReview).map(r=>'<a href="'+idUrl('room',r.id)+'"><strong>'+esc(r.id)+'</strong><span>'+esc(r.entranceReview.name)+'</span></a>').join('');
  q('#world-drawings').innerHTML=data.links.tech.filter(l=>['Plan','Elevation','Room coordinates'].includes(l.title)).map(l=>'<a href="'+esc(l.url)+'">'+esc(l.title)+' ↗</a>').join('');
  q('#world-drawings').innerHTML+='<a href="#entrance-review">Entrance findings ↗</a>';
  q('#team-links').innerHTML=data.links.team.map(a=>linkRow(a.url,a.title,a.format)).join('');
  q('#file-section-title').textContent='Editable geometry & site data';
  q('#edition-note').textContent='The room files resolve in the sibling world-checkpoint-v1 directory of this repository.';
  q('#tech-links').innerHTML=data.links.tech.filter(l=>!['Plan','Elevation'].includes(l.title)).map(a=>linkRow(a.url,a.title,a.format)).join('');
  q('#check-links').innerHTML=data.links.checks.map(a=>linkRow(a.url,a.title,a.format)).join('');
  q('#issue-links').innerHTML=data.links.issues.map(a=>linkRow(issue(a.number),a.title,'#'+a.number,ext)).join('');
  q('#disposition').textContent='The assembly preserves 97 prior placements and 57 existing work and economy curves. Campus ownership and service access remain under separate review.';
  function statusSummary(r) {
    const text=String(r.status||'');
    if(text.toLowerCase().includes('retain')) return 'Retained site';
    return text ? text+' site' : 'Site under review';
  }
  function resetModalImages(){const m=q('#campus-map');if(m){observer.unobserve(m);mapStates.delete(m)}}

  function campusView(c){
    resetModalImages();
    const members=c.members.map(id=>roomMap.get(id));
    const shot=c.shot;
    const figure=shot?'<figure class="campus-photo"><div class="img-map" id="campus-map"></div><figcaption class="img-caption"><span>Labels project room centers; geometry may overlap.</span><span class="photo-links"><a href="'+esc(shot.receipt)+'">Camera record</a><a href="'+esc(shot.src)+'">Full render ↗</a></span></figcaption></figure>':'';
    q('#detail-body').innerHTML='<div class="detail-heading"><div><div class="eyebrow">Campus '+two(c.number)+' / '+esc(c.id)+'</div><h2 id="detail-title">'+esc(c.name)+'</h2></div><span class="status-badge">'+members.length+' room sites</span></div>'+figure+'<div class="detail-columns"><div><h3>Campus placement</h3><p>The arrangement is a proposed world layout. All positions use Blender world XYZ in metres, with Z up.</p></div>'+metricList([['Campus ID',c.id],['Site revision',data.revision],['Campus center · XYZ, m',fmt(c.center)],['Arrival point · XYZ, m',fmt(c.entry)]])+'</div><div class="campus-panel-title"><h3>Room sites</h3><span class="data-label">'+members.length+' sites</span></div><div class="campus-rooms">'+members.map(r=>'<a href="'+idUrl('room',r.id)+'" class="campus-room"><b>'+esc(r.id)+'</b><small>'+esc(r.site_id)+'</small></a>').join('')+'</div><div class="actions"><a href="layout/sites.csv">Site ledger · CSV</a><a href="'+issue(1268)+'" '+ext+'>Site approval · #1268 ↗</a></div>';
    if(shot)drawMap(q('#campus-map'),shot,members.map(r=>({id:r.id,name:r.id,uv:shot.rooms[r.id],num:r.site_id.split('-').pop()})),'room',c.name+' campus in the public geometry model');
    q('#modal-back').textContent='← World';
  }
  function roomView(r){
    resetModalImages();
    const c=campusMap.get(r.campus), review=r.entranceReview;
    const notice=review?'<div class="entrance-warning"><strong>'+esc(review.name)+'</strong><p>'+esc(review.note)+'</p><span class="exception-links">'+(review.section?'<a href="team/Entrance-review.pdf">Measured sections · PDF ↗</a>':'')+'<a href="checks/door-approaches.json">Measurements ↗</a></span></div>':'';
    const photos=[['facing','Source-facing geometry'],['working','Working geometry']].map(([k,t])=>{
      const im=r.views[k];return '<figure><figcaption class="img-caption"><span>'+t+'</span><a href="'+esc(im.url)+'">Open ↗</a></figcaption><a href="'+esc(im.url)+'" class="photo-link"><img src="'+esc(im.url)+'" alt="'+esc(r.id+' · '+t.toLowerCase()+' in Blender')+'"></a></figure>';
    }).join('');
    const note=r.id==='GRAIN-02'?'The furnished restoration room retains its registered location.':r.id==='SPLICE-01'?'F01 proposes a new site. The two original SPLICE master placements retain their existing identities.':'This room is placed at a proposed F01 site.';
    q('#detail-body').innerHTML='<div class="detail-heading"><div><div class="eyebrow">'+esc(c.name)+' / '+esc(r.site_id)+'</div><h2 id="detail-title">'+esc(r.id)+'</h2></div><span class="status-badge">'+esc(statusSummary(r))+'</span></div>'+notice+'<div class="room-photos">'+photos+'</div><p class="photo-context">Both views are Blender geometry renders. Appearance and approved-reference comparisons belong to the owner-held review.</p><div class="detail-columns"><div><h3>World placement</h3><p>'+note+'</p><div class="actions"><a href="'+campusLink(c)+'">Locate in '+esc(c.name)+' ↗</a><a href="'+esc(r.blend)+'">Editable public room · BLEND</a></div></div>'+metricList([['Site ID',r.site_id],['World center · XYZ, m',fmt(r.center)],['Entrance · XYZ, m',fmt(r.door)],['Size · W / D / H, m',fmt([r.width,r.depth,r.height])],['Coordinate frame','World XYZ · metres · Z up']])+'</div><details class="asset-disclosure"><summary>Geometry source and review</summary>'+metricList([['Room ID',r.id],['Public native SHA-256',r.publicSha],['Site revision',data.revision],['Room asset',r.publicPath]])+'<div class="actions"><a href="../world-checkpoint-v1/room-register.csv">Public room register</a><a href="'+issue(1269)+'" '+ext+'>Installation · #1269 ↗</a><a href="'+issue(1271)+'" '+ext+'>Art review · #1271 ↗</a></div></details>';
    q('#modal-back').textContent='← '+c.name;
  }
  function route(){
    const hash=location.hash.slice(1);let id,kind;
    if(hash.startsWith('campus=')||hash.startsWith('room=')){kind=hash.split('=')[0];try{id=decodeURIComponent(hash.slice(kind.length+1))}catch(e){id=''}}
    const entity=kind==='room'?roomMap.get(id):kind==='campus'?campusMap.get(id):null;
    if(entity){
      const already=detail.open;state.modal={kind,id};
      if(kind==='campus')campusView(entity);else roomView(entity);
      if(!already)detail.showModal();document.body.classList.add('with-modal');detail.scrollTop=0;
      document.title=(kind==='room'?id:entity.name)+' · SPAWN Observatory';
      if(already)q('#modal-back').focus({preventScroll:true});
      return;
    }
    state.modal=null;resetModalImages();if(detail.open)detail.close();
    document.body.classList.remove('with-modal');document.title='Formation geometry · SPAWN Observatory';
    if(['world','campuses','rooms','handoff'].includes(hash))state.section=hash;
    document.querySelectorAll('.top nav a').forEach(a=>{
      if(a.getAttribute('href')==='#'+state.section)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current');
    });
  }
  function closeDialog(){location.hash=state.section}
  q('#modal-close').onclick=closeDialog;
  q('#modal-back').onclick=()=>{if(state.modal?.kind==='room')location.hash=campusLink(campusMap.get(roomMap.get(state.modal.id).campus));else closeDialog()};
  detail.addEventListener('cancel',e=>{e.preventDefault();closeDialog()});
  detail.addEventListener('click',e=>{if(e.target===detail){const r=detail.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDialog()}});
  document.addEventListener('click',e=>{const link=e.target.closest('a[href^="#campus="],a[href^="#room="]');if(link&&!detail.open){const s=link.closest('section');if(s?.id)state.section=s.id}});
  window.addEventListener('hashchange',route);
  roomsList();renderWorld();route();
})();

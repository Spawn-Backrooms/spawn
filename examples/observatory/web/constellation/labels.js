// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
const SVG = "http://www.w3.org/2000/svg";
const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
const compass = [[1,-1],[-1,-1],[1,1],[-1,1],[1,0],[-1,0],[0,-1],[0,1]];

function overlaps(a, b, gap = 4) {
  return a.x < b.x + b.w + gap && a.x + a.w + gap > b.x &&
    a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
}

function reservedSpace(container, width, height) {
  const outer = container.getBoundingClientRect();
  const boxes = [];
  for (const id of ["info", "trail", "lower", "signalBar"]) {
    const el = container.ownerDocument.getElementById(id);
    if (!el || el.hidden || !el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    if (r.width && r.height) {
      boxes.push({x:r.left-outer.left, y:r.top-outer.top, w:r.width, h:r.height});
    }
  }
  return boxes.filter(b => b.x < width && b.y < height);
}

function clearance(point, box) {
  return Math.hypot(point.x-clamp(point.x, box.x, box.x+box.w),
    point.y-clamp(point.y, box.y, box.y+box.h));
}

// Keep the first view legible around the silhouettes of the published F01 formation.
// Once the camera moves, the collision solver places labels from the current projection.
const initialOffsets = [
  [-216,-54], [-26,-162], [244,0], [128,90], [-215,-58], [206,-115],
  [-135,97], [0,-150], [50,100], [207,45], [-120,95],
];

function place(item, size, width, height, fixed, occupied, items, previous) {
  const pad = Math.min(8, Math.max(3, width / 100));
  const [w,h] = size;
  if (w + 2*pad > width || h + 2*pad > height) return null;
  const radius = clamp(item.radius || 0, 4, Math.min(width,height)*0.24);
  let best = null;
  if (item.initialView && item.kind === "campus" && width >= 1000 && height >= 560) {
    const [x,y] = initialOffsets[item.number-1];
    const scale = Math.min(width/1600,height/934);
    const box = {x:Math.round(clamp(item.x+x*scale-w/2,pad,width-w-pad)),
      y:Math.round(clamp(item.y+y*scale-h/2,pad,height-h-pad)),w,h};
    if (![...fixed,...occupied].some(other => overlaps(box,other))) return box;
  }
  function consider(x,y) {
    const box = {x:Math.round(clamp(x,pad,width-w-pad)), y:Math.round(clamp(y,pad,height-h-pad)), w,h};
    if (fixed.some(b=>overlaps(box,b,5)) || occupied.some(b=>overlaps(box,b))) return;
    const distance = clearance(item,box);
    let cost = distance + Math.max(0,radius-distance)*2.4;
    for (const other of items) {
      if (other === item) continue;
      const r = clamp(other.radius || 0, 4, 56);
      cost += Math.max(0,r-clearance(other,box))*1.5;
    }
    if (previous) cost += 0.12*Math.hypot(box.x-item.x-previous.dx,box.y-item.y-previous.dy);
    if (!best || cost < best.cost) best = {box,cost};
  }
  for (const extra of [7,26,54]) {
    for (const [dx,dy] of compass) {
      const reach = (radius+extra)/Math.hypot(dx,dy);
      consider(item.x+dx*reach-(dx<0?w:dx===0?w/2:0),
        item.y+dy*reach-(dy<0?h:dy===0?h/2:0));
    }
  }
  if (!best) {
    // Endpoints are sometimes coincident in an edge-on orbit. Search screen rails for free space.
    for (let y=pad; y<=height-h-pad+1; y+=h+5) {
      for (let x=pad; x<=width-w-pad+1; x+=Math.max(12,Math.min(w/2,48))) consider(x,y);
      consider(width-w-pad,y);
    }
  }
  return best?.box ?? null;
}

export class Labels {
  #container;
  #svg;
  #entries = new Map();
  #highlighted = null;
  #fontState = "";

  constructor(container) {
    this.#container = container;
    this.#svg = container.ownerDocument.createElementNS(SVG, "svg");
    this.#svg.setAttribute("aria-hidden","true");
    this.#svg.setAttribute("focusable","false");
    this.#svg.style.pointerEvents = "none";
    container.prepend(this.#svg);
  }

  #entry(item) {
    const key = item.kind + ":" + item.id;
    if (this.#entries.has(key)) return this.#entries.get(key);
    const doc = this.#container.ownerDocument;
    const group = doc.createElementNS(SVG,"g");
    const line = doc.createElementNS(SVG,"line");
    const point = doc.createElementNS(SVG,"circle");
    line.setAttribute("stroke-width","0.85");
    point.setAttribute("fill","#65d9ae");
    point.setAttribute("r","1.9");
    group.append(line,point);
    this.#svg.append(group);
    const button = doc.createElement("button");
    button.className = "map-label";
    button.type = "button";
    button.dataset[item.kind] = String(item.id);
    const number = doc.createElement("span");
    const name = doc.createTextNode("");
    const count = doc.createElement("small");
    button.append(number,name,count);
    this.#container.append(button);
    const entry = {button, group, line, point, number, name, count, hovered:false, focused:false};
    const state = (prop,on) => () => { entry[prop]=on; this.#paint(entry); };
    button.addEventListener("pointerenter",state("hovered",true));
    button.addEventListener("pointerleave",state("hovered",false));
    button.addEventListener("focus",state("focused",true));
    button.addEventListener("blur",state("focused",false));
    this.#entries.set(key,entry);
    return entry;
  }

  #paint(entry) {
    const hot = this.#highlighted===String(entry.item.id) || entry.hovered || entry.focused;
    entry.button.classList.toggle("hot",hot);
    entry.line.setAttribute("stroke",hot?"#65e2b6":"#81aca3");
    entry.line.setAttribute("opacity",hot?".86":".56");
    entry.point.setAttribute("r",hot?"3":"1.9");
  }

  #format(entry, compact) {
    const {item} = entry;
    entry.name.data = compact ? "" : item.name;
    entry.count.hidden = compact || item.kind!=="campus" || item.count==null;
    entry.compact = compact;
  }

  draw(items, width, height) {
    const good = items.filter(i=>Number.isFinite(i.x) && Number.isFinite(i.y) && i.x>=0 && i.y>=0 && i.x<=width && i.y<=height);
    const active = new Set(good.map(i=>i.kind+":"+i.id));
    for (const [key,e] of this.#entries) {
      if (active.has(key)) continue;
      e.button.hidden=true;
      e.group.style.display="none";
      e.hovered=false;
      e.previous=null;
    }
    if (!good.length || width<1 || height<1) return;
    // Re-measure only after a media breakpoint, font load, or content change.
    const fontState = this.#container.ownerDocument.fonts?.status ?? "";
    const media = this.#container.ownerDocument.defaultView?.innerWidth ?? width;
    const metrics = [media<=740,media<=900,this.#container.ownerDocument.defaultView?.innerHeight<=565,fontState].join("|");
    const changed = this.#fontState!==metrics;
    this.#fontState=metrics;
    const entries = good.map(item=>{
      const e=this.#entry(item);
      const signature=JSON.stringify([item.name,item.number,item.count,item.reported]);
      if (e.signature!==signature || changed || !e.fullSize) {
        e.item=item;
        e.signature=signature;
        e.number.textContent=String(item.number).padStart(2,"0");
        e.count.textContent=item.count==null?"":String(item.count);
        const title=item.kind==="campus" && item.count!=null ? item.name+" · "+item.count+" Backrooms" : item.name;
        e.button.title=title;
        e.button.setAttribute("aria-label",title);
        e.button.classList.toggle("reported",Boolean(item.reported));
        e.fullSize=null;
        this.#format(e,false);
      }
      e.item=item;
      e.button.hidden=false;
      e.group.style.display="";
      return e;
    });
    for (const e of entries) {
      if (e.fullSize) continue;
      e.fullSize=[e.button.offsetWidth,e.button.offsetHeight];
      const style=getComputedStyle(e.button);
      e.compactSize=[Math.ceil(e.number.offsetWidth+parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+2+
        (e.item.reported?5+parseFloat(style.columnGap||0):0)),e.fullSize[1]];
    }
    const fixed=reservedSpace(this.#container,width,height);
    const occupied=[];
    for (const e of entries) {
      const i=e.item;
      const dense=width<420 && good.length>6;
      const formats=dense?[true]:[false,true];
      let box=null, compact=false;
      for (compact of formats) {
        box=place(i,compact?e.compactSize:e.fullSize,width,height,fixed,occupied,good,e.previous);
        if (box) break;
      }
      if (!box) {
        e.button.hidden=true;
        e.group.style.display="none";
        continue;
      }
      if (e.compact!==compact) this.#format(e,compact);
      occupied.push(box);
      e.previous={dx:box.x-i.x,dy:box.y-i.y};
      e.button.style.transform="translate("+box.x+"px,"+box.y+"px)";
      const sx=Math.round(i.x*2)/2, sy=Math.round(i.y*2)/2;
      e.point.setAttribute("cx",sx);
      e.point.setAttribute("cy",sy);
      e.line.setAttribute("x1",sx);
      e.line.setAttribute("y1",sy);
      e.line.setAttribute("x2",clamp(sx,box.x,box.x+box.w));
      e.line.setAttribute("y2",clamp(sy,box.y,box.y+box.h));
      this.#paint(e);
    }
  }

  highlight(id) {
    this.#highlighted=id==null?null:String(id);
    for (const e of this.#entries.values()) this.#paint(e);
  }
}

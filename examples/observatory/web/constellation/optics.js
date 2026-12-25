// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Independent inserts only. All positions in this module are in the original GLB scene frame.
import * as T from '../vendor/three.module.js';

import { plaqueFrame } from './engraving.js';

const vector = a => new T.Vector3(...a);
const up = vector([0,1,0]);
const white = new T.Color(0xffffff);
export const colors = { active:0x4cffa9, inactive:0x7a929d, error:0xff573c };

function texture(width,height,paint) {
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  paint(el.getContext('2d'),width,height);
  const map = new T.CanvasTexture(el);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

function gradient(context,w,h,stops) {
  const fill = context.createLinearGradient(0,0,0,h);
  for (const [t,color] of stops) fill.addColorStop(t,color);
  context.fillStyle = fill;
  context.fillRect(0,0,w,h);
}

export function bloomMap() {
  return texture(128,128,(ctx,w,h) => {
    const fill = ctx.createRadialGradient(64,64,0,64,64,64);
    for (const [p,a] of [[0,1],[.08,.85],[.21,.52],[.43,.18],[.73,.04],[1,0]])
      fill.addColorStop(p,'rgba(255,255,255,'+a+')');
    ctx.fillStyle = fill;
    ctx.fillRect(0,0,w,h);
  });
}

function makeGlass() {
  // A low-contrast reflection card. The live reflection vector moves with the eye.
  const film = texture(512,256,(ctx,w,h) => {
    gradient(ctx,w,h,[[0,'#afeafa87'],[.14,'#6499aa5e'],[.56,'#3e789641'],[.65,'#142d343a'],[.97,'#42707958'],[1,'#cfebed75']]);
    for (const [u,width,a] of [[.11,36,.11],[.189,2,.18],[.53,80,.055],[.74,13,.07],[.77,2,.1]]) {
      const x = w*u;
      ctx.fillStyle = 'rgba(190,227,235,'+a+')';
      ctx.beginPath();
      ctx.moveTo(x,0); ctx.lineTo(x+width,0); ctx.lineTo(x+width-124,h);
      ctx.lineTo(x-124,h); ctx.fill();
    }
  });
  const sky = texture(1024,512,(ctx,w,h) => {
    gradient(ctx,w,h,[[0,'#90a5b8'],[.29,'#cbe4ef'],[.47,'#6196ae'],[.55,'#19252a'],[.85,'#233a43'],[1,'#728792']]);
    for (const x of [49,255,443,570,950]) {
      ctx.fillStyle='#dcfaff';
      ctx.fillRect(x,160,7,90);
      ctx.fillStyle='#62838a';
      ctx.fillRect(x+12,172,21,79);
    }
  });
  sky.mapping = T.EquirectangularReflectionMapping;
  return new T.MeshStandardMaterial({
    color:0xe1f5fa, roughness:.135, metalness:.65, envMap:sky, envMapIntensity:1.1,
    map:film, opacity:.69, transparent:true, side:T.DoubleSide, depthWrite:false, forceSinglePass:true,
  });
}

function paneMesh(pane,loc,material) {
  const points = [], uvs = [], idx = [];
  for (const [i,[x,bottom,top,z]] of pane.entries()) {
    points.push(loc(x,bottom,z),loc(x,top,z));
    uvs.push(i/(pane.length-1),0,i/(pane.length-1),1);
    const v=i*2;
    if (i) idx.push(v-2,v,v-1, v-1,v,v+1);
  }
  const geometry = new T.BufferGeometry().setFromPoints(points);
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  const mesh = new T.Mesh(geometry,material);
  mesh.renderOrder = 3;
  return mesh;
}

export function makeOptics(glass, lights, lettering) {
  const material = makeGlass(), bloom = bloomMap();
  const box = new T.BoxGeometry(), plane = new T.PlaneGeometry();
  const casing = new T.MeshStandardMaterial({color:0x253135,metalness:.55,roughness:.45});
  const glassEdge = new T.MeshBasicMaterial({color:0xaeceed,transparent:true,opacity:.31,depthWrite:false});
  const settings = Object.fromEntries(Object.entries(colors).map(([name,color]) => {
    const lens = new T.MeshBasicMaterial({color:new T.Color(color).lerp(white,name==='error'?.035:.44)});
    const halo = new T.MeshBasicMaterial({map:bloom, color, transparent:true, opacity:.88,
      depthWrite:false, blending:T.AdditiveBlending, side:T.DoubleSide, forceSinglePass:true});
    return [name,{lens,halo}];
  }));
  const local = new Map();
  function build(site) {
    const id = site.room.id;
    const {front,panes} = glass.rooms[id];
    const normal = vector(front), right = up.clone().cross(normal);
    const loc = (x,y,z) => right.clone().multiplyScalar(x).addScaledVector(normal,z).addScaledVector(up,y);
    const group = new T.Group(), glazing = new T.Group(), fixtures = new T.Group();
    const lenses=[],halos=[],sources=[];
    group.name='Window and lighting study';
    group.add(glazing,fixtures);
    site.root.add(group);

    function bar(parent,geo,mat,center,axis,n,w,h,d) {
      const mesh = new T.Mesh(geo,mat);
      const vertical = n.clone().cross(axis).normalize();
      const facing = axis.clone().cross(vertical);
      mesh.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(axis,vertical,facing));
      mesh.position.copy(center);
      mesh.scale.set(w,h,d);
      parent.add(mesh);
      return mesh;
    }
    function lamp(center,axis,facing,length,width,rail) {
      const point = center.clone().addScaledVector(facing,.0016);
      if (rail) bar(fixtures,box,casing,center.clone().addScaledVector(up,.0035),
        axis,facing,length+.013,width*2.25,.012);
      lenses.push(bar(fixtures,box,settings.active.lens,point,axis,facing,length,width,.003));
      const glow = bar(fixtures,plane,settings.active.halo,point.clone().addScaledVector(facing,.003),
        axis,facing,Math.max(.13,length*1.81),Math.max(.063,width*11),1);
      glow.renderOrder=4;
      halos.push(glow);
    }
    for (const pane of panes) {
      glazing.add(paneMesh(pane,loc,material));
      const [x0,y0,h,z0]=pane[0], [x1,,,z1]=pane.at(-1);
      const span = x1-x0, anchors = span>.56 ? [.245,.755] : [.5];
      // An inset rail follows the head of each bay. Avoid a full-width light across any portal.
      for (const t of anchors) {
        const i=Math.round(t*(pane.length-1));
        const x=pane.length===2 ? x0+span*t : pane[i][0];
        const z=pane.length===2 ? z0+(z1-z0)*t : pane[i][3];
        let n=normal,axis=right;
        if (pane.length>2) {
          const l=pane[i-1],r=pane[i+1];
          axis=loc(r[0]-l[0],0,r[3]-l[3]).normalize();
          n=axis.clone().cross(up);
        }
        const len=Math.min(.18,span*(anchors.length===2?.215:.36));
        const point=loc(x,h-.014,z).addScaledVector(n,-.012);
        lamp(point,axis,n,len,.0045,true);
        sources.push(point.clone().addScaledVector(n,-.15).addScaledVector(up,-(h-y0)*.22));
      }
      if (pane.length===2) {
        bar(glazing,box,glassEdge,loc((x0+x1)*.5,y0+.002,(z0+z1)*.5),right,normal,span,.001,.001);
      }
    }
    // Some inferred highlights are light spilled onto the old sign. The new plate
    // covers them. Suppress those lenses while it is fitted, including their glow.
    const plate=lettering.rooms[id], inverse=plaqueFrame(plate).invert();
    const covered=[];
    for (const strip of lights.rooms[id] || []) {
      const axis = vector(strip.axis).normalize(), n = vector(strip.normal).normalize();
      if (Math.abs(axis.dot(n)) > .96) continue;
      lamp(vector(strip.center),axis,n,strip.length,Math.min(.008,strip.width*.8),false);
      const hit=vector(strip.center).applyMatrix4(inverse);
      if (Math.abs(hit.x)<plate.width/2 && Math.abs(hit.y)<plate.height/2 &&
          hit.z<=0 && hit.z>-.02) covered.push(lenses.at(-1),halos.at(-1));
    }
    if (!sources.length) {
      const [x,y,z] = site.p.registration.rawEntranceLocal || [0,site.p.bounds.max[1]*.2,0];
      sources.push(vector([x,y,z]).addScaledVector(normal,-.08).addScaledVector(up,.12));
    }
    const result = {group,glazing,fixtures,lenses,halos,sources,covered};
    local.set(id,result);
    return result;
  }

  // Only the currently inspected room or pair uses real point sources.
  const points = Array.from({length:3},() => new T.PointLight(colors.active,0,1,2));
  return function place(visible,preview,mode,scene) {
    for (const item of local.values()) item.group.visible=false;
    for (const point of points) point.visible=false;
    if (!preview.enabled || mode==='world') return;
    let k=0;
    for (const site of visible) {
      const item=local.get(site.room.id) || build(site);
      const state=preview.state(site.room.id);
      const lit=preview.lamps && state!=='inactive';
      item.group.visible=true;
      item.glazing.visible=preview.glass;
      item.fixtures.visible=lit;
      if (!lit) continue;
      for (const part of item.covered) part.visible=!preview.engraving;
      for (const lens of item.lenses) lens.material=settings[state].lens;
      for (const halo of item.halos) halo.material=settings[state].halo;
      if (mode==='campus') continue;
      const sources = item.sources.slice(0,mode==='pair'?1:3);
      const scale=site.p.scale;
      for (const source of sources) {
        const point=points[k++];
        point.visible=true;
        if (!point.parent) scene.add(point);
        point.position.copy(source).applyMatrix4(site.root.matrix);
        point.color.set(colors[state]).lerp(white,state==='active'?.11:.025);
        point.intensity=scale*scale*(state==='error'?.34:.3)/Math.sqrt(sources.length);
        point.distance=scale*.68;
      }
    }
  };
}

// The source GLBs have mint highlights painted into base colour. Keep their original
// texture and GPU source separate from the reversible, unlit display copy.
const lampMaps = new WeakMap();
export function shadeLamps(root, dim, release=false) {
  let record=lampMaps.get(root);
  if (!record && !dim) return;
  if (!record) {
    const maps=new Map();
    root.traverse(({material}) => {
      const original=material?.map;
      if (!original || maps.has(material)) return;
      const {width,height}=original.image;
      const canvas=document.createElement('canvas');
      canvas.width=width;
      canvas.height=height;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(original.image,0,0);
      const image=ctx.getImageData(0,0,width,height), pixels=image.data;
      for (let i=0;i<pixels.length;i+=4) {
        const r=pixels[i], g=pixels[i+1], b=pixels[i+2];
        if (g<=52 || g<=r+6 || b*1.1<=r+6) continue;
        const strength=Math.min(1,(Math.min(g,b*1.1)-r-6)/39)*Math.min(1,(g-52)/65);
        const dark=Math.min(74,.55*r+.12*g);
        for (let j=i;j<i+3;j++) pixels[j]+=(dark-pixels[j])*strength;
      }
      ctx.putImageData(image,0,0);
      const unlit=original.clone();
      unlit.source=new T.Source(canvas);
      unlit.needsUpdate=true;
      maps.set(material,{original,unlit});
    });
    record={maps,dim:false};
    lampMaps.set(root,record);
  }
  if (record.dim===dim && !release) return;
  for (const [mat,{original,unlit}] of record.maps) {
    mat.map=dim ? unlit : original;
    if (release) unlit.dispose();
  }
  record.dim=dim;
  if (release) lampMaps.delete(root);
}

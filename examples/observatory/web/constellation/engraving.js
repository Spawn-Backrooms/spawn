// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Each insert is a removable piece of geometry. The cap has holes, cut walls and a dark bed.
import * as T from '../vendor/three.module.js';

const V = (x,y,z) => new T.Vector3(x,y,z);
const v2 = ([x,y]) => new T.Vector2(x,y);
const up = V(0,1,0);

export function plaqueFrame(plate) {
  const {front,center,slope:[sx,sy]} = plate;
  const f=V(...front), r=up.clone().cross(f);
  const x=r.clone().addScaledVector(f,sx).normalize();
  const z=f.clone().addScaledVector(r,-sx).addScaledVector(up,-sy).normalize();
  const y=z.clone().cross(x);
  return new T.Matrix4().makeBasis(x,y,z).setPosition(
    r.multiplyScalar(center[0]).addScaledVector(up,center[1]).addScaledVector(f,center[2]));
}

// A single repeating tile of cast-stone aggregate. Deterministic for browser and GLB export.
export function stonePixels() {
  const n=512, data=new Uint8Array(n*n*4);
  let seed=78142;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  const samples=new Float32Array(n*n).map(()=>random()-.5);
  const at=(x,y)=>samples[(y&511)*n+(x&511)];
  function noise(x,y) {
    const a=Math.floor(x), b=Math.floor(y), u=x-a,v=y-b;
    return (at(a,b)*(1-u)+at(a+1,b)*u)*(1-v)+(at(a,b+1)*(1-u)+at(a+1,b+1)*u)*v;
  }
  const byte=v=>Math.max(0,Math.min(255,Math.round(v)));
  for (let y=0,i=0;y<n;y++) for (let x=0;x<n;x++,i+=4) {
    const grain=noise(x/2,y/2), pore=noise(x/4+43,y/4+91);
    const weather=noise(x/32,y/32)*21+noise(x/9,y/9)*16;
    const dust=12*noise(90+x/5,y/5);
    const l=182+weather+grain*38+at(x,y)*36+pore*20+
      (pore<-.391?-69:grain>.413?46:grain<-.422?-71:0);
    data[i]=byte(l+3+dust);data[i+1]=byte(l);data[i+2]=byte(l-5-dust*.65);data[i+3]=255;
  }
  return {data,width:n,height:n};
}

function inscription(font,id,width,height) {
  const glyphs=Array.from(id,c=>font.glyphs[c]);
  const tracking=font.cap*.045;
  const span=glyphs.reduce((w,g)=>w+g.advance+tracking,0)-tracking;
  const dx=Math.min(width*.871/span,height*.555/font.cap);
  const dy=Math.min(height*.565/font.cap,dx*1.57);
  let cursor=-span/2;
  const cuts=[];
  for (const glyph of glyphs) {
    for (const shape of glyph.shapes) cuts.push(shape.map(ring=>ring.map(([x,y])=>
      [(cursor+x)*dx,(y-font.cap*.5)*dy])));
    cursor+=glyph.advance+tracking;
  }
  return cuts;
}

function border(w,h,b) {
  return [[-w+b,-h],[w-b,-h],[w,-h+b],[w,h-b],[w-b,h],[-w+b,h],[-w,h-b],[-w,-h+b]];
}
function circle(x,y,r,count=16) {
  return Array.from({length:count},(_,i)=>[x+r*Math.cos(i*2*Math.PI/count),y+r*Math.sin(i*2*Math.PI/count)]);
}

// Offset toward the cut. Islands wind clockwise, so the same offset grows their bed.
// A local limit keeps the mitres inside short segments on small curved letters.
function chamfer(loop,width) {
  return loop.map(([x,y],i) => {
    const previous=loop[(i+loop.length-1)%loop.length], next=loop[(i+1)%loop.length];
    const a=new T.Vector2(x-previous[0],y-previous[1]);
    const b=new T.Vector2(next[0]-x,next[1]-y);
    const limit=.32*Math.min(a.length(),b.length());
    a.normalize();
    b.normalize();
    const factor=Math.min(width/Math.max(.6,1+a.dot(b)),limit);
    return [x-factor*(a.y+b.y), y+factor*(a.x+b.x)];
  });
}

export function engrave(data,id) {
  const plate=data.rooms[id], matrix=plaqueFrame(plate);
  const {width,height,thickness,cut}=plate;
  const w=width*.5, h=height*.5, lip=Math.min(cut*.84,h*.034);
  const positions=[],colors=[],uv=[],indices=[];
  const base=plate.seat==='lintel'?.405:.505;
  const scale=.85/width, phase=id.charCodeAt(0)*.131+id.length*.01;
  function vertex([x,y],z,tone) {
    const offset=positions.length/3;
    positions.push(x,y,z);
    colors.push(tone,tone,tone);
    uv.push(phase+x*scale,.5+y*scale);
    return offset;
  }
  function surface(boundary,holes,z,tone,reverse=false) {
    const outer=boundary.map(v2);
    const inner=holes.map(loop=>loop.map(v2));
    const tris=T.ShapeUtils.triangulateShape(outer,inner);
    const start=positions.length/3;
    for (const loop of [boundary,...holes]) for (const p of loop) vertex(p,z,tone);
    for (const [a,b,c] of tris) indices.push(start+a,start+(reverse?c:b),start+(reverse?b:c));
  }
  // All outlines are counterclockwise around solids. Reverse the strip for a cavity.
  function band(a,b,z0,z1,c0,c1,inward=false) {
    for (let j=0;j<a.length;j++) {
      const k=(j+1)%a.length;
      const l=vertex(a[j],z0,c0), r=vertex(a[k],z0,c0);
      const u=vertex(b[j],z1,c1), v=vertex(b[k],z1,c1);
      if (inward) indices.push(l,u,r,r,u,v);
      else indices.push(l,r,u,r,v,u);
    }
  }
  const side=border(w,h,lip*2.1), face=border(w-lip,h-lip,lip*1.45);
  const foot=border(w-lip,h-lip,lip*1.4);
  band(foot,side,-thickness,-thickness+lip,.093,.18);
  band(side,side,-thickness+lip,-lip,.21,base*.66);
  band(side,face,-lip,0,base*.65,base*1.19);
  surface(foot,[],-thickness,.14,true);

  const letters=inscription(data.font,id,width,height);
  const holes=letters.map(s=>s[0]);
  // Four countersunk graphite fasteners with a turned metal rim and hex socket.
  const bolt=Math.min(height*.043,width*.012);
  for (const x of [-1,1]) for (const y of [-1,1]) {
    const ring=(radius,n)=>circle(x*(w-2.85*bolt),y*(h-3*bolt),radius*bolt,n);
    const rim=ring(1.25), head=ring(.95), crown=ring(.76), key=ring(.38,6);
    holes.push(rim);
    band(head,rim,-cut*.45,0,.018,.17,true);
    band(head,crown,-cut*.45,-cut*.09,.14,.69);
    surface(crown,[key],-cut*.09,.32);
    band(key,key,-cut*.68,-cut*.09,.003,.052,true);
    surface(key,[],-cut*.68,.005);
  }
  surface(face,holes,0,base);
  for (const [outline,...islands] of letters) {
    const bevel=Math.min(cut*.72,width*.0028,height*.012);
    const [bed,...counters]=[outline,...islands].map(loop=>{
      const inside=chamfer(loop,bevel);
      band(inside,loop,-bevel,0,.11,base*1.24,true);
      band(inside,inside,-cut,-bevel,.008,.065,true);
      return inside;
    });
    surface(bed,counters,-cut,.006);
    for (const island of islands) surface(island,[],0,base);
  }

  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.applyMatrix4(matrix);
  geometry.name='Engraving | '+id;
  return geometry;
}

export function makeEngravings(data) {
  const plates=new Map();
  let material;
  return function update(site,visible) {
    const id=site.room.id;
    let plate=plates.get(id);
    if (visible && !plate) {
      if (!material) {
        const pixels=stonePixels();
        const map=new T.DataTexture(pixels.data,pixels.width,pixels.height);
        map.colorSpace=T.SRGBColorSpace;
        map.wrapS=map.wrapT=T.RepeatWrapping;
        map.magFilter=T.LinearFilter;
        map.minFilter=T.LinearMipmapLinearFilter;
        map.generateMipmaps=true;
        map.anisotropy=4;
        map.needsUpdate=true;
        material=new T.MeshStandardMaterial({map,metalness:.04,roughness:.85,vertexColors:true});
      }
      plate=new T.Mesh(engrave(data,id),material);
      plate.name=plate.geometry.name;
      plates.set(id,plate);
      site.root.add(plate);
    }
    if (plate) plate.visible=visible;
  };
}

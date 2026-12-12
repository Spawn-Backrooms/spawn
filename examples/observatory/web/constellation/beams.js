// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import * as T from '../vendor/three.module.js';
import { bloomMap, colors } from './optics.js';
import { signalState, tour } from './signal-state.js';

const V = (...xyz) => new T.Vector3(...xyz);
const up = V(0,1,0);
const at = point => V(...point);

// Preserve every bend from the validated centerline. Motion uses arc length in metres.
export function track(points) {
  const path = points.map(at);
  const distance = [0];
  for (let i=1;i<path.length;i++) distance.push(distance[i-1]+path[i-1].distanceTo(path[i]));
  const length = distance.at(-1);
  function sample(offset,target=V()) {
    const d = Math.max(0,Math.min(length,offset));
    let l=0, r=path.length-1;
    while (r-l>1) {
      const mid=(l+r)>>1;
      if (distance[mid]>d) r=mid; else l=mid;
    }
    return target.lerpVectors(path[l],path[r],(d-distance[l])/(distance[r]-distance[l] || 1));
  }
  return {length,path,sample};
}

function tube({path},radius,sides=8) {
  const positions=[], indices=[];
  let right=V(1,0,0);
  const bbox=new T.Box3();
  path.forEach((point,i) => {
    const tangent=path[Math.min(i+1,path.length-1)].clone().sub(path[Math.max(0,i-1)]).normalize();
    if (Math.abs(tangent.dot(right))>.992) right.copy(Math.abs(tangent.y)>.9 ? V(1,0,0) : up);
    const other=V().crossVectors(tangent,right).normalize();
    right.crossVectors(other,tangent).normalize();
    for (let j=0;j<sides;j++) {
      const theta=j*2*Math.PI/sides;
      const v=point.clone().addScaledVector(right,Math.cos(theta)*radius).addScaledVector(other,Math.sin(theta)*radius);
      positions.push(...v.toArray());
      bbox.expandByPoint(v);
      const a=i*sides+j,b=i*sides+(j+1)%sides;
      if (i) indices.push(a-sides,b-sides,a,b-sides,b,a);
    }
  });
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.boundingBox=bbox;
  return geometry;
}

// Housing, locking rings, glass status collar and cable strain relief share one roof contact.
function makeJack(socket,body,metal,signal) {
  const group=new T.Group();
  group.position.copy(at(socket.point));
  group.quaternion.setFromUnitVectors(up,at(socket.normal).normalize());
  for (const [base,top,y,h,mat,segments] of [
    [.14,.14,.013,.06,body,8],[.123,.123,.054,.023,metal,12],
    [.11,.098,.092,.064,body,16],[.101,.101,.14,.035,signal,20],
    [.108,.108,.172,.03,body,16],[.097,.082,.214,.057,metal,8],
    [.08,.066,.273,.065,body,16],[.07,.07,.314,.018,signal,16],
    [.066,.05,.339,.033,metal,12],
  ]) {
    const mesh=new T.Mesh(new T.CylinderGeometry(top,base,h,segments),mat);
    mesh.position.y=y;
    group.add(mesh);
  }
  return group;
}

const plain = color=>new T.MeshBasicMaterial({color});
const glow = (color,opacity) => new T.MeshBasicMaterial({
  color,opacity,transparent:true,blending:T.AdditiveBlending,depthWrite:false,
});

export function makeBeams(scene, routes, sockets, paths) {
  const root=new T.Group(), bloom=bloomMap();
  scene.add(root);
  const body=new T.MeshStandardMaterial({color:0x253135,roughness:.48,metalness:.4});
  const metal=new T.MeshStandardMaterial({color:0xba8153,roughness:.48,metalness:.38});
  const ink={active:plain(0x37c591),inactive:plain(0x63767b),error:plain(0xb0553b)};
  const haze={active:glow(colors.active,.135),error:glow(colors.error,.10)};
  const collars=Object.fromEntries(Object.entries(colors).map(([state,color]) => [state,plain(color)]));
  const wires=new Map(), jacks=new Map(), runs=[];
  const spriteMat = Object.fromEntries(Object.entries(colors).map(([name,color]) => [name,
    new T.SpriteMaterial({map:bloom,color,depthWrite:false,blending:T.AdditiveBlending,transparent:true})]));
  function makeSprite(state) {
    const sprite=new T.Sprite(spriteMat[state]);
    sprite.renderOrder=7;
    root.add(sprite);
    return sprite;
  }
  for (const route of routes) {
    const key=[route.from,route.to].sort().join('/');
    if (!wires.has(key)) {
      const line=track(route.points);
      const cable=new T.Mesh(tube(line,.055),ink.inactive);
      const aura=new T.Mesh(tube(line,.125,6),haze.active);
      root.add(cable,aura);
      wires.set(key,{line,cable,aura,edges:[]});
    }
    const wire=wires.get(key);
    wire.edges.push(route);
    runs.push({edge:route,wire,line:track(route.points),index:runs.length});
  }
  const backbone=paths.paths.filter(p=>p.layer!=='economy').map((p,index)=>({line:track(p.points),layer:p.layer,index}));
  const moving=[], points=[];
  const cut=new T.CylinderGeometry(1,1,1,7);
  const headMat=new T.MeshBasicMaterial({color:0xffffff});
  const glowMat=glow(0xffffff,.36);
  const slots=(runs.length+backbone.length)*12;
  const core=new T.InstancedMesh(cut,headMat,slots), spill=new T.InstancedMesh(cut,glowMat,slots);
  for (const obj of [core,spill]) {
    obj.frustumCulled=false;
    obj.instanceMatrix.setUsage(T.DynamicDrawUsage);
    root.add(obj);
  }
  const shaft=new T.Object3D(), v=V(), w=V(), delta=V(), tint=new T.Color();
  const hot=new T.Color(0xe4fff5), cool=new T.Color(0x25d791);
  let mode, options, last=0, time=1.4;
  function jack(id) {
    if (!jacks.has(id)) {
      const mount=makeJack(sockets.rooms[id],body,metal,collars.active);
      root.add(mount);
      const sprite=makeSprite('active');
      sprite.position.copy(mount.position).addScaledVector(at(sockets.rooms[id].normal),.18);
      jacks.set(id,{id,mount,sprite});
    }
    return jacks.get(id);
  }

  function update(preview,visible,view,pair,layers) {
    mode=view;
    options=preview;
    last=0;
    const ids=new Set(visible.map(s=>s.room.id));
    moving.length=0;
    root.visible=preview.enabled && preview.cables;
    for (const item of jacks.values()) item.sprite.visible=item.mount.visible=false;
    for (const point of points) point.visible=false;
    if (!root.visible) return;
    const energized=new Set();
    for (const wire of wires.values()) {
      const edge=wire.edges[0];
      const show=ids.has(edge.from) && ids.has(edge.to) &&
        (pair ? wire.edges.some(e=>e.id===pair.id) : mode!=='world' || preview.full || wire.edges.some(e=>tour.has(e.from)));
      wire.cable.visible=show;
      wire.aura.visible=false;
      if (!show) continue;
      energized.add(edge.from);
      energized.add(edge.to);
      wire.state=signalState(preview,edge);
      wire.cable.material=ink[wire.state];
      if (wire.state!=='inactive' && preview.beams) {
        wire.aura.material=haze[wire.state];
        wire.aura.visible=true;
      }
    }
    if (mode!=='world') for (const id of ids) energized.add(id);
    for (const id of energized) {
      const {mount,sprite}=jack(id);
      const state=preview.state(id);
      // Hide loose roof jacks in the distant view, leaving a small signal at the same position.
      mount.visible=mode!=='world';
      for (const index of [3,7]) mount.children[index].material=collars[state];
      sprite.visible=state!=='inactive' && preview.lamps;
      sprite.material=spriteMat[state];
      sprite.scale.setScalar(mode==='world'?3.8:mode==='campus'?1.5:.78);
    }
    if (preview.beams) {
      for (const run of runs) {
        if (run.wire.cable.visible && run.wire.state==='active' && (!pair || pair.id===run.edge.id)) moving.push(run);
      }
      if (mode==='world' && preview.backbone && [...ids].some(id=>preview.state(id)==='active')) {
        for (const run of backbone) if (run.layer==='work'?layers.flows:layers.ties) moving.push(run);
      }
    }
    while (points.length<moving.length) points.push(makeSprite('active'));
    core.visible=spill.visible=moving.length>0;
  }

  function tick(now) {
    if (!root.visible || !moving.length) return false;
    if (!options.paused && last) time+=Math.min(.1,(now-last)*.001)*options.speed;
    last=now;
    let count=0;
    moving.forEach(({line,index},i) => {
      const coarse=mode==='world';
      const speed=coarse ? Math.max(6,line.length/5.5) : Math.max(2,line.length/4.6);
      const fraction=(time*speed/line.length+index*.618033989)%1;
      const distance=fraction*line.length;
      const step=Math.min(line.length*.155,coarse?11:mode==='pair'?Math.max(3,line.length*.08):2)/12;
      const radius=coarse?.275:mode==='campus'?.137:Math.min(.24,.095+line.length*.0017);
      const point=points[i];
      point.visible=true;
      point.scale.setScalar(coarse ? 7.8 : mode==='campus'?2.7:radius*20);
      line.sample(distance,point.position);
      w.copy(point.position);
      for (let j=0;j<12 && distance>step*j;j++) {
        line.sample(distance-step*(j+1),v);
        const width=radius*(1-j/16);
        delta.subVectors(w,v);
        shaft.position.addVectors(w,v).multiplyScalar(.5);
        shaft.scale.set(width,delta.length()+width*.4,width);
        shaft.quaternion.setFromUnitVectors(up,delta.normalize());
        shaft.updateMatrix();
        core.setMatrixAt(count,shaft.matrix);
        tint.copy(cool).lerp(hot,Math.pow(1-j/12,3));
        core.setColorAt(count,tint);
        shaft.scale.x=shaft.scale.z=width*2.3;
        shaft.updateMatrix();
        spill.setMatrixAt(count,shaft.matrix);
        spill.setColorAt(count,cool);
        w.copy(v);
        count++;
      }
    });
    for (const obj of [core,spill]) {
      obj.count=count;
      obj.instanceMatrix.needsUpdate=true;
      if (obj.instanceColor) obj.instanceColor.needsUpdate=true;
    }
    return !options.paused;
  }
  return {update,tick};
}

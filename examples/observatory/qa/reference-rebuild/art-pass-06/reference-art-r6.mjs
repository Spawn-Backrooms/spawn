// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Isolated candidate art layer: no model bytes, transforms or sockets rewritten.
const MINT = '#4CFFA9';
const CAPS = Object.freeze({
  'upper-left-utility-13': 'risers',
  'upper-left-spine-14': 'risers',
  'upper-right-hall-11': 'canopy',
  'upper-right-hall-15': 'canopy',
});
const finite3 = point => Array.isArray(point) && point.length === 3 && point.every(Number.isFinite);
export function endpointPlan(route) {
  if (route?.kind !== 'work' || route.attachments?.length !== 2 || route.points?.length < 2) return [];
  return [0, 1].flatMap(i => {
    const a = route.points.at(i ? -1 : 0), b = route.points.at(i ? -2 : 1);
    const socket = route.attachments[i];
    if (!finite3(a) || !finite3(b) || !socket?.instanceId || !socket?.socket) return [];
    const delta = b.map((v,j) => v-a[j]), span = Math.hypot(...delta);
    if (span < 1.2) return [];
    const radius = Math.max(.12, Math.min(.21, (route.radius ?? .05) * 2.4));
    return [{ point: [...a], outward: delta.map(v=>v/span), socket: {...socket}, radius }];
  });
}
export function isPracticalDiffuser(assetId, materialName) {
  return (assetId === 'kit' || assetId === 'grain')
    && ['Practical_warm_amber', 'SPAWN_green_4CFFA9_practical'].includes(materialName);
}
export function makeReferenceArt(THREE) {
  const graphite = new THREE.MeshStandardMaterial({color:'#262d30',metalness:.46,roughness:.54});
  const canopy = new THREE.MeshStandardMaterial({color:'#3a4040',metalness:.19,roughness:.78});
  const terminal = new THREE.MeshBasicMaterial({color:MINT,toneMapped:false});
  const diffuser = new THREE.MeshBasicMaterial({color:MINT,toneMapped:false});
  const sockets = new Set();
  let caps = 0, fittings = 0, diffusers = 0;
  function box(group, material, name, x, y, z, w, h, depth) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,depth),material);
    mesh.name=name; mesh.position.set(x,y,z); mesh.castShadow=true; mesh.receiveShadow=true;
    group.add(mesh);
  }
  return {
    material(assetId, objectName, original) {
      if (!isPracticalDiffuser(assetId, original?.name)) return original;
      diffusers++; return diffuser;
    },
    silhouette(instance, placed, copy) {
      const treatment = CAPS[instance.id]; if (!treatment || instance.assetId !== 'kit') return;
      // Measure in asset coordinates before the new group enters the scene.
      // Only named authored roof forms are selected; existing room geometry is untouched.
      const local = new THREE.Box3().setFromObject(copy), s = local.getSize(new THREE.Vector3());
      if (!Number.isFinite(s.y) || s.y <= 0) return;
      const c = local.getCenter(new THREE.Vector3()), y = local.max.y;
      const g=new THREE.Group(); g.name=`review-art-roof:${instance.id}`;
      box(g,graphite,'supported-roof-plate',c.x,y+.09,c.z,s.x*.58,.18,s.z*.58);
      if (treatment === 'risers') {
        for (let i=0;i<3;i++) {
          const h=[1.55,2.9,2.08][i],x=c.x+(i-1)*s.x*.16;
          box(g,graphite,'vent-riser',x,y+h/2+.18,c.z,s.x*.115,h,s.z*.19);
          box(g,canopy,'rain-cap',x,y+h+.23,c.z,s.x*.145,.12,s.z*.24);
        }
      } else {
        const width=s.x*.94, depth=s.z*.70;
        for (const sign of [-1,1]) box(g,graphite,'canopy-stanchion',c.x+sign*s.x*.30,y+.62,c.z,.18,.90,.20);
        box(g,canopy,'long-slung-canopy',c.x,y+1.10,c.z,width,.19,depth);
        for (let i=-2;i<=2;i++) box(g,graphite,'canopy-under-rib',c.x+i*width*.17,y+.97,c.z,.13,.15,depth*.9);
      }
      placed.add(g); caps++;
    },
    endpoints(route, workGroup, attachments) {
      for (const p of endpointPlan(route)) {
        if (!attachments.has(p.socket.instanceId)) continue;
        const key=`${p.socket.instanceId}/${p.socket.socket}`;
        if (sockets.has(key)) continue;
        sockets.add(key);
        const wrapper=new THREE.Group(); wrapper.name=`review-art-terminal:${key}`;
        wrapper.position.fromArray(p.point);
        wrapper.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(...p.outward));
        const len = Math.max(.65,p.radius*4);
        function segment(radiusA,radiusB,height,y,material,name) {
          const mesh=new THREE.Mesh(new THREE.CylinderGeometry(radiusA,radiusB,height,8),material);
          mesh.name=name; mesh.position.y=y; wrapper.add(mesh);
        }
        segment(p.radius*.78,p.radius,len,len*.35,graphite,'recessed-connector');
        segment(p.radius*.84,p.radius*.86,.085,len*.79,terminal,'mint-status-band');
        workGroup.add(wrapper); fittings++;
      }
    },
    evidence() { return { caps, fittings, diffusers }; },
  };
}

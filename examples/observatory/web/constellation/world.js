// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import * as T from '../vendor/three.module.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/meshopt_decoder.module.js';
import { nativeVisibility } from './visibility.js';
import { makeOptics, shadeLamps } from './optics.js';
import { makeEngravings, plaqueFrame } from './engraving.js';
import { makeBeams } from './beams.js';
import { planConduits } from './routing.js';
import { checkPropBytes, makePropLayer, readPropManifest } from './props.js';
import { makeStudyLayer, readStudyManifest } from './studies.js';
import { Labels } from './labels.js';

const $ = id => document.getElementById(id);
const vector = (values = []) => new T.Vector3(...values);
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const assets = new URL('../assets/', import.meta.url);
const portraits = new Map([
  ['NIGHTJAR-48', [-24, 1]], ['CATGPT-00', [132, 3]],
  ['TIEBREAK-97', [-18, 4]], ['ODDLIGHT-99', [23, 5]],
]);
const studio = document.documentElement.dataset.edition === 'studio';

export async function readJSON(url) {
  const response = await fetch(new URL(url, import.meta.url), { credentials: 'omit', redirect: 'error' });
  if (!response.ok) throw Error('Missing constellation data');
  return response.json();
}

async function model(path, record, {signal, checkBytes} = {}) {
  const url = new URL(path, import.meta.url);
  if (url.origin !== location.origin) throw Error('Local assets required');
  const response = await fetch(url, { credentials:'omit', redirect:'error', signal });
  if (!response.ok) throw Error('Missing model');
  const bytes = await response.arrayBuffer();
  if (record) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (bytes.byteLength !== record.bytes ||
      Array.from(hash, b => b.toString(16).padStart(2,'0')).join('') !== record.sha256) {
      throw Error('Asset integrity mismatch');
    }
  }
  checkBytes?.(bytes);
  return (await loader.parseAsync(bytes, '')).scene;
}

async function createRenderer() {
  const options = { alpha:true, antialias:true };
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    // Chromium software adapters can expose a working GPU device without a composited swap chain.
    if (adapter && !adapter.info?.isFallbackAdapter && !adapter.isFallbackAdapter) {
      const { WebGPURenderer } = await import('../vendor/three.webgpu.min.js');
      const renderer = new WebGPURenderer(options);
      await renderer.init();
      return renderer;
    }
  } catch { /* A device may be advertised but unavailable. */ }
  try { return new T.WebGLRenderer(options); }
  catch { return null; }
}

function corners({min, max}) {
  return Array.from({length:8}, (_, i) => vector([
    i & 1 ? min.x : max.x, i & 2 ? min.y : max.y, i & 4 ? min.z : max.z,
  ]));
}

// Fit all eight corners of each shell, including detached rooms. No mesh edits.
function frame(subjects, direction, camera, controls, margin) {
  const points = subjects.flatMap(subject => corners(subject.box));
  const right = vector().crossVectors(camera.up, direction).normalize();
  const up = vector().crossVectors(direction, right).normalize();
  const bounds = new T.Box3().setFromPoints(points.map(p =>
    vector([p.dot(right), p.dot(up), p.dot(direction)])));
  const middle = bounds.getCenter(vector());
  const center = right.clone().multiplyScalar(middle.x)
    .addScaledVector(up, middle.y).addScaledVector(direction, middle.z);
  const tangent = Math.tan(T.MathUtils.degToRad(camera.fov / 2));
  let distance = 0;
  for (const point of points) {
    point.sub(center);
    distance = Math.max(distance, point.dot(direction) + margin / tangent *
      Math.max(Math.abs(point.dot(up)), Math.abs(point.dot(right)) / camera.aspect));
  }
  camera.position.copy(center).addScaledVector(direction, distance);
  camera.near = Math.max(.008, distance / 8000);
  camera.far = Math.max(1000, distance * 10);
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.minDistance = distance * .075;
  controls.maxDistance = distance * 4;
  controls.update();
}

function dispose(root) {
  shadeLamps(root,false,true);
  root.removeFromParent();
  const freed = new Set();
  root.traverse(node => {
    if (!node.isMesh) return;
    node.geometry.dispose();
    for (const map of Object.values(node.material)) {
      if (map?.isTexture && !freed.has(map)) {
        freed.add(map);
        map.dispose();
        map.image?.close?.();
      }
    }
    node.material.dispose();
  });
}

function declaredRequests(edges, sites) {
  const group = new T.Group();
  const dash = new T.LineDashedMaterial({ color:0xffcf80, dashSize:1.1, gapSize:.85, transparent:true, opacity:.74 });
  const cone = new T.ConeGeometry(.43, 1.5, 6);
  const amber = new T.MeshBasicMaterial({ color:0xffcf80 });
  for (const edge of edges) {
    const start = sites.get(edge.from).center, end = sites.get(edge.to).center;
    const middle = start.clone().lerp(end,.5);
    middle.y += 4 + start.distanceTo(end) * .22;
    const curve = new T.QuadraticBezierCurve3(start, middle, end);
    const line = new T.Line(new T.BufferGeometry().setFromPoints(curve.getPoints(40)), dash);
    line.computeLineDistances();
    const arrow = new T.Mesh(cone,amber);
    arrow.position.copy(curve.getPoint(.64));
    arrow.quaternion.setFromUnitVectors(vector([0,1,0]), curve.getTangent(.64));
    line.add(arrow);
    group.add(line);
  }
  return group;
}

export async function createWorld(data, placements, navigate, notify, preview) {
  const viewport = $('viewport'), labels = new Labels($('labels'));
  let [renderer, kernel] = await Promise.all([createRenderer(), nativeVisibility()]);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(32,1,.01,3000);
  const controls = new OrbitControls(camera,viewport);
  controls.enableDamping = false;
  controls.zoomSpeed = 1.1;
  const status = {
    engine: kernel.engine === 'wasm' ? 'Rust / WASM' : 'JavaScript',
    gpu: renderer?.backend?.isWebGPUBackend ? 'WebGPU' : renderer ? 'WebGL 2' : 'Labels only',
    edition: studio ? 'Textured study' : 'Geometry study',
  };
  if (renderer) {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    viewport.append(renderer.domElement);
  }
  const hemi = new T.HemisphereLight(0xf6fcff, 0xb6bdbf, 1.85);
  const key = new T.DirectionalLight(0xfff3e0, 2.55);
  const rim = new T.DirectionalLight(0xc9f2ff, 1.65);
  rim.position.set(3,5,-5);
  scene.add(hemi,key,rim);
  const table = new Map(placements.rooms.map(p => [p.id,p]));
  const sites = new Map(data.rooms.map((room, index) => {
    const p = table.get(room.id);
    if (p.site !== room.site || p.sourceSha256 !== room.tripo.sha256) throw Error('Placement mismatch');
    const box = new T.Box3(vector(p.worldBounds.min), vector(p.worldBounds.max));
    const root = new T.Group();
    root.matrix.fromArray(p.matrix);
    root.matrixAutoUpdate = false;
    root.name = room.id;
    root.userData.siteId = room.id;
    scene.add(root);
    return [room.id, { room, index, p, root, box, center:box.getCenter(vector()), sphere:box.getBoundingSphere(new T.Sphere()) }];
  }));
  const all = [...sites.values()];
  const clusters = data.campuses.map(campus => {
    const members = all.filter(s => s.room.campusId === campus.id);
    const box = new T.Box3().setFromPoints(members.flatMap(s => corners(s.box)));
    const center = members.reduce((v,s) => v.add(s.center), vector()).divideScalar(members.length);
    return { campus, members, box, center, sphere:box.getBoundingSphere(new T.Sphere()) };
  });
  const [glass, lamps, sockets, paths, lettering] = await Promise.all(
    ['./glass.json','./lights.json','./sockets.json','./paths.json','./engravings.json'].map(readJSON));
  const routes = planConduits(data,placements,sockets);
  const engraving = makeEngravings(lettering);
  const optics = makeOptics(glass,lamps,lettering);
  const beams = makeBeams(scene,routes,sockets,paths);
  let width, height, campus, focus, pair, mode, visible = all, reported = new Set();
  let structure, requests, scheduled = false, built = false, detailIndex, props;
  let studies, studySite, studyRequested = false;
  const studyRooms = new Set();
  if (renderer && studio && document.documentElement.dataset.studies === 'installed') {
    try {
      const expected = new Map(placements.rooms.map(p => [p.id, p.sourceSha256]));
      const index = readStudyManifest(await readJSON(new URL('studies/placements.json',assets)), expected);
      studies = makeStudyLayer(index,
        (record, signal) => model(new URL('studies/' + record.file,assets),record,{signal,checkBytes:checkPropBytes}),
        (site, count) => {
          studySite = site;
          viewport.dataset.studyInstances = String(count);
          schedule();
        },
        error => {
          console.warn('Could not load interior study', error);
          notify('Interior unavailable. Returning to the original room.');
          navigate('room',focus.room.id);
        });
      for (const id of index.rooms.keys()) studyRooms.add(id);
    } catch (error) {
      console.warn('Interior studies unavailable', error);
      notify('Interior studies unavailable.');
    }
  }
  function showProps() {
    const selected = renderer && mode === 'room' && !inspectPlate ? focus : null;
    props?.show(studyRequested ? null : selected);
    studies?.show(studyRequested ? selected : null);
  }
  const layerNames = ['structure','ties','flows','links'];
  function refresh() {
    if (!mode) return;
    if (renderer) optics(visible,preview,mode,scene);
    beams.update(preview,visible,mode,pair,{flows:$('flows').checked,ties:$('ties').checked});
    schedule();
  }
  function layers() {
    if (structure) for (const child of structure.children) {
      const layer = child.userData.layer;
      child.visible = !focus && (campus
        ? $('structure').checked && layer === 'F01.' + String(campus.number).padStart(2,'0')
        : layer === 'service' ? $('ties').checked
        : ['work','economy'].includes(layer) ? $('flows').checked : $('structure').checked);
    }
    if ($('links').checked && !requests && renderer) {
      requests = declaredRequests(data.edges, sites);
      scene.add(requests);
    }
    if (requests) requests.visible = !campus && $('links').checked;
    for (const name of layerNames) $(name).disabled = !!focus || (!!campus && name !== 'structure');
    refresh();
  }
  for (const name of layerNames) $(name).onchange = layers;

  function resize(force = false) {
    const w = Math.max(1,viewport.clientWidth), h = Math.max(1,viewport.clientHeight);
    if (!force && width === w && height === h) return;
    width = w;
    height = h;
    camera.aspect = width / height;
    renderer?.setSize(width,height,false);
    fit();
  }

  let initialView = true, inspectPlate = false;
  function fit() {
    if (inspectPlate && focus && !pair) {
      const plate=lettering.rooms[focus.room.id];
      const local=plaqueFrame(plate);
      const world=focus.root.matrix.clone().multiply(local);
      const center=vector().setFromMatrixPosition(world);
      const direction=vector([.135,.055,1]).transformDirection(world);
      // Aim at the fitted face, even when the original plaque wraps round a corner.
      const extent=Math.max(plate.width/camera.aspect,plate.height*1.35);
      const distance=focus.p.scale*extent*.79/Math.tan(T.MathUtils.degToRad(camera.fov/2));
      camera.position.copy(center).addScaledVector(direction,distance);
      camera.near=Math.max(.002,distance/4000);
      camera.far=1000;
      camera.updateProjectionMatrix();
      controls.target.copy(center);
      controls.minDistance=distance*.08;
      controls.maxDistance=Math.max(distance*5,focus.p.scale*5);
      controls.update();
      schedule();
      return;
    }
    let dir = vector([.397848,.207911,.893582]);
    if (campus) dir = vector([.38,.31,.92]).normalize();
    if (focus) {
      dir = vector(focus.p.cameraDirection).normalize();
      const pair = portraits.get(focus.room.id);
      if (pair) {
        const [az,el] = pair.map(T.MathUtils.degToRad);
        dir.set(Math.cos(az)*Math.cos(el), Math.sin(el), -Math.sin(az)*Math.cos(el))
          .transformDirection(focus.root.matrix);
      }
    }
    // A shallow inspection angle clears EARWORM's deep left door return.
    // Returning to the original always restores the registered portrait.
    if (studyRequested && focus?.room.id === 'EARWORM-20') {
      dir.set(1,.065,-.085).transformDirection(focus.root.matrix);
    }
    let subjects=visible;
    if (pair) {
      const span=visible[1].center.clone().sub(visible[0].center);
      const lateral=vector([span.z,0,-span.x]).normalize();
      const forward=vector(visible[0].p.frontDirection).add(vector(visible[1].p.frontDirection));
      if (lateral.dot(forward)<0) lateral.negate();
      if (!lateral.lengthSq()) lateral.set(0,0,1);
      dir=lateral.addScaledVector(forward,.22).add(vector([0,.39,0])).normalize();
      const path=routes.find(r=>r.id===pair.id);
      if (path) subjects=visible.concat([{box:new T.Box3().setFromPoints(path.points.map(vector))}]);
    }
    frame(subjects, dir, camera, controls, pair ? 1.16 : focus ? 1.12 : campus ? 1.22 : 1.18);
    initialView = true;
    schedule();
  }

  function show(selectedCampus, selectedRoom, edge=null, engravingView=false, study=false) {
    studyRequested = study && studyRooms.has(selectedRoom?.id) && !edge && !engravingView;
    inspectPlate=engravingView;
    pair = edge;
    mode = edge?'pair':selectedRoom?'room':selectedCampus?'campus':'world';
    campus = selectedCampus;
    focus = selectedRoom ? sites.get(selectedRoom.id) : null;
    visible = pair ? [sites.get(pair.from),sites.get(pair.to)] : focus ? [focus] : campus ? all.filter(s => s.room.campusId === campus.id) : all;
    for (const site of all) site.active = visible.includes(site);
    $('names').disabled = !!focus && !pair;
    $('layers').disabled = !!focus;
    viewport.style.cursor = '';
    viewport.dataset.quality = 'changing';
    labels.highlight(null);
    showProps();
    layers();
    resize(true);
  }

  function zoom(by) {
    const delta = camera.position.clone().sub(controls.target).multiplyScalar(by);
    camera.position.copy(controls.target).add(delta);
    controls.update();
  }

  function recover() {
    if (!renderer?.isWebGPURenderer) return;
    const previous = renderer;
    renderer = null;
    try {
      renderer = new T.WebGLRenderer({alpha:true,antialias:true});
      renderer.setPixelRatio(previous.getPixelRatio());
      renderer.setSize(width,height,false);
      renderer.setClearColor(0,0);
      viewport.replaceChildren(renderer.domElement);
      status.gpu = 'WebGL 2';
      notify('WebGPU unavailable. Switched to WebGL 2.');
    } catch {
      viewport.replaceChildren();
      renderer = null;
      status.gpu = 'Labels only';
    }
    camera.coordinateSystem = T.WebGLCoordinateSystem;
    camera.updateProjectionMatrix();
    schedule();
    previous.dispose();
  }
  if (renderer?.isWebGPURenderer) renderer.onDeviceLost = recover;

  let redrawLabels=true;
  function schedule(dynamic=false) {
    if (dynamic !== true) redrawLabels=true;
    if (!scheduled) requestAnimationFrame(draw);
    scheduled = true;
  }
  controls.addEventListener('change', () => { initialView = false; schedule(); });
  new ResizeObserver(() => resize()).observe(viewport);
  document.fonts.ready.then(schedule);
  const rows = new Float32Array(all.length * 3);
  const frustum = new T.Frustum(), projection = new T.Matrix4();

  // Bound concurrent transfers and keep at most eight close models resident.
  const cache = new Set(), loading = new Set(), failed = new Set();
  let wanted = [];
  function pump() {
    for (const site of wanted) {
      if (loading.size >= 2) return;
      if (loading.has(site) || site.detail || failed.has(site)) continue;
      loading.add(site);
      const meta = detailIndex[site.room.id];
      model(new URL(meta.file, assets), meta).then(root => {
        // Keep each independently evictable PBR texture set in its own WebGPU binding scope.
        root.traverse(node => {
          if (node.isMesh) node.material.customProgramCacheKey = () => 'focus-' + site.room.id;
        });
        site.detail = root;
        site.root.add(root);
        cache.add(site);
        if (cache.size > 8) {
          const stale = [...cache].find(s => !wanted.includes(s));
          if (stale) {
            cache.delete(stale);
            dispose(stale.detail);
            stale.detail = null;
          }
        }
      }).catch(() => {
        failed.add(site);
        if (site === focus) notify('Could not load the close model. Showing the overview mesh.');
      }).finally(() => {
        loading.delete(site);
        schedule();
      });
    }
  }

  function draw(now) {
    scheduled = false;
    if (!width) return;
    camera.updateMatrixWorld();
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection, camera.coordinateSystem);
    const pixels = height / (2 * Math.tan(T.MathUtils.degToRad(camera.fov/2)));
    const project = subject => {
      const v = subject.center.clone().project(camera);
      const distance = subject.center.distanceTo(camera.position);
      return { x:(v.x+1)*width/2, y:(1-v.y)*height/2,
        radius:pixels * subject.sphere.radius / Math.max(.001,distance), distance, z:v.z };
    };
    for (const site of all) {
      const { radius, distance } = project(site);
      rows.set([radius, +(site.active && frustum.intersectsSphere(site.sphere)), distance],site.index*3);
    }
    const tiers = kernel.evaluate(rows, focus?.index);
    if (pair) for (const site of visible) if (tiers[site.index]) tiers[site.index]=3;
    wanted = built && detailIndex && campus ? visible.filter(site => tiers[site.index] >= 2) : [];
    for (const site of all) {
      site.root.visible = tiers[site.index] > 0;
      if (renderer && site.root.visible) {
        const readName = mode !== 'world' || rows[site.index*3] > 110;
        engraving(site,preview.enabled && preview.engraving && readName);
      }
      const detail = !!site.detail && wanted.includes(site);
      if (site.low) site.low.visible = !detail && site !== studySite;
      if (site.detail) site.detail.visible = detail && site !== studySite;
      const model = detail ? site.detail : site.low;
      if (studio && model && site.root.visible) {
        shadeLamps(model,preview.enabled && (!preview.lamps || preview.state(site.room.id)!=='active'));
      }
    }
    pump();
    if (built) {
      const pending = studyRequested ? !studySite : focus && wanted.some(s=>!s.detail && !failed.has(s));
      $('progress').hidden = !!renderer && !pending;
      $('progress').textContent = !renderer ? '3D unavailable · Directory mode' : pending ? 'Loading close view…' : '';
      viewport.dataset.quality = !renderer ? 'labels' : studySite ? 'study' : focus?.detail?.visible ? 'detail' : 'overview';
      viewport.dataset.backend = status.gpu;
    }
    key.position.copy(vector([-.55,.9,.65]).applyQuaternion(camera.quaternion));
    const playing = built && renderer && !document.hidden && beams.tick(now);
    if (renderer) {
      try { renderer.render(scene,camera); }
      catch (error) {
        if (!renderer.isWebGPURenderer) throw error;
        recover();
      }
    }
    if (playing) schedule(true);
    if (!redrawLabels) return;
    redrawLabels=false;
    const items = focus && !pair ? [] : campus ? visible.map((s,i) => ({
      ...project(s), id:s.room.id, number:i+1, name:s.room.id, kind:'room', reported:reported.has(s.room.id),
    })) : clusters.map(s => ({
      ...project(s), id:s.campus.id, number:s.campus.number, name:s.campus.name, count:s.members.length,
      kind:'campus', initialView, reported:s.members.some(m => reported.has(m.room.id)),
    }));
    if (!$('labels').hidden) labels.draw(items.filter(a => a.z >= -1 && a.z <= 1 && a.x >= 0 && a.y >= 0 && a.x < width && a.y < height),width,height);
    const length = controls.getDistance() * 70 / pixels;
    const metres = 10 ** Math.floor(Math.log10(length));
    const scale = (length/metres >= 5 ? 5 : length/metres >= 2 ? 2 : 1) * metres;
    $('scale').textContent = Number(scale.toPrecision(3)) + ' m';
    $('scale').style.width = Math.max(38,scale*70/length) + 'px';
    $('needle').setAttribute('transform','rotate(' + (-T.MathUtils.radToDeg(controls.getAzimuthalAngle())) + ' 27 27)');
  }

  const ray = new T.Raycaster();
  let down, hoverFrame;
  function pick(event) {
    if ((focus && !pair) || !built) return;
    const rect = viewport.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2((event.clientX-rect.left)*2/width-1, 1-(event.clientY-rect.top)*2/height),camera);
    const objects = [];
    for (const s of visible) if (s.root.visible && ray.ray.intersectsSphere(s.sphere)) {
      objects.push(s.detail?.visible ? s.detail : s.low);
    }
    if (!campus && structure) for (const node of structure.children) {
      if (node.visible && node.userData.layer?.startsWith('F01.')) objects.push(node);
    }
    let hit = ray.intersectObjects(objects.filter(Boolean),true)[0]?.object;
    while (hit && hit !== scene) {
      const site = sites.get(hit.userData.siteId);
      if (site) return campus ? site.room.id : site.room.campusId;
      const layer = hit.userData.layer;
      if (layer) return data.campuses[Number(layer.slice(-2))-1]?.id;
      hit = hit.parent;
    }
  }
  viewport.addEventListener('pointerdown', e => {
    down = down || e.button !== 0 ? null : {x:e.clientX,y:e.clientY,id:e.pointerId};
  });
  viewport.addEventListener('pointerup', e => {
    if (down?.id === e.pointerId && Math.hypot(e.clientX-down.x,e.clientY-down.y) < 5) {
      const id = pick(e);
      if (id) navigate(campus ? 'room' : 'campus',id);
    }
    down = null;
  });
  viewport.addEventListener('pointercancel', () => { down = null; });
  viewport.addEventListener('pointermove', e => {
    if (hoverFrame || e.buttons || e.pointerType !== 'mouse') return;
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = null;
      const id = pick(e);
      labels.highlight(id);
      viewport.style.cursor = id ? 'pointer' : '';
    });
  });
  viewport.addEventListener('pointerleave', () => labels.highlight(null));

  async function assemble() {
    if (!renderer) { built = true; schedule(); return; }
    structure = await model('./structure.glb');
    const flat = new T.MeshStandardMaterial({color:0xcbced0,vertexColors:true,flatShading:true,roughness:.85,side:T.DoubleSide});
    const colors = {work:0x4cffa9,economy:0xe59059,service:0xab7752};
    structure.traverse(node => {
      if (!node.isMesh) return;
      if (!node.geometry.attributes.normal) node.geometry.computeVertexNormals();
      const color = colors[node.userData.layer];
      node.material = color ? new T.MeshBasicMaterial({color,side:T.DoubleSide}) : flat;
    });
    scene.add(structure);
    layers();
    const clay = new T.MeshStandardMaterial({color:0xdad7cc, roughness:.91, side:T.DoubleSide});
    function install(group) {
      for (const node of [...group.children]) {
        const s = sites.get(node.userData.roomId);
        if (!s || s.low) throw Error('Invalid overview identity');
        if (!studio) node.material = clay;
        s.low = node;
        s.root.add(node);
      }
      schedule();
    }
    if (studio) {
      const [index, rooms] = await Promise.all(['overview-index.json','rooms.json'].map(name => readJSON(new URL(name, assets))));
      for (const site of all) {
        if (rooms[site.room.id]?.original_sha256 !== site.p.sourceSha256) throw Error('Source asset mismatch');
      }
      detailIndex = rooms;
      await Promise.all(Object.values(index.campuses).map(async entry =>
        install(await model(new URL(entry.file,assets),entry))));
    } else install(await model('./overview-geometry.glb'));
    if (all.some(site => !site.low)) throw Error('Incomplete overview');
    built = true;
    schedule();
  }

  // The release enables this only when a verified private prop bundle is present.
  if (renderer && studio && document.documentElement.dataset.props === 'installed') {
    readJSON(new URL('props/placements.json',assets)).then(manifest => {
      const index = readPropManifest(manifest,sites);
      props = makePropLayer(index,
        (record,signal) => model(new URL('props/' + record.file,assets),record,{signal,checkBytes:checkPropBytes}),
        count => { viewport.dataset.propInstances = String(count); schedule(); },
        (assetId,error) => {
          console.warn('Could not load prop',assetId,error);
          notify('Some props could not be loaded.');
        });
      showProps();
    }).catch(error => {
      console.warn('Could not load prop placements',error);
      notify('Prop placements unavailable.');
    });
  }
  assemble().catch(error => {
    console.error(error);
    $('progress').textContent = 'World assets incomplete · Directory available';
  });
  document.addEventListener('visibilitychange',schedule);
  return { show, fit, zoom, status, refresh, routes, studyRooms, setObserved(ids) { reported = ids; schedule(); } };
}

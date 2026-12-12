// Exact orthographic projection of the authored architecture for devices where
// WebGL is unavailable. Camera movement here is pan/zoom, never 3D orbit.
import { joinIllustrativeDiagram } from './contracts/world-selectors.js';
const GREEN = '#4cffa9';
const COPPER = '#b47b4d';
const ROUTE_WINDOWS = [[0.08, 0.28], [0.28, 0.50], [0.58, 0.80]];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export async function createDiagram({
  container,
  data,
  imageUrl = './assets/diagram-model.jpg',
  projectionUrl = './assets/diagram-projection.json',
  projection: suppliedProjection,
  onSelect = () => {},
  onPort = () => {},
  onHover = () => {},
  onProgress = () => {},
  onError = () => {},
  onCameraChange = () => {},
  onReady = () => {},
} = {}) {
  if (!container) throw new Error('The diagram needs a canvas container.');
  const canvas = document.createElement('canvas');
  canvas.className = 'world-canvas diagram-canvas';
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Architectural diagram view. Drag to pan, scroll or pinch to zoom. Arrow keys pan, plus and minus zoom, zero resets. Select a building from the image or the building list.');
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline-offset:-4px;cursor:grab;';
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas drawing is unavailable. The architectural image and building details remain available.');
  container.appendChild(canvas);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let projection;
  let architecturalImage;
  let width = 1;
  let height = 1;
  let pixelRatio = 1;
  let baseScale = 1;
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;
  let ready = false;
  let disposed = false;
  let frame = 0;
  let renderCount = 0;
  let selectedId = null;
  let selectedPort = null;
  let hoverId = null;
  let currentView = 'isometric';
  let tween = null;
  let playbackTime = 0;
  let playbackPlaying = false;
  let pointerDown = null;
  let pinch = null;
  const pointers = new Map();
  const layers = { work: true, economy: true, ports: false };
  const buildings = new Map();
  const portKeys = ['IN', 'OUT', 'ECON', 'GOV'];

  function invalidate() {
    if (disposed || document.hidden || frame) return;
    frame = requestAnimationFrame(draw);
  }

  function screen(point) {
    return [offsetX + point[0] * scale, offsetY + point[1] * scale];
  }

  function imagePoint(point) {
    return [(point[0] - offsetX) / scale, (point[1] - offsetY) / scale];
  }

  function draw(now = performance.now(), force = false) {
    frame = 0;
    if (disposed || (document.hidden && !force)) return;
    if (tween) {
      const progress = clamp((now - tween.start) / tween.duration, 0, 1);
      const eased = 1 - (1 - progress) ** 3;
      scale = tween.from.scale + (tween.to.scale - tween.from.scale) * eased;
      offsetX = tween.from.x + (tween.to.x - tween.from.x) * eased;
      offsetY = tween.from.y + (tween.to.y - tween.from.y) * eased;
      if (progress === 1) tween = null;
    }
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.fillStyle = '#080e11';
    ctx.fillRect(0, 0, width, height);
    if (!ready) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(architecturalImage, offsetX, offsetY, projection.width * scale, projection.height * scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (layers.economy) {
      ctx.strokeStyle = COPPER;
      ctx.globalAlpha = 0.88;
      ctx.lineWidth = Math.max(0.8, 1.25 * scale);
      for (const link of projection.economicLinks || []) for (const curve of link.curves || []) drawCurve(curve.points);
    }
    if (layers.work) {
      ctx.strokeStyle = GREEN;
      ctx.globalAlpha = 0.96;
      ctx.lineWidth = Math.max(1.3, 2 * scale);
      for (const route of projection.workRoutes || []) drawCurve(route.points);
    }
    ctx.globalAlpha = 1;
    if (selectedId) drawSelection(buildings.get(selectedId));
    if (layers.ports && selectedId) drawPorts(buildings.get(selectedId));
    if (layers.work) drawPlayback();
    renderCount += 1;
    onCameraChange(getScreenPositions());
    if (tween) invalidate();
  }

  function paintImmediately() {
    // Assigning a canvas dimension clears its backing store. Resize and capture
    // must leave actual pixels behind, even before the next scheduled frame.
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    draw(performance.now(), true);
  }

  function drawCurve(points) {
    if (points?.length !== 4) return;
    const [a, b, c, d] = points.map(screen);
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.bezierCurveTo(...b, ...c, ...d);
    ctx.stroke();
  }

  function drawSelection(building) {
    if (!building) return;
    const min = screen(building.bounds.min);
    const max = screen(building.bounds.max);
    const x = min[0] - 6;
    const y = min[1] - 6;
    const w = max[0] - min[0] + 12;
    const h = max[1] - min[1] + 12;
    const length = clamp(Math.min(w, h) * 0.12, 10, 28);
    ctx.strokeStyle = GREEN;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
      ctx.moveTo(cx + sx * length, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + sy * length);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawPorts(building) {
    if (!building) return;
    for (const port of portKeys) {
      const detail = building.ports?.[port];
      if (!detail) continue;
      const [x, y] = screen(detail.position);
      const radius = selectedPort === port ? 10 : 8;
      ctx.strokeStyle = port === 'ECON' ? COPPER : GREEN;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#080e11';
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = port === 'ECON' ? COPPER : GREEN;
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPlayback() {
    for (const [index, route] of (projection.workRoutes || []).entries()) {
      const [start, end] = ROUTE_WINDOWS[index] || [0.1, 0.9];
      if (playbackTime < start || playbackTime >= end || route.points?.length !== 4) continue;
      const point = screen(bezierPoint(route.points, (playbackTime - start) / (end - start)));
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.arc(point[0], point[1], 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#080e11';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function resize() {
    if (disposed) return;
    const nextWidth = Math.max(1, container.clientWidth);
    const nextHeight = Math.max(1, container.clientHeight);
    const nextPixelRatio = Math.min(window.devicePixelRatio || 1, window.innerWidth < 700 ? 1.5 : 2);
    const backingWidth = Math.round(nextWidth * nextPixelRatio);
    const backingHeight = Math.round(nextHeight * nextPixelRatio);
    if (width === nextWidth && height === nextHeight && pixelRatio === nextPixelRatio && canvas.width === backingWidth && canvas.height === backingHeight) return;
    const previousWidth = width;
    const previousHeight = height;
    const center = imagePoint([previousWidth / 2, previousHeight / 2]);
    const zoomRatio = scale / baseScale;
    width = nextWidth;
    height = nextHeight;
    pixelRatio = nextPixelRatio;
    if (canvas.width !== backingWidth) canvas.width = backingWidth;
    if (canvas.height !== backingHeight) canvas.height = backingHeight;
    if (ready) {
      baseScale = Math.min(width / projection.width, height / projection.height);
      tween = null;
      if (currentView === 'isometric') {
        const overview = overviewTransform();
        scale = overview.scale;
        offsetX = overview.x;
        offsetY = overview.y;
      }
      else {
        scale = clamp(baseScale * zoomRatio, baseScale * 0.5, baseScale * 6);
        offsetX = width / 2 - center[0] * scale;
        offsetY = height / 2 - center[1] * scale;
      }
    }
    paintImmediately();
  }

  function overviewTransform() {
    return { scale: baseScale, x: (width - projection.width * baseScale) / 2, y: (height - projection.height * baseScale) / 2 };
  }

  function applyTransform(next, { instant = false } = {}) {
    if (instant || reducedMotion.matches || !ready) {
      tween = null;
      scale = next.scale;
      offsetX = next.x;
      offsetY = next.y;
    } else {
      tween = { start: performance.now(), duration: 260, from: { scale, x: offsetX, y: offsetY }, to: next };
    }
    invalidate();
  }

  function reset(options = {}) {
    if (!ready) return;
    currentView = 'isometric';
    applyTransform(overviewTransform(), options);
  }

  function focus(id, options = {}) {
    const building = buildings.get(id);
    if (!building) return;
    select(id);
    currentView = 'focus';
    const bounds = building.bounds;
    const center = [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2];
    const padding = Math.min(70, width * 0.12, height * 0.12);
    const fit = Math.min((width - 2 * padding) / Math.max(1, bounds.max[0] - bounds.min[0]), (height - 2 * padding) / Math.max(1, bounds.max[1] - bounds.min[1]));
    const nextScale = clamp(fit, baseScale * 0.5, baseScale * 6);
    applyTransform({ scale: nextScale, x: width / 2 - center[0] * nextScale, y: height / 2 - center[1] * nextScale }, options);
  }

  function setView(name, options = {}) {
    if (name !== 'isometric') return false;
    reset(options);
    return true;
  }

  function zoomAt(nextScale, point) {
    if (!ready) return;
    tween = null;
    currentView = 'free';
    const anchor = imagePoint(point);
    scale = clamp(nextScale, baseScale * 0.5, baseScale * 6);
    offsetX = point[0] - anchor[0] * scale;
    offsetY = point[1] - anchor[1] * scale;
    invalidate();
  }

  function zoom(delta) {
    zoomAt(scale * Math.exp(-delta * 0.16), [width / 2, height / 2]);
  }

  function select(id) {
    selectedId = buildings.has(id) ? id : null;
    selectedPort = null;
    invalidate();
  }

  function selectPort(id, port) {
    if (!buildings.get(id)?.ports?.[port]) return;
    if (selectedId !== id) select(id);
    selectedPort = port;
    invalidate();
  }

  function setLayers(next) {
    Object.assign(layers, next);
    invalidate();
  }

  function setPlayback(t, playing = false) {
    playbackTime = clamp(Number(t) || 0, 0, 1);
    playbackPlaying = Boolean(playing);
    invalidate();
  }

  function screenPosition(point) {
    const [x, y] = screen(point);
    return { x, y, visible: x >= -24 && x <= width + 24 && y >= -24 && y <= height + 24 };
  }

  function getScreenPositions() {
    if (!ready) return { buildings: [], ports: [] };
    const selected = buildings.get(selectedId);
    return {
      buildings: projection.buildings.map(building => ({ id: building.id, ...screenPosition(building.label || building.center), selected: building.id === selectedId })),
      ports: layers.ports && selected ? Object.entries(selected.ports || {}).map(([port, detail]) => ({ id: selectedId, port, ...screenPosition(detail.position), selected: port === selectedPort })) : [],
    };
  }

  function eventPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  function pick(point) {
    if (!ready) return null;
    const selected = buildings.get(selectedId);
    if (layers.ports && selected) {
      for (const [port, detail] of Object.entries(selected.ports || {})) {
        const p = screen(detail.position);
        if (Math.hypot(point[0] - p[0], point[1] - p[1]) < 18) return { id: selectedId, port };
      }
    }
    const p = imagePoint(point);
    const candidates = projection.buildings.filter(building => {
      const bounds = building.bounds;
      const inBounds = p[0] >= bounds.min[0] && p[0] <= bounds.max[0] && p[1] >= bounds.min[1] && p[1] <= bounds.max[1];
      const polygon = building.polygon || building.hull;
      return inBounds && (!polygon?.length || insidePolygon(p, polygon));
    });
    candidates.sort((a, b) => normalizedDistance(p, a) - normalizedDistance(p, b));
    return candidates.length ? { id: candidates[0].id } : null;
  }

  function handlePointerDown(event) {
    if (event.button !== 0 || pointers.size >= 2) return;
    tween = null;
    const point = eventPoint(event);
    pointers.set(event.pointerId, point);
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
    if (pointers.size === 1) {
      pointerDown = { id: event.pointerId, start: point, previous: point, moved: false, time: performance.now() };
    } else {
      pointerDown = null;
      const [a, b] = [...pointers.values()];
      const midpoint = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      pinch = { distance: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])), scale, anchor: imagePoint(midpoint) };
    }
  }

  function handlePointerMove(event) {
    const point = eventPoint(event);
    if (!pointers.has(event.pointerId)) {
      if (event.pointerType === 'touch') return;
      const hit = pick(point);
      canvas.style.cursor = hit ? 'pointer' : 'grab';
      if (hoverId !== (hit?.id || null)) {
        hoverId = hit?.id || null;
        onHover(hoverId);
      }
      return;
    }
    pointers.set(event.pointerId, point);
    currentView = 'free';
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const distance = Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]));
      const midpoint = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      scale = clamp(pinch.scale * distance / pinch.distance, baseScale * 0.5, baseScale * 6);
      offsetX = midpoint[0] - pinch.anchor[0] * scale;
      offsetY = midpoint[1] - pinch.anchor[1] * scale;
      invalidate();
    } else if (pointerDown?.id === event.pointerId) {
      offsetX += point[0] - pointerDown.previous[0];
      offsetY += point[1] - pointerDown.previous[1];
      pointerDown.previous = point;
      if (Math.hypot(point[0] - pointerDown.start[0], point[1] - pointerDown.start[1]) > 5) pointerDown.moved = true;
      invalidate();
    }
  }

  function handlePointerUp(event) {
    if (!pointers.has(event.pointerId)) return;
    const point = eventPoint(event);
    const click = pointerDown?.id === event.pointerId && !pointerDown.moved && performance.now() - pointerDown.time < 650;
    pointers.delete(event.pointerId);
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    pointerDown = null;
    pinch = null;
    canvas.style.cursor = 'grab';
    if (pointers.size === 1) {
      const [id, previous] = [...pointers.entries()][0];
      pointerDown = { id, start: previous, previous, moved: true, time: performance.now() };
    }
    if (!click) return;
    const hit = pick(point);
    if (!hit) return;
    if (selectedId !== hit.id) select(hit.id);
    onSelect(hit.id);
    if (hit.port) {
      selectPort(hit.id, hit.port);
      onPort(hit.id, hit.port);
    }
  }

  function handlePointerCancel(event) {
    pointers.delete(event.pointerId);
    pointerDown = null;
    pinch = null;
    canvas.style.cursor = 'grab';
  }

  function handlePointerLeave() {
    if (pointers.size) return;
    hoverId = null;
    onHover(null);
    canvas.style.cursor = 'grab';
  }

  function handleWheel(event) {
    event.preventDefault();
    const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
    zoomAt(scale * Math.exp(-clamp(event.deltaY * factor, -600, 600) * 0.0014), eventPoint(event));
  }

  function handleDoubleClick(event) {
    const hit = pick(eventPoint(event));
    if (hit?.id) {
      event.preventDefault();
      focus(hit.id);
    }
  }

  function handleKey(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!['+', '=', '-', '_', '0', 'Home', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === '0' || event.key === 'Home') return reset({ instant: true });
    if (event.key === '+' || event.key === '=') return zoom(-1);
    if (event.key === '-' || event.key === '_') return zoom(1);
    if (event.key === 'Enter') return selectedId && focus(selectedId, { instant: true });
    tween = null;
    currentView = 'free';
    const step = event.shiftKey ? 80 : 28;
    if (event.key === 'ArrowLeft') offsetX += step;
    if (event.key === 'ArrowRight') offsetX -= step;
    if (event.key === 'ArrowUp') offsetY += step;
    if (event.key === 'ArrowDown') offsetY -= step;
    invalidate();
  }

  function handleVisibility() {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      tween = null;
    } else invalidate();
  }

  function getStats() {
    return {
      renderer: 'canvas2d', ready, contextLost: false, selectedId, selectedPort,
      view: currentView, renderCount, width, height, pixelRatio,
      buildings: buildings.size,
      ports: [...buildings.values()].reduce((sum, building) => sum + Object.keys(building.ports || {}).length, 0),
      visiblePorts: layers.ports && selectedId ? Object.keys(buildings.get(selectedId).ports || {}).length : 0,
      workRoutes: projection?.workRoutes?.length || 0,
      economicCableObjects: (projection?.economicLinks || []).reduce((sum, link) => sum + (link.curves?.length || 0), 0),
      layers: { ...layers }, playbackTime, playbackPlaying,
      camera: { scale, baseScale, offset: [offsetX, offsetY], mode: 'orthographic diagram' },
    };
  }

  function capture() {
    if (!ready) throw new Error('The architectural diagram is not ready to capture.');
    paintImmediately();
    return canvas.toDataURL('image/png');
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    canvas.removeEventListener('pointerdown', handlePointerDown);
    canvas.removeEventListener('pointermove', handlePointerMove);
    canvas.removeEventListener('pointerup', handlePointerUp);
    canvas.removeEventListener('pointercancel', handlePointerCancel);
    canvas.removeEventListener('pointerleave', handlePointerLeave);
    canvas.removeEventListener('wheel', handleWheel);
    canvas.removeEventListener('dblclick', handleDoubleClick);
    canvas.removeEventListener('keydown', handleKey);
    document.removeEventListener('visibilitychange', handleVisibility);
    pointers.clear();
    architecturalImage = null;
    canvas.width = 1;
    canvas.height = 1;
    canvas.remove();
  }

  const api = { select, selectPort, focus, reset, setView, zoom, setLayers, setPlayback, resize, dispose, getStats, getScreenPositions, capture };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerup', handlePointerUp);
  canvas.addEventListener('pointercancel', handlePointerCancel);
  canvas.addEventListener('pointerleave', handlePointerLeave);
  canvas.addEventListener('wheel', handleWheel, { passive: false });
  canvas.addEventListener('dblclick', handleDoubleClick);
  canvas.addEventListener('keydown', handleKey);
  document.addEventListener('visibilitychange', handleVisibility);
  resize();

  try {
    onProgress(0.05);
    const projectionPromise = suppliedProjection ? Promise.resolve(suppliedProjection) : fetch(projectionUrl).then(response => {
      if (!response.ok) throw new Error(`Diagram projection returned ${response.status}.`);
      return response.json();
    });
    [projection, architecturalImage] = await Promise.all([projectionPromise, loadImage(imageUrl)]);
    if (!(projection.width > 0 && projection.height > 0 && projection.buildings?.length)) throw new Error('The architectural projection is incomplete.');
    projection = joinIllustrativeDiagram(data, projection);
    for (const building of projection.buildings) buildings.set(building.id, building);
    if (data?.buildings?.length && data.buildings.some(building => !buildings.has(building.id))) throw new Error('The diagram is missing an architectural model.');
    onProgress(0.9);
    baseScale = Math.min(width / projection.width, height / projection.height);
    ready = true;
    reset({ instant: true });
    // Wait through one fully drawn browser frame before exposing readiness.
    // A later ResizeObserver callback also repaints synchronously, so revealing
    // the ready UI cannot leave a newly cleared canvas waiting for interaction.
    await new Promise((resolve, reject) => requestAnimationFrame(() => {
      try {
        resize();
        paintImmediately();
        requestAnimationFrame(resolve);
      } catch (error) {
        reject(error);
      }
    }));
    onProgress(1);
    onReady(api);
    return api;
  } catch (cause) {
    dispose();
    const error = new Error(`The architectural diagram could not be opened. ${cause.message || 'Please retry the view.'}`, { cause });
    onError(error);
    throw error;
  }
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = async () => {
      try {
        if (image.decode) await image.decode();
        resolve(image);
      } catch (cause) {
        reject(new Error('The architectural image could not be decoded.', { cause }));
      }
    };
    image.onerror = () => reject(new Error('The architectural image failed to load.'));
    image.src = url;
  });
}

function bezierPoint(points, t) {
  const u = 1 - t;
  return [0, 1].map(axis => u ** 3 * points[0][axis] + 3 * u ** 2 * t * points[1][axis] + 3 * u * t ** 2 * points[2][axis] + t ** 3 * points[3][axis]);
}

function normalizedDistance(point, building) {
  const w = Math.max(1, building.bounds.max[0] - building.bounds.min[0]);
  const h = Math.max(1, building.bounds.max[1] - building.bounds.min[1]);
  return ((point[0] - building.center[0]) / w) ** 2 + ((point[1] - building.center[1]) / h) ** 2;
}

function insidePolygon(point, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if ((yi > point[1]) !== (yj > point[1]) && point[0] < (xj - xi) * (point[1] - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

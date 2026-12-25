// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// A diagram of declarations. This module never imports WebGL or creates work state.
const NS = 'http://www.w3.org/2000/svg';
const svgElement = (name, attributes = {}) => {
  const value = document.createElementNS(NS, name);
  for (const [key, text] of Object.entries(attributes)) value.setAttribute(key, String(text));
  return value;
};

export function requestPath(source, target) {
  const a = [source.position[0], source.position[2]], b = [target.position[0], target.position[2]];
  const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length < 0.001) throw new Error('ATLAS_REQUEST_POSITION');
  const canonical = source.id < target.id ? 1 : -1;
  const nx = -dy / length * canonical, ny = dx / length * canonical;
  const lane = 5 * canonical;
  const control = [(a[0] + b[0]) / 2 + nx * lane, (a[1] + b[1]) / 2 + ny * lane];
  const boundary = (center, toward) => {
    const x = toward[0] - center[0], y = toward[1] - center[1], l = Math.hypot(x, y);
    const ux = x / l, uy = y / l;
    const distance = Math.min(Math.abs(ux) < 1e-9 ? Infinity : 3.3 / Math.abs(ux), Math.abs(uy) < 1e-9 ? Infinity : 2.7 / Math.abs(uy)) + 0.9;
    return [center[0] + ux * distance, center[1] + uy * distance];
  };
  const start = boundary(a, control), end = boundary(b, control);
  return { start, control, end, d: `M ${start[0]} ${start[1]} Q ${control[0]} ${control[1]} ${end[0]} ${end[1]}` };
}

export function createAtlasDiagram({ container, projection, onSelect = () => {} }) {
  const byId = new Map(projection.nodes.map(node => [node.id, node]));
  const svg = svgElement('svg', { role: 'img', 'aria-label': 'Blueprint locations and selected directed request declarations', preserveAspectRatio: 'xMidYMid meet' });
  const defs = svgElement('defs');
  const marker = svgElement('marker', { id: 'atlas-request-arrow', viewBox: '0 0 6 6', refX: 5.5, refY: 3, markerWidth: 2.4, markerHeight: 2.4, markerUnits: 'userSpaceOnUse', orient: 'auto' });
  marker.append(svgElement('path', { d: 'M0 0 L6 3 L0 6Z', fill: '#4cffa9' })); defs.append(marker); svg.append(defs);
  const groupLayer = svgElement('g', { 'aria-hidden': 'true' }), edges = svgElement('g'), nodes = svgElement('g');
  svg.append(groupLayer, edges, nodes); container.replaceChildren(svg);
  let viewBox = [-100, -80, 200, 160], scaleFactor = 1;
  let current = { selectedId: null, scale: 'world', groupId: null, visibleIds: projection.nodes.map(node => node.id), requestIds: [] };
  function bounds(places, margin = 14) {
    if (!places.length) places = projection.nodes;
    const xs = places.map(node => node.position[0]), ys = places.map(node => node.position[2]);
    return [Math.min(...xs) - margin, Math.min(...ys) - margin, Math.max(...xs) - Math.min(...xs) + margin * 2, Math.max(...ys) - Math.min(...ys) + margin * 2];
  }
  function fit() {
    let places = projection.nodes;
    if (current.scale === 'district' && current.groupId) places = places.filter(node => node.groupId === current.groupId);
    if (current.scale === 'definition' && byId.has(current.selectedId)) places = [byId.get(current.selectedId)];
    const box = bounds(places, current.scale === 'definition' ? 24 : 17);
    const w = box[2] / scaleFactor, h = box[3] / scaleFactor;
    viewBox = [box[0] + (box[2] - w) / 2, box[1] + (box[3] - h) / 2, w, h];
    svg.setAttribute('viewBox', viewBox.join(' '));
  }
  function update(next = {}) {
    const attentionChanged = next.scale !== undefined && (next.scale !== current.scale || next.groupId !== current.groupId || (next.scale === 'definition' && next.selectedId !== current.selectedId));
    current = { ...current, ...next }; if (attentionChanged) scaleFactor = 1;
    const visible = new Set(current.visibleIds), selectedRequests = new Set(current.requestIds);
    groupLayer.replaceChildren(); edges.replaceChildren(); nodes.replaceChildren();
    for (const group of projection.groups) {
      const members = projection.nodes.filter(node => node.groupId === group.id);
      if (!members.length) continue;
      const [x, y, w, h] = bounds(members, 5);
      groupLayer.append(svgElement('rect', { x, y, width: w, height: h, rx: 5, fill: '#10221a', 'fill-opacity': 0.35, stroke: '#2e4937', 'stroke-width': 0.35, 'stroke-dasharray': '1 2' }));
    }
    for (const request of projection.requests.filter(item => selectedRequests.has(item.id))) {
      const source = byId.get(request.sourceId), target = byId.get(request.targetId);
      if (!source || !target) continue;
      const path = requestPath(source, target);
      const line = svgElement('path', { d: path.d, fill: 'none', stroke: '#4cffa9', 'stroke-width': 0.65, opacity: 0.8, 'marker-end': 'url(#atlas-request-arrow)', 'data-request': request.id, 'data-source': source.id, 'data-target': target.id });
      const title = svgElement('title'); title.textContent = `${source.label} → ${target.label}: ${request.request}`; line.append(title); edges.append(line);
    }
    for (const node of projection.nodes) {
      const active = node.id === current.selectedId, shown = visible.has(node.id);
      const group = svgElement('g', { 'data-node': node.id, opacity: shown ? 1 : 0.18 });
      const title = svgElement('title'); title.textContent = `${node.label} · ${node.kind === 'blueprint' ? 'Blueprint definition' : 'Native target reference'}`; group.append(title);
      group.append(svgElement('rect', { x: node.position[0] - 3, y: node.position[2] - 2.5, width: 6, height: 5, rx: node.kind === 'native-reference' ? 2.5 : 0.5, fill: active ? '#244d32' : '#879580', stroke: active ? '#4cffa9' : node.kind === 'native-reference' ? '#c18b5b' : '#a6af95', 'stroke-width': active ? 0.7 : 0.35 }));
      if (node.kind === 'blueprint') {
        for (let i = 0; i < node.stages.length; i++) group.append(svgElement('line', { x1: node.position[0] - 1.8 + i * 0.85, x2: node.position[0] - 1.8 + i * 0.85, y1: node.position[2] - 0.9, y2: node.position[2] + 0.9, stroke: '#25422c', 'stroke-width': 0.35, 'aria-hidden': 'true' }));
      }
      group.addEventListener('click', () => onSelect(node.id)); nodes.append(group);
    }
    fit();
  }
  function screenPosition(position) {
    const rect = container.getBoundingClientRect();
    const ratio = Math.min(rect.width / viewBox[2], rect.height / viewBox[3]);
    const ox = (rect.width - viewBox[2] * ratio) / 2, oy = (rect.height - viewBox[3] * ratio) / 2;
    const x = (position[0] - viewBox[0]) * ratio + ox, y = (position[2] - viewBox[1]) * ratio + oy;
    return { x, y, visible: x >= 0 && y >= 0 && x <= rect.width && y <= rect.height };
  }
  update();
  return {
    update,
    zoom(factor) { scaleFactor = Math.max(0.5, Math.min(4, scaleFactor * factor)); fit(); },
    getScreenPositions: () => projection.nodes.map(node => ({ id: node.id, ...screenPosition(node.position) })),
    getGroupScreenPositions: () => projection.groups.map(group => {
      const members = projection.nodes.filter(node => node.groupId === group.id);
      const center = [0, 1, 2].map(axis => members.reduce((n, node) => n + node.position[axis], 0) / Math.max(members.length, 1));
      return { id: group.id, ...screenPosition(center) };
    }),
    getDiagnostics: () => ({ renderer: 'diagram', nodeCount: projection.nodes.length, renderedRequestCount: edges.children.length, viewBox: [...viewBox] }),
    dispose() { svg.remove(); },
  };
}

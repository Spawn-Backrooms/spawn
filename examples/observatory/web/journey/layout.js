// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// A proposed, synthetic architectural recipe. These coordinates do not bind a
// native room or qualify a production asset. Workflow stages remain data; they
// are never inferred from the number of workstations or functional zones.
export const JOURNEY_LAYOUT_VERSION = 'creative-cutaway/v1';
export const JOURNEY_SOURCE_ID = 'creative-fixture-v1';
export const ZONE_IDS = Object.freeze(['memory', 'stewardship', 'work', 'exchange', 'resources']);
export const PORT_IDS = Object.freeze(['IN', 'OUT', 'ECON', 'GOV']);
export const ZONE_LABELS = Object.freeze({
  memory: 'Memory spine', stewardship: 'Stewardship', work: 'Domain work',
  exchange: 'Exchange frame', resources: 'Resources',
});
export const PORT_LABELS = Object.freeze({
  IN: 'Input', OUT: 'Output', ECON: 'Obligations', GOV: 'Permission & review',
});
export const JOURNEY_ARCHITECTURE = Object.freeze({
  status: 'proposed-fixture-architecture', ownerIssue: 843,
  label: 'Proposed fixture architecture · asset binding pending #843',
  installed: false, originalMasterGeometryReused: false,
});

const freeze = value => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};

function room(slug, label, purpose, position, width, depth, form, stations) {
  const id = `creative:room:${slug}`;
  const zoneAnchors = {
    memory: [-width * 0.33, 0.72, -depth * 0.27],
    stewardship: [width * 0.30, 0.80, -depth * 0.27],
    work: [0, 0.88, depth * 0.035],
    exchange: [width * 0.32, 0.60, depth * 0.29],
    resources: [-width * 0.33, 0.46, depth * 0.29],
  };
  return {
    id, slug, label, purpose, position, form,
    bounds: { width, depth, height: 2.6 },
    zoneAnchors,
    ports: {
      IN: { position: [-width / 2 - 0.30, 0.42, depth * 0.08], direction: [-1, 0, 0] },
      OUT: { position: [width / 2 + 0.30, 0.42, depth * 0.08], direction: [1, 0, 0] },
      ECON: { position: [-width * 0.23, 0.42, depth / 2 + 0.30], direction: [0, 0, 1] },
      GOV: { position: [width * 0.23, 0.42, -depth / 2 - 0.30], direction: [0, 0, -1] },
    },
    workstations: ZONE_IDS.map((zone, i) => ({
      id: `creative:station:${slug}:${zone}`,
      zone, label: stations[i], position: [...zoneAnchors[zone]],
    })),
  };
}

const rooms = [
  room('commissioner', 'Commissioning workroom', 'Brief · permissions · final review', [-12, 0, 7], 8.4, 6.8, 'review',
    ['Brief archive', 'Final review desk', 'Commission table', 'Brief handoff', 'Bounded budget']),
  room('splice', 'SPLICE', 'Shot planning · contribution assembly', [0, 0, 0], 10.0, 8.2, 'assembly',
    ['Shot memory', 'Review station', 'Assembly bench', 'Contribution handoff', 'Work bounds']),
  room('grain', 'GRAIN', 'Restoration · mask · corrected master', [11.8, 0, -7.4], 8.2, 7.2, 'restoration',
    ['Source archive', 'Candidate review', 'Restoration table', 'Master return', 'Attempt bounds']),
  room('clips', 'CLIPS', 'Permitted selection · teaser · captions', [12.5, 0, 7.8], 9.0, 6.6, 'editing',
    ['Footage archive', 'Range & review', 'Edit console', 'Teaser handoff', 'Selection bounds']),
  room('method-destination', 'Method destination', 'Frozen release · local evaluation', [-11.4, 0, -8.0], 8.4, 7.4, 'archive',
    ['Release archive', 'Rights review', 'Evaluation bench', 'Frozen import', 'Local resources']),
];

export const JOURNEY_LAYOUT = freeze(Object.fromEntries(rooms.map(record => [record.id, record])));
export const ROOM_IDS = Object.freeze(rooms.map(record => record.id));

export function getRoomLayout(id) { return Object.hasOwn(JOURNEY_LAYOUT, id) ? JOURNEY_LAYOUT[id] : null; }

/** Preserve original records; a matching label or bare ID never establishes a place. */
export function selectJourneyRooms(records) {
  if (!Array.isArray(records) || records.length > 64) return [];
  const candidates = new Map(), ambiguous = new Set();
  for (const record of records) {
    const ref = record?.ref;
    if (ref?.source_id !== JOURNEY_SOURCE_ID || ref.kind !== 'room' || !Object.hasOwn(JOURNEY_LAYOUT, ref.id) ||
        record.availability !== 'available' || record.evidence?.class !== 'synthetic' ||
        record.payload?.mode !== 'fixture' || record.payload.installed !== false || record.payload.live_registration !== false ||
        record.identity?.room_id !== ref.id) continue;
    if (candidates.has(ref.id)) ambiguous.add(ref.id);
    else candidates.set(ref.id, record);
  }
  return ROOM_IDS.filter(id => candidates.has(id) && !ambiguous.has(id)).map(id => candidates.get(id));
}

export function localToWorld(id, position) {
  const layout = getRoomLayout(id);
  if (!layout || !Array.isArray(position) || position.length !== 3 || !position.every(Number.isFinite)) return null;
  return position.map((value, i) => value + layout.position[i]);
}

export function getJourneyBounds(ids = ROOM_IDS) {
  const selected = ids.map(getRoomLayout).filter(Boolean);
  if (!selected.length) return null;
  return {
    min: [
      Math.min(...selected.map(r => r.position[0] - r.bounds.width / 2 - 0.65)),
      -0.35,
      Math.min(...selected.map(r => r.position[2] - r.bounds.depth / 2 - 0.65)),
    ],
    max: [
      Math.max(...selected.map(r => r.position[0] + r.bounds.width / 2 + 0.65)),
      Math.max(...selected.map(r => r.position[1] + r.bounds.height + 0.8)),
      Math.max(...selected.map(r => r.position[2] + r.bounds.depth / 2 + 0.65)),
    ],
  };
}

export function validateJourneyLayout(layout = JOURNEY_LAYOUT) {
  const fail = message => { throw new Error(`journey-layout: ${message}`); };
  const keys = Object.keys(layout || {});
  if (keys.length !== ROOM_IDS.length || ROOM_IDS.some(id => !Object.hasOwn(layout, id))) fail('exact five-place identity set required');
  const finiteVector = value => Array.isArray(value) && value.length === 3 && value.every(v => Number.isFinite(v) && Math.abs(v) < 1000);
  const workstationIds = new Set();
  for (const id of ROOM_IDS) {
    const record = layout[id];
    if (record.id !== id || !finiteVector(record.position)) fail('invalid room identity or position');
    if (!record.bounds || ['width', 'depth', 'height'].some(key => !Number.isFinite(record.bounds[key]) || record.bounds[key] <= 0 || record.bounds[key] > 30)) fail('invalid finite room bounds');
    if (!record.zoneAnchors || Object.keys(record.zoneAnchors).length !== ZONE_IDS.length || ZONE_IDS.some(zone => !finiteVector(record.zoneAnchors[zone]))) fail('exact functional zone anchors required');
    const anchorKeys = new Set();
    for (const zone of ZONE_IDS) {
      const p = record.zoneAnchors[zone];
      if (Math.abs(p[0]) >= record.bounds.width / 2 || Math.abs(p[2]) >= record.bounds.depth / 2 || p[1] < 0 || p[1] > record.bounds.height) fail('zone anchor outside room');
      const key = JSON.stringify(p); if (anchorKeys.has(key)) fail('zone anchors must be distinct'); anchorKeys.add(key);
    }
    if (!record.ports || Object.keys(record.ports).length !== PORT_IDS.length || PORT_IDS.some(port => !finiteVector(record.ports[port]?.position) || !finiteVector(record.ports[port]?.direction))) fail('four local port anchors required');
    const portAnchors = new Set();
    for (const port of PORT_IDS) {
      const { position: p, direction } = record.ports[port];
      if (Math.abs(p[0]) > record.bounds.width / 2 + 0.65 || Math.abs(p[2]) > record.bounds.depth / 2 + 0.65 || p[1] < 0 || p[1] > record.bounds.height || direction.reduce((sum, value) => sum + value * value, 0) !== 1 || direction[1] !== 0) fail('port anchor or direction outside room boundary');
      const key = JSON.stringify(p); if (portAnchors.has(key)) fail('port anchors must be distinct'); portAnchors.add(key);
    }
    if (!Array.isArray(record.workstations) || record.workstations.length !== ZONE_IDS.length) fail('five functional stations required');
    const stations = new Set();
    for (const station of record.workstations) {
      if (!ZONE_IDS.includes(station.zone) || stations.has(station.zone) || station.id !== `creative:station:${record.slug}:${station.zone}` || workstationIds.has(station.id) || !finiteVector(station.position)) fail('invalid or duplicate station identity');
      if (JSON.stringify(station.position) !== JSON.stringify(record.zoneAnchors[station.zone])) fail('station does not match functional anchor');
      stations.add(station.zone); workstationIds.add(station.id);
    }
  }
  for (let i = 0; i < ROOM_IDS.length; i++) for (let j = i + 1; j < ROOM_IDS.length; j++) {
    const a = layout[ROOM_IDS[i]], b = layout[ROOM_IDS[j]];
    if (Math.abs(a.position[0] - b.position[0]) < (a.bounds.width + b.bounds.width) / 2 + 0.8 && Math.abs(a.position[2] - b.position[2]) < (a.bounds.depth + b.bounds.depth) / 2 + 0.8) fail('workroom footprints overlap');
  }
  return { rooms: ROOM_IDS.length, zones: workstationIds.size, ports: ROOM_IDS.length * PORT_IDS.length, architecture: JOURNEY_ARCHITECTURE.status };
}

validateJourneyLayout();

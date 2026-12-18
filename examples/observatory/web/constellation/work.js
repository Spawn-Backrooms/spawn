// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => entities[character]);
const paragraph = value => value ? `<p>${escape(value)}</p>` : '';
const section = (title, content) => content ?
  `<div class="section"><h3 class="subhead">${escape(title)}</h3>${content}</div>` : '';
const numbers = new Intl.NumberFormat('en-US');

function nativeWork(room, directory) {
  const entry = directory?.id === room.id ? directory : null;
  const lookup = entry ? section('Public directory · ' + entry.checked,
    (entry.services.length ? paragraph('Matched ' + entry.services.join(' and ') + '. A new quote would be required.') : '') +
    (entry.inbox ? paragraph('The conversation directory listed a room inbox.') : '') +
    paragraph('This dated lookup cannot confirm a current job or availability.')) : '';
  const handoff = room.artifacts?.find(item => item.kind === 'native-handoff');
  const description = handoff?.label || (handoff ? 'The carrier is unresolved in the approved portrait.' : '');
  return lookup + section('Native room', paragraph('The public atlas lists no stage sequence or assigned participants for this native room.')) +
    section('Documented handoff', paragraph(description));
}

export function workTab(room, observed, directory) {
  const blueprint = room.blueprint;
  if (!blueprint) return nativeWork(room, directory);

  const validObservation = observed?.id === room.id ? observed : null;
  const checked = new Set((validObservation?.stages ?? [])
    .filter(row => row.status === 'checkpoint-current').map(row => row.id));
  const stages = blueprint.stages.map(stage => {
    const author = stage.contributor === 'human' ? 'Human' : stage.contributor === 'agent' ? 'Agent' : '';
    const role = `<strong class="role">${escape(stage.roleName)}</strong>`;
    const accepted = checked.has(stage.id) ? '<p class="sub">Current checkpoint verified in your project.</p>' : '';
    return `<li><p>${role}${author ? ` · ${author}` : ''}</p>${paragraph(stage.action)}${accepted}</li>`;
  }).join('');
  const output = [
    section(blueprint.purpose, paragraph(blueprint.method)),
    section('Starting material', paragraph(blueprint.input)),
    section('Blueprint workflow', stages ? `<ol>${stages}</ol>` : ''),
    section('Deliverable', paragraph(blueprint.deliverable)),
    section('Acceptance criteria', paragraph(blueprint.acceptance)),
  ];
  const returns = validObservation?.reviewedReturnCount;
  if (Number.isSafeInteger(returns) && returns > 0) {
    const noun = returns === 1 ? 'reviewed return' : 'reviewed returns';
    output.push(section('Owner observations', paragraph(
      `Your project records ${returns} ${noun} at this room. Recipient identity is unverified.`)));
  }
  return output.join('');
}

function requests(title, edges, endpoint) {
  const entries = edges.map(edge => {
    const id = escape(edge[endpoint]);
    return `<button type="button" class="item" data-room="${id}" data-request="${escape(edge.id)}"><span><strong class="role">${id}</strong><br><span class="sub">${escape(edge.request)}</span></span></button>`;
  }).join('');
  return section(title, entries);
}

export function connectionsTab(room, edges) {
  const declared = edges.filter(edge => edge.status === 'declared-request-only');
  const outgoing = declared.filter(edge => edge.from === room.id);
  const incoming = declared.filter(edge => edge.to === room.id);
  if (!outgoing.length && !incoming.length) {
    return section('Connections', paragraph('The public atlas lists no incoming or outgoing requests for this room.'));
  }
  return section('Declared requests', paragraph('These requests describe intended collaboration. Fulfilment is unverified.')) +
    requests('Requests to other rooms', outgoing, 'to') + requests('Requests from other rooms', incoming, 'from');
}

const registrations = new Map([
  ['direct', 'The original model shares the placement frame of the installed shell. The registered landing marks the site entrance.'],
  ['registered-hull', 'The original hull follows its measured site transform. The published entrance adapter can meet the landing at a different point from the original doorway.'],
  ['unchanged-exterior-frame', 'The original shell shares the published exterior frame. It keeps its original interior surfaces and entrance geometry.'],
  ['native-handedness', 'The original keeps its doorway on the original side of the hull. The published site uses a remodeled entrance.'],
]);

const artifactKinds = new Map([
  ['stage-evidence', 'Stage evidence'], ['deliverable', 'Deliverable'],
  ['request', 'Exchange request'], ['native-handoff', 'Native handoff'],
]);

function artifactsTabSection(artifacts) {
  if (!artifacts?.length) return '';
  const rows = artifacts.map(item => {
    const title = artifactKinds.get(item.kind) ?? 'Artifact';
    const desc = item.label || (item.geometryStatus === 'Carrier unresolved in portrait' ?
      'Carrier unresolved in the approved portrait.' : 'The record has no description.');
    return `<li><p><strong class="role">${escape(title)}</strong><br>${escape(desc)}</p></li>`;
  }).join('');
  return section('Artifact records', paragraph('The authoring register describes intended outputs and carrier designs. Their presence in the original GLB is unverified.') +
    `<details><summary>${artifacts.length} ${artifacts.length === 1 ? 'record' : 'records'}</summary><ul>${rows}</ul></details>`);
}

export function detailsTab(room, placement) {
  const record = placement?.id === room.id && placement.site === room.site ? placement : null;
  const site = section('F01 site', `<p><strong class="role">${escape(room.site)}</strong> · ${escape(room.campus)}</p>` +
    paragraph(room.siteStatus === 'Retained' ? 'Retained original site.' : 'Proposed site in the published formation.'));
  const bounds = record?.bounds;
  const span = bounds && bounds.max.map((v,i) => (v - bounds.min[i]) * record.scale);
  const measurements = span?.every(Number.isFinite) ? section('Shell envelope',
    paragraph([0,2,1].map(i => span[i].toFixed(2) + ' m').join(' × ')) +
    paragraph('Original model X, Z and vertical spans at site scale, including external details. Interior clearance is unmeasured.')) : '';
  const registration = record?.registration;
  let position = paragraph(registrations.get(registration?.method));
  const delta = registration?.rawEntranceToLandingMetres;
  if (Number.isFinite(delta)) {
    position += paragraph(delta < 0.001 ? 'Measured doorway and landing coincide within 1 mm.' :
      `The measured original doorway lies ${delta.toFixed(2)} m from the registered landing.`);
  } else if (registration?.method === 'native-handedness') {
    position += paragraph('The original sill-to-landing distance is unverified.');
  }
  if (position) position += paragraph('Walkable access requires a separate check.');

  const tripo = room.tripo;
  const source = tripo && Number.isSafeInteger(tripo.bytes) && Number.isSafeInteger(tripo.triangles) ?
    paragraph(`Original Tripo GLB · ${(tripo.bytes / 1_000_000).toFixed(1)} MB · ${numbers.format(tripo.triangles)} triangles`) : '';
  const hash = typeof tripo?.sha256 === 'string' && /^[a-f0-9]{64}$/.test(tripo.sha256) ?
    `<details><summary>Source file SHA-256</summary><p><code>${tripo.sha256.match(/.{8}/g).join('<wbr>')}</code></p></details>` : '';
  const origin = paragraph('Site coordinates come from the F01 formation. File size, triangle count and checksum come from the original delivery register.');
  return site + measurements + section('Entrance registration', position) + artifactsTabSection(room.artifacts) +
    section('Model provenance', source + origin + hash);
}

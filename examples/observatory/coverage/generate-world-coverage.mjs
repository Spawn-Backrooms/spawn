import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parsePublicCatalog, validatePublicCatalog, validatePublicCatalogEvidence } from '../scripts/extract-public-catalog.mjs';

export const packageRoot = fileURLToPath(new URL('../', import.meta.url));
export const repositoryRoot = resolve(packageRoot, '../..');
export const sourcePaths = Object.freeze({
  atlas: 'backrooms/catalogue/bull-atlas.v1.json',
  platform: 'backrooms/catalogue/platform-rooms.v1.json',
  assets: 'examples/observatory/authoring/asset-registry.json',
  catalogue: 'examples/observatory/production-pack/v2.0/source/01-3D-ART-AND-MODELING/asset-catalog.csv',
  fixtures: 'examples/observatory/production-pack/v2.0/source/04-RUST-WASM-AND-PROTOCOL/schemas/vertical-slice-gate3-manifests.json',
  import: 'examples/observatory/production-pack/v2.0/import-manifest.json',
  canvas: 'examples/observatory/design-inputs/network-canvas.html',
  creative: 'examples/observatory/fixtures/creative-work-v1/scenarios.json',
  diagnostic: 'examples/observatory/fixtures/world-contract-v1/pins.json',
  publicCatalog: 'examples/observatory/coverage/sources/public-catalog/catalog-BMntsbsg.js',
  catalogMetadata: 'examples/observatory/web/fixtures/atlas-metadata.v1.json',
  catalogReceipt: 'examples/observatory/coverage/sources/public-catalog/source-receipt.json',
  catalogPlan: 'examples/observatory/authoring/catalog-plan.v1.json',
  blueprintAssets: 'examples/observatory/authoring/blueprint-assets.v1.json',
  candidateCatalog: 'examples/observatory/web/assets/catalog-v1/catalog.json',
  kitSocketContract: 'examples/observatory/authoring/catalog_work/kit-socket-contract.v1.json',
});

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const serialize = value => `${JSON.stringify(value, null, 2)}\n`;
const copy = value => structuredClone(value);

const issueNames = {
  405: 'Complete room and service coverage', 406: 'Qualify directed peer work',
  810: 'Establish reproducible production tooling',
  818: 'Complete living-world implementation programme',
  826: 'Lock requirements, source precedence and decisions',
  827: 'Establish package ownership and native adoption boundaries',
  828: 'Define versioned world entities and source bindings',
  829: 'Mount viewer-scoped disclosure and revocation',
  830: 'Project the complete room atlas and permitted service qualification',
  831: 'Retain resumable observations',
  832: 'Bind workflow activity and participant provenance to evidence',
  834: 'Build exact-unit economic read models',
  837: 'Expose authorized artifact provenance',
  838: 'Bind exact owner-review actions',
  840: 'Declare adapter and evidence-cohort capabilities',
  841: 'Establish visual identity and reference acceptance',
  842: 'Complete the five-place creative-work scenario',
  843: 'Build versioned architectural assets and their derivation pipeline',
  844: 'Compose stable world and district layout',
  845: 'Qualify rendering and progressive loading',
  847: 'Coordinate lenses and spatial inspectors',
  849: 'Create five-zone interiors and meaningful workstations',
  850: 'Represent people, agents and activity truthfully',
  851: 'Deliver nonvisual and keyboard access',
  852: 'Keep diagram and semantic fallbacks synchronized',
  853: 'Complete mobile and touch navigation',
  855: 'Retain visual acceptance and trustworthy export',
  856: 'Build task briefs and review-to-action journeys',
  857: 'Build the Economy lens',
  859: 'Build Methods and Evidence lenses',
  861: 'Qualify composed world journeys',
  864: 'Release through staged capabilities and reversible rollout',
  868: 'Maintain complete campus, Backroom and workflow coverage',
};

export const issueCatalog = Object.fromEntries(Object.entries(issueNames).map(([id, title]) => [id, {
  title, url: `https://github.com/Spawn-Backrooms/spawn/issues/${id}`,
}]));

const profile = (ownerIssue, dependencies, requirements) => ({ ownerIssue, dependencies, requirements });
export const profiles = {
  blueprint: profile(830, [828, 832, 843, 844, 849, 851, 852, 853, 857, 859, 861, 405, 406], [
    'Preserve the exact definition hash, visitor input, deliverable and acceptance text.',
    'Preserve all ordered stages, contributor kinds, evidence kinds and declared directed requests.',
    'Bind a reviewed visual family, work-wing, artifacts and acceptance evidence without merging identities.',
    'Retain source-defined district/topic and proposed role mappings; report missing campus and installed participant bindings explicitly.',
    'Service enrollment, live availability and work acceptance require separate current source evidence.',
  ]),
  stage: profile(832, [849, 850, 856, 861], [
    'Retain source order, stage identity, contributor kind and evidence kind.',
    'Render three-, four- and five-stage workflows without truncation; five interior zones are independent.',
    'Retain the artifact and actual human review choice; a visual state is not execution evidence.',
  ]),
  request: profile(406, [832, 829, 837, 838, 861], [
    'Preserve the declared direction, target identity and exact request text in source order.',
    'A declared request is not sent work, received work, consent, return acceptance or settlement.',
    'Qualify permitted request/return artifacts, caller rights, refusal, recovery and integrated acceptance.',
  ]),
  native: profile(830, [828, 829, 832, 843, 405, 861], [
    'Retain both the native label and the exact source room_id.',
    'Current permitted directory and service evidence must establish installed availability.',
    'Same-label art proposals and seeds remain separate from this reference and any live instance.',
  ]),
  seed: profile(830, [828, 829, 832, 843, 405, 861], [
    'Preserve the full editable seed definition, roles, purpose, input, output and capability requirements.',
    'Preserve the source initial idle/private and no-automatic-run/provider-call policy.',
    'A seed does not establish an installed room, current enrollment or authority.',
  ]),
  district: profile(844, [826, 828, 830, 843, 849, 851, 852, 853, 861], [
    'Keep a subject district separate from a campus owner and visual shell identity.',
    'Preserve the proposed family; membership, domain artifacts and inter-district relations need source-backed mapping.',
    'Provide spatial, semantic and accessible navigation with the common conformance requirements.',
  ]),
  asset: profile(843, [841, 845, 849, 855, 861], [
    'Deliver geometry, materials, textures, LODs, ports, work-wing and provenance against the referenced contract.',
    'Source reference status and proposed budgets are not delivered models or qualification.',
    'Attach measured asset acceptance and preserve source identity/version through derivation.',
  ]),
  shared: profile(843, [828, 834, 837, 838, 849, 850, 856, 861], [
    'Deliver this shared kit with its own source identity, geometry budgets, material and interface contract.',
    'Map hardware to domain meaning without granting action, custody, signing or governance authority.',
    'The four-step stage-track reference must support source workflows of three, four and five stages.',
    'A shared prop is not proof of a deployed shared facility or a campus relationship.',
  ]),
  launchpad: profile(843, [826, 828, 830, 844, 849, 861], [
    'Keep the named launchpad as a template/proposal until identity and deployment evidence exist.',
    'A label does not prove institutional affiliation, campus ownership or an enrolled service.',
    'Deliver and qualify assets, domain workflow, accessible fallback and permitted cross-room work.',
  ]),
  fixture: profile(842, [826, 828, 843, 849, 856, 861], [
    'Preserve this supplied fixture separately from blueprint, native reference and installed identity.',
    'Resolve the proposed work-wing, all absent LODs and exact request/return semantics.',
    'Fixture visibility/lifecycle fields are source proposals; production disclosure states remain independent.',
  ]),
  master: profile(843, [841, 845, 855, 861], [
    'Preserve the bundled master identity, geometry count, root and four anchor contracts.',
    'Qualify actual rendering and input behavior separately from source-byte preservation.',
    'This illustrative model does not establish a native room, service or matched production derivative.',
  ]),
  historical: profile(826, [828, 842, 844, 855, 861], [
    'Preserve this historical demonstration identity or relationship without treating it as installed topology.',
    'Review which interaction and composition requirements should carry forward to the effective world.',
    'Demonstration PRIVATE/OWNED/COLD labels and economic lines are illustration metadata, not evidence about a person, room, authority or real financial effect.',
  ]),
  creative: profile(842, [826, 828, 843, 849, 856, 861, 868], [
    'Preserve five synthetic purpose-bearing places, all eight deterministic timelines and every canonical event identity.',
    'Retain exact copied blueprint definitions and every ordered stage reference, contributor and evidence kind.',
    'Keep fixture room instances, diagnostic test entities, installed native identities, assets and production campus membership separate.',
    'Run the shared-contract artifact/review/recovery harness; fixture completion does not qualify production services or composed spatial acceptance.',
  ]),
  diagnostic: profile(828, [826, 827, 868], [
    'Retain the pinned contract-conformance input and validate it through check-world-contract.mjs.',
    'Diagnostic room:a, room:b and blueprint:shared exercise identity collisions; they are not proposed world places or production roster additions.',
    'Unit-test adversarial records remain test inputs, not requirement-bearing named campuses or Backrooms.',
  ]),
  catalog_district: profile(830, [826, 828, 844, 851, 868], [
    'Preserve the public catalog subject ID, label, description and complete blueprint membership.',
    'Subject classification does not establish a campus owner, installed-room membership or asset binding.',
    'Keep the catalog district identity distinct from same-label art-family proposals.',
  ]),
  catalog_topic: profile(826, [828, 830, 844, 868], [
    'Preserve all public topic IDs, labels, containing subject districts and blueprint assignments.',
    'Public blueprint classification does not establish private installation topics or controlling owners.',
  ]),
  catalog_definition: profile(830, [826, 828, 832, 843, 844, 849, 868], [
    'Preserve the complete public blueprint metadata, capability, method, requirements and proposed role/workflow definitions.',
    'Reproduce the limited atlas projection and every full-definition hash without executing the public bundle.',
    'Treat declared native capabilities and roles as blueprint requirements, never current installed capability or participant evidence.',
  ]),
  proposed_role: profile(832, [828, 830, 849, 850, 861, 868], [
    'Preserve each blueprint-scoped role ID, name, kind, native role and exact instruction text where supplied.',
    'A proposed role is not an installed resident, a person identity, a specialist qualification or permission to execute.',
  ]),
  stage_role_binding: profile(832, [828, 830, 849, 850, 856, 861, 868], [
    'Preserve the exact blueprint stage ID, ordinal, proposed role ID, action text and manual evidence requirement.',
    'Bind to the existing atlas stage with matching contributor and evidence kind; retain all three-, four- and five-stage workflows.',
    'An authored action and proposed contributor binding do not prove actual execution or acceptance.',
  ]),
  candidate_asset: profile(843, [810, 841, 845, 849, 855, 861, 868], [
    'Preserve the exact original proposal or explicit derivative parent, authored plan and actual three-LOD delivery manifest.',
    'Rehash and validate every delivered GLB through check-catalog-assets.mjs and check-catalog-mapping.mjs; a manifest declaration alone is not file or rendering acceptance.',
    'Retain measured triangles, bounds, port anchors, material policy and actual proof-image provenance independently from pending visual and production approval.',
    'Historical source delivery/reference status remains unchanged. New authored candidates do not establish installed room identity, campus ownership or current service availability.',
  ]),
  candidate_lod: profile(843, [810, 841, 845, 855, 868], [
    'Retain the exact candidate identity, LOD level, file path, byte count, content digest, measured triangles, budget and bounds.',
    'Validate bytes and actual decoded mesh/transform/material payloads separately; never relabel a lower-detail file or budget as an accepted full model.',
    'A delivered LOD is an authored asset candidate, not approved production geometry or an installed room.',
  ]),
  blueprint_asset_proposal: profile(843, [826, 828, 830, 832, 841, 845, 849, 850, 861, 868], [
    'Bind every exact blueprint definition to an intentional, explained task-space family and candidate geometry proposal while preserving source district and topic.',
    'Retain the room-specific work surface, required features, five functional zones, four independent port roles, all ordered source stages and exact declared requests.',
    'Preserve optional inputStepIds and manualEvidence exactly, including explicit empty input lists; source stage order does not imply a new dependency chain.',
    'Use a three-, four- or five-slot candidate track matching the exact source workflow; stage roles remain proposed and unassigned.',
    'Retain every required candidate dependency and pending interior adaptation. A generic family candidate does not finish all room-specific workstations or runtime placement.',
    'Keep visual approval, accepted production binding, campus ownership, installed identity and actual participants as separately owned work.',
  ]),
};

export const gaps = [
  { id: 'campus-roster', ownerIssue: 826, dependencies: [828, 830], status: 'unavailable', description: 'No authoritative named campus roster or campus ownership/membership export is present in the registered public sources. Ten subject districts are not ten asserted campus owners.', effect: 'Campus count and complete campus placement remain unknown; no complete-world claim.' },
  { id: 'district-membership', ownerIssue: 830, dependencies: [826, 828, 844], status: 'resolved-blueprint-scope', description: 'The pinned publicly served catalog supplies ten subject districts and exact membership for all 100 matching blueprint definitions.', effect: 'Blueprint district classification is resolved. Installed-room membership and campus ownership still require current source evidence under the live-directory and campus-roster gaps.', resolutionSource: 'catalogMetadata', resolutionScope: 'public-blueprint-definitions' },
  { id: 'topic-taxonomy', ownerIssue: 826, dependencies: [828, 830], status: 'resolved-blueprint-scope', description: 'The pinned publicly served catalog supplies all 31 topics, their containing districts and exact topic assignments for every matching blueprint.', effect: 'Blueprint topic taxonomy is resolved. No topic assignment for a private or installed room is inferred.', resolutionSource: 'catalogMetadata', resolutionScope: 'public-blueprint-definitions' },
  { id: 'resident-role-bindings', ownerIssue: 832, dependencies: [828, 830, 850], status: 'partial', description: 'The public catalog now preserves 184 agent and 97 human proposed roles and all 325 role-linked workflow stages. Actual installed resident identities and specialist provenance are not exported.', effect: 'Use proposed role definitions to explain blueprint work; retain unavailable actual participant identity, installation assignment and qualification.' },
  { id: 'blueprint-asset-mapping', ownerIssue: 843, dependencies: [828, 830, 841, 844, 845, 849], status: 'partial', description: 'All 100 exact blueprints have authored task-space, candidate-asset and variable-stage-track proposals. The candidate manifest records 37 source-cohort models plus three explicit derivatives, each with three LODs. Independent visual acceptance, blueprint-specific interior adaptation and approved production/install bindings remain pending.', effect: 'Design and candidate-delivery coverage are explicit. Same-label proposals and generic family geometry still cannot establish accepted room-specific architecture or installed identity.' },
  { id: 'live-directory-and-service', ownerIssue: 405, dependencies: [829, 830, 832, 406], status: 'unavailable', description: 'These public contracts and fixtures do not prove current installation, viewer-permitted availability, offer qualification or accepted work.', effect: 'Coverage records are not live observations, authorizations or completed services.' },
  { id: 'shared-facility-topology', ownerIssue: 844, dependencies: [826, 828, 830, 843], status: 'unavailable', description: 'Twelve shared kit proposals do not establish named shared campus facilities, their membership or permitted cross-campus relationships.', effect: 'Shared facility roster and relationships require explicit source records; shared kits remain a separate cohort.' },
  { id: 'commissioning-place', ownerIssue: 842, dependencies: [826, 828, 843, 849, 856, 861], status: 'unavailable', description: 'The creative fixture now names a synthetic commissioning workroom. Its authoritative production room identity, campus membership and asset binding remain unavailable; neither that fixture nor a private vault establishes the production commissioner.', effect: 'Bind the production commissioning place through SPLICE planning, GRAIN contribution return, SPLICE integration, permitted CLIPS output and method reuse.' },
  { id: 'display-groupings', ownerIssue: 844, dependencies: [826, 828, 830], status: 'partial', description: 'central_native (Central Native District) and launchpad are proposed display groupings in addition to ten subject districts. Neither establishes an authoritative campus or shared ownership.', effect: 'Preserve the distinct source labels while qualifying membership and world navigation separately.' },
  { id: 'source-scope', ownerIssue: 826, dependencies: [830, 868], status: 'partial', description: 'Coverage is exhaustive for the registered inputs, now including the publicly served blueprint catalog and its reviewed metadata derivation, historical canvas, creative-work scenarios and explicitly excluded diagnostic conformance pins. This does not assert that every historical document, proposal, private room, installation or future project source has been exported.', effect: 'The larger intended-world denominator is open. Newly discovered places require a registered source and owner; private membership and diagnostic test identities must not be silently inferred.' },
];

const districtLabels = {
  film_visual_art: 'Film & visual art', writing_music: 'Writing & music',
  research_public_life: 'Research & public life', learning_reflection: 'Learning & reflection',
  games_worlds: 'Games & worlds', food_kitchens: 'Food & kitchens',
  travel_places: 'Travel & places', sport_clubs: 'Sport & clubs',
  engineering_making: 'Engineering & making', commerce_finance: 'Commerce & finance',
};
const nativeLabels = {
  native_CLIPS_00: 'CLIPS-00', native_VESPER_04: 'VESPER-04', native_RAVEL_12: 'RAVEL-12',
  native_INDEX_09: 'INDEX-09', native_LATCH_03: 'LATCH-03', native_MOTH_07: 'MOTH-07',
  native_ECHO_19: 'ECHO-19', native_AL1C3_00: 'AL1C3-00', native_CHAR_67: 'CHAR-67',
  native_CATGPT_00: 'CATGPT-00', native_THE_BACKROOMS: 'The Backrooms',
};
const launchpadLabels = { launchpad_META_00: 'META-00', launchpad_ANTHROPIC_00: 'ANTHROPIC-00', launchpad_TTWO_00: 'TTWO-00' };

export function parseCsv(text) {
  const rows = []; let row = []; let value = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { value += '"'; i++; }
      else if (c === '"') quoted = false;
      else value += c;
    } else if (c === '"' && value === '') quoted = true;
    else if (c === ',') { row.push(value); value = ''; }
    else if (c === '\n') { row.push(value.replace(/\r$/, '')); rows.push(row); row = []; value = ''; }
    else value += c;
  }
  if (quoted) throw new Error('catalogue: unterminated CSV quote');
  if (row.length || value) { row.push(value); rows.push(row); }
  const headers = rows.shift();
  if (!headers?.length || new Set(headers).size !== headers.length) throw new Error('catalogue: invalid CSV headers');
  return rows.map((cells, i) => {
    if (cells.length !== headers.length) throw new Error(`catalogue: invalid CSV row ${i + 2}`);
    return Object.fromEntries(headers.map((key, j) => [key, cells[j]]));
  });
}

export function parseSources(bytes) {
  return Object.fromEntries(Object.keys(sourcePaths).map(id => {
    const text = bytes[id].toString('utf8');
    return [id, id === 'catalogue' ? parseCsv(text) : id === 'canvas' ? parseHistoricalCanvas(text) : id === 'publicCatalog' ? parsePublicCatalog(text) : JSON.parse(text)];
  }));
}

// Parse a narrow, literal historical data grammar. Never execute the supplied HTML/JavaScript.
export function parseHistoricalCanvas(text) {
  const declaration = name => {
    const matches = [...text.matchAll(new RegExp(`const\\s+${name}\\s*=\\s*\\[([\\s\\S]*?)\\];`, 'g'))];
    if (matches.length !== 1) throw new Error(`canvas: expected one ${name} declaration`);
    return matches[0][1].replace(/\/\/[^\n]*/g, '').trim();
  };
  const hero = declaration('HERO_LAYOUT');
  const objectPattern = /\{\s*id:\s*'([^']+)',\s*arch:\s*'([^']+)',\s*tier:\s*'([^']+)',\s*cluster:\s*'([^']+)',\s*x:\s*(-?\d+(?:\.\d+)?),\s*y:\s*(-?\d+(?:\.\d+)?),\s*z:\s*(-?\d+(?:\.\d+)?)\s*\}/g;
  const rooms = [...hero.matchAll(objectPattern)].map(m => ({ id: m[1], arch: m[2], tier: m[3], cluster: m[4], x: Number(m[5]), y: Number(m[6]), z: Number(m[7]) }));
  if (!rooms.length || hero.replace(objectPattern, '').replace(/[\s,]/g, '') !== '') throw new Error('canvas: unsupported HERO_LAYOUT syntax; review parser and coverage');
  const pairs = name => {
    const body = declaration(name); const pair = /\[\s*'([^']+)'\s*,\s*'([^']+)'\s*\]/g;
    const rows = [...body.matchAll(pair)].map(m => [m[1], m[2]]);
    if (!rows.length || body.replace(pair, '').replace(/[\s,]/g, '') !== '') throw new Error(`canvas: unsupported ${name} syntax; review parser and coverage`);
    return rows;
  };
  const firewalls = [...text.matchAll(/^\s*createFirewall\('([^']+)',\s*'([^']+)'\);\s*$/gm)].map(m => [m[1], m[2]]);
  if ([...text.matchAll(/\bcreateFirewall\s*\(/g)].length !== firewalls.length + 1) throw new Error('canvas: unsupported firewall call; every nondeclaration call must be literal');
  const backgroundCalls = [...text.matchAll(/^\s*addBackgroundRooms\((\d+)\);\s*$/gm)];
  if (!backgroundCalls.length || [...text.matchAll(/\baddBackgroundRooms\s*\(/g)].length !== backgroundCalls.length + 1) throw new Error('canvas: unsupported background instance declaration');
  return { rooms, P2P_PAIRS: pairs('P2P_PAIRS'), ECON_PAIRS: pairs('ECON_PAIRS'), firewalls, backgroundInstances: Number(backgroundCalls[0][1]), laterBackgroundIncrements: backgroundCalls.slice(1).map(match => Number(match[1])) };
}

export function validateSourceLock(lock, bytes) {
  if (lock?.format !== 'spawn-world-coverage-source-lock/v1' || !/^[0-9a-f]{40}$/.test(lock.baselineCommit || '')) throw new Error('source-lock: invalid format or baseline');
  if (!Array.isArray(lock.files) || lock.files.length !== Object.keys(sourcePaths).length) throw new Error('source-lock: source inventory differs');
  const seen = new Set();
  for (const source of lock.files) {
    if (seen.has(source.id) || source.path !== sourcePaths[source.id]) throw new Error(`source-lock: duplicate/unknown source or wrong path ${source.id}`);
    seen.add(source.id);
    if (!/^[0-9a-f]{64}$/.test(source.sha256 || '') || !Number.isSafeInteger(source.byteLength) || source.byteLength <= 0) throw new Error(`source-lock: malformed pin ${source.id}`);
    if (!bytes[source.id] || bytes[source.id].length !== source.byteLength || sha256(bytes[source.id]) !== source.sha256) throw new Error(`source-lock: stale source ${source.id}; review source and coverage diff before updating the pin`);
  }
}

export async function loadCoverageInputs(root = repositoryRoot) {
  const base = resolve(root, 'examples/observatory');
  const lock = JSON.parse(await readFile(resolve(base, 'coverage/sources.json'), 'utf8'));
  validateCatalogueInventory((await readdir(resolve(root, 'backrooms/catalogue'), { recursive: true })).filter(path => path.endsWith('.json')));
  // Only fixed in-repository source paths are read; lock contents cannot select another path.
  const bytes = Object.fromEntries(await Promise.all(Object.entries(sourcePaths).map(async ([id, path]) => [id, await readFile(resolve(root, path))])));
  validateSourceLock(lock, bytes);
  const sources = parseSources(bytes);
  await validatePublicCatalogEvidence(sources.catalogReceipt, base);
  if (sha256(bytes.publicCatalog) !== sources.catalogMetadata.source.assetSha256 || bytes.publicCatalog.length !== sources.catalogMetadata.source.assetBytes) throw new Error('public-catalog: metadata bundle pin mismatch');
  validatePublicCatalog(sources.publicCatalog, sources.catalogMetadata, sources.atlas, sources.catalogReceipt);
  validateDiagnosticCoverage(sources.diagnostic);
  for (const path of diagnosticPaths) {
    const pin = sources.diagnostic.inputs.find(input => input.path === path);
    if (sha256(await readFile(resolve(base, path))) !== pin.sha256) throw new Error('diagnostic-coverage: linked conformance input is stale');
  }
  return { lock, bytes, sources };
}

export function validateCatalogueInventory(paths) {
  const actual = [...paths].sort();
  const expected = Object.values(sourcePaths).filter(path => path.startsWith('backrooms/catalogue/')).map(path => path.slice('backrooms/catalogue/'.length)).sort();
  if (actual.length !== expected.length || actual.some((path, i) => path !== expected[i])) throw new Error('source-scope: catalogue JSON inventory changed; register or explicitly reconcile the new source before passing coverage');
}

const unknown = gapId => ({ status: 'unavailable', gapId });
const positiveText = value => typeof value === 'string' && value.trim().length > 0;
function unique(items, key, kind) {
  if (!Array.isArray(items)) throw new Error(`${kind}: missing list`);
  const seen = new Set();
  for (const item of items) {
    if (!positiveText(item[key]) || seen.has(item[key])) throw new Error(`${kind}: missing or duplicate identity ${item[key]}`);
    seen.add(item[key]);
  }
  return seen;
}

const creativePlaces = ['commissioner', 'splice', 'grain', 'clips', 'method-destination'].map(id => `creative:room:${id}`);
const creativeScenarios = ['success', 'receiver-offline', 'use-time-refusal', 'cancelled-obligation', 'corrupted-return', 'lost-response', 'unknown-reconciliation', 'method-import-severed'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const diagnosticPaths = ['web/assets/world.json', 'web/assets/diagram-projection.json', 'fixtures/world-contract-v1/synthetic-initial.json'];
export function validateDiagnosticCoverage(diagnostic) {
  if (diagnostic?.format !== 'observatory-contract-pins/v1' || !Array.isArray(diagnostic.inputs) || !same(diagnostic.inputs.map(i => i.path), diagnosticPaths) || diagnostic.inputs.some(i => !/^[0-9a-f]{64}$/.test(i.sha256)) || !/^[0-9a-f]{64}$/.test(diagnostic.synthetic_canonical_sha256)) throw new Error('diagnostic-coverage: invalid conformance subregister');
}

/** This independent source guard does not execute fixture authoring code. */
export function validateCreativeCoverage(creative, atlas, atlasHash) {
  if (creative?.schema_version !== 'creative-pack/1' || creative.mode !== 'fixture') throw new Error('creative-coverage: wrong fixture schema/mode');
  unique(creative.scenarios, 'variant', 'creative scenario');
  if (!same(creative.scenarios.map(s => s.variant), creativeScenarios)) throw new Error('creative-coverage: dropped, reordered or unexpected scenario');
  const first = creative.scenarios[0];
  for (const scenario of creative.scenarios) {
    if (scenario.mode !== 'fixture' || scenario.snapshot?.mode !== 'fixture' || scenario.source_atlas?.sha256 !== `sha256:${atlasHash}` || scenario.corpus_sha256 !== first.corpus_sha256 || !/^sha256:[0-9a-f]{64}$/.test(scenario.corpus_sha256)) throw new Error('creative-coverage: fixture/source identity drift');
    unique(scenario.place_requirements, 'place_id', 'creative place');
    if (!same(scenario.place_requirements.map(p => p.place_id).sort(), [...creativePlaces].sort()) || !same(scenario.place_requirements, first.place_requirements)) throw new Error('creative-coverage: dropped, reordered or changed purpose-bearing place');
    const entities = scenario.snapshot.entities;
    const rooms = entities.filter(e => e.ref.kind === 'room');
    if (!same(rooms.map(e => e.ref.id).sort(), [...creativePlaces].sort()) || rooms.some(e => e.identity.room_id !== e.ref.id || e.payload.mode !== 'fixture' || e.payload.installed !== false || e.payload.live_registration !== false)) throw new Error('creative-coverage: fixture places cannot be dropped or promoted into installed rooms');
    if (!same(entities.filter(e => e.ref.kind === 'room_blueprint').map(e => e.ref.id), ['SPLICE-01', 'GRAIN-02'])) throw new Error('creative-coverage: blueprint reuse inventory changed');
    for (const id of ['SPLICE-01', 'GRAIN-02']) {
      const original = atlas.rooms.find(r => r.id === id);
      const blueprint = entities.find(e => e.ref.kind === 'room_blueprint' && e.ref.id === id);
      if (!original || !blueprint || !['definition_hash', 'input', 'deliverable', 'acceptance', 'stages'].every(k => same(blueprint.payload[k], original[k])) || scenario.source_atlas.blueprint_definition_hashes[id] !== original.definition_hash) throw new Error(`creative-coverage: altered blueprint copy ${id}`);
      const workflow = entities.find(e => e.ref.kind === 'workflow' && e.ref.id === `creative:workflow:${id}`);
      const stages = original.stages.map(stage => `creative:workflow:${id}:${stage.id}`);
      if (!workflow || !same(workflow.payload.ordered_stage_ids, stages) || workflow.payload.source_definition_hash !== original.definition_hash) throw new Error(`creative-coverage: dropped/reordered stage reference ${id}`);
      for (const [ordinal, stage] of original.stages.entries()) {
        const copied = entities.find(e => e.ref.kind === 'workflow_stage' && e.ref.id === stages[ordinal]);
        if (!copied || copied.payload.position !== ordinal || copied.payload.definition_hash !== original.definition_hash || !['id', 'contributor', 'evidence'].every(k => copied.payload[k] === stage[k]) || !copied.links.some(l => l.role === 'workflow' && l.target.id === workflow.ref.id)) throw new Error(`creative-coverage: missing or altered stage ${id}/${stage.id}`);
      }
    }
    if (entities.filter(e => e.ref.kind === 'workflow').length !== 2 || entities.filter(e => e.ref.kind === 'workflow_stage').length !== 8) throw new Error('creative-coverage: unexpected workflow/stage reuse');
    unique(scenario.events, 'event_id', 'creative event');
    if (!scenario.events.length || scenario.events.length !== scenario.trace.length || scenario.events.some((event, i) => event.sequence !== i + 1 || event.event_id !== scenario.trace[i].event_id)) throw new Error('creative-coverage: event/trace drift');
  }
  return first;
}

/** Independent semantic join; actual GLB payloads are checked by the asset gates. */
export function validateCandidateCoverage(sources, pins) {
  const { atlas, catalogue, assets, catalogMetadata, catalogPlan: plan, blueprintAssets: mapping, candidateCatalog: catalog, kitSocketContract: socketContract } = sources;
  const require = (condition, message) => { if (!condition) throw new Error(`candidate-coverage: ${message}`); };
  const noAuthority = value => value?.installed === false && value?.productionApproved === false;
  require(plan?.format === 'spawn-observatory.catalog-plan/v1' && mapping?.format === 'spawn-observatory.blueprint-assets/v1' && plan.status === 'authored-design-proposal' && mapping.status === 'authored-design-proposal', 'candidate plan/mapping classification drift');
  require(catalog?.format === 'spawn-production-catalog/v1' && catalog.status === 'authored-candidate' && catalog.revision === plan.revision && catalog.revision === mapping.revision, 'candidate catalog classification drift');
  require(catalog.sourceCount === 37 && catalog.derivativeCount === 3 && catalog.completeSourceCohort === true && catalog.units === 'metres', 'candidate cohort or units drift');
  require(same(plan.sourcePins, mapping.sourcePins), 'plan/mapping source pins differ');
  for (const [mappingKey, sourceKey] of [['catalogue', 'catalogue'], ['atlas', 'atlas'], ['metadata', 'catalogMetadata'], ['registry', 'assets']]) {
    const pin = plan.sourcePins.find(row => row.id === mappingKey);
    require(pin?.sha256 === pins[sourceKey].sha256 && pin?.bytes === pins[sourceKey].byteLength, `linked source pin drift ${mappingKey}`);
  }
  const planIds = unique(plan.assets, 'sourceAssetId', 'candidate plan');
  const candidateIds = unique(catalog.assets, 'sourceAssetId', 'candidate delivery');
  unique(catalog.assets, 'assetId', 'candidate asset');
  const derivedParents = {
    derived_GRAIN_02_restoration: 'backroom_01_workshop',
    derived_INT_StageTrack_3Step: 'INT_StageTrack_4Step',
    derived_INT_StageTrack_5Step: 'INT_StageTrack_4Step',
  };
  const expected = [...catalogue.map(row => row.asset_id), ...Object.keys(derivedParents)].sort();
  require(same([...planIds].sort(), expected) && same([...candidateIds].sort(), expected), 'source/derivative candidate inventory differs');
  require(plan.counts.sourceProposals === 37 && plan.counts.authoredDerivatives === 3 && plan.counts.expectedLODOutputs === 120 && plan.counts.totalCandidates === 40, 'separate plan denominators drift');
  require(same(plan.zones, ['memory', 'stewardship', 'work', 'exchange', 'resources']) && same(Object.keys(plan.portRoles), ['IN', 'OUT', 'ECON', 'GOV']), 'five zones and four ports were conflated');
  require(catalog.materialPolicy.canonicalGreen === '#4CFFA9' && catalog.materialPolicy.copperEmissive === false && catalog.materialPolicy.ktx2Qualified === false, 'material/texture acceptance overclaim');
  let lods = 0;
  for (const candidate of catalog.assets) {
    const design = plan.assets.find(row => row.sourceAssetId === candidate.sourceAssetId);
    const parent = derivedParents[candidate.sourceAssetId];
    const original = catalogue.find(row => row.asset_id === (parent || candidate.sourceAssetId));
    require(same(design.sourceRow, original), `original source row changed ${candidate.sourceAssetId}`);
    require(candidate.assetId === `catalog-v1/${candidate.sourceAssetId}` && candidate.assetId === design.candidateAssetId, `candidate identity drift ${candidate.sourceAssetId}`);
    require(noAuthority(design.acceptance) && noAuthority(candidate.acceptance) && candidate.acceptance.status === 'pending-independent-visual-review', `candidate authority overclaim ${candidate.sourceAssetId}`);
    if (parent) {
      require(candidate.derivedFrom === parent && design.derivedFrom === parent && design.kind === 'authored-derivative-candidate' && design.proposalId === null && design.sourceDeliveryStatus === 'not-in-original-source-catalog', `derivative parent/source identity drift ${candidate.sourceAssetId}`);
    } else {
      const proposal = assets.proposedAssets.find(row => row.sourceAssetId === candidate.sourceAssetId);
      require(candidate.derivedFrom === undefined && design.derivedFrom === undefined && design.kind === 'source-catalog-candidate' && design.proposalId === proposal.proposalId && design.sourceDeliveryStatus === proposal.deliveryStatus && design.sourceDeliveryStatus === 'not-supplied', `historical proposal status changed ${candidate.sourceAssetId}`);
    }
    require(same(candidate.lods.map(lod => lod.level), [0, 1, 2]), `missing/reordered LOD ${candidate.sourceAssetId}`);
    for (const lod of candidate.lods) {
      require(lod.path === `${candidate.sourceAssetId}/lod${lod.level}.glb` && design.expectedLODPaths[lod.level] === `web/assets/catalog-v1/${lod.path}`, `LOD path drift ${candidate.sourceAssetId}`);
      require(Number.isSafeInteger(lod.bytes) && lod.bytes > 0 && /^[0-9a-f]{64}$/.test(lod.sha256) && Number.isSafeInteger(lod.triangles) && lod.triangles > 0 && lod.triangles <= lod.triangleBudget && lod.triangleBudget === design.triangleBudgets[`lod${lod.level}`], `LOD digest/measurement/budget drift ${candidate.sourceAssetId}/${lod.level}`);
      require(lod.bounds?.min?.length === 3 && lod.bounds?.max?.length === 3 && lod.bounds.min.every((n, i) => Number.isFinite(n) && Number.isFinite(lod.bounds.max[i]) && n <= lod.bounds.max[i]), `LOD bounds drift ${candidate.sourceAssetId}/${lod.level}`);
      lods++;
    }
  }
  unique(mapping.blueprints, 'blueprintId', 'blueprint asset mapping');
  require(mapping.blueprints.length === atlas.rooms.length && mapping.blueprints.length === 100, 'missing blueprint asset mapping');
  let stages = 0; let requests = 0;
  for (const [index, room] of atlas.rooms.entries()) {
    const row = mapping.blueprints.find(record => record.blueprintId === room.id);
    const metadata = catalogMetadata.blueprints.find(record => record.id === room.id);
    require(row?.id === `blueprint:${room.id}` && row.definitionHash === room.definition_hash && row.sourcePointer === `/rooms/${index}`, `blueprint definition identity drift ${room.id}`);
    require(same(row.source, { districtId: metadata.districtId, topicId: metadata.topicId, capability: metadata.capability, workspaceKind: metadata.workspaceKind, input: room.input, deliverable: room.deliverable, acceptance: room.acceptance, requirements: metadata.requirements }), `blueprint meaning drift ${room.id}`);
    require(noAuthority(row.authority) && row.authority.campusId === null && row.authority.installationId === null && row.authority.ownerId === null && row.authority.nativeActionsEnabled === false, `blueprint installation/approval overclaim ${room.id}`);
    require(candidateIds.has(row.architecture.geometryAssetId) && row.architecture.candidateAssetId === `catalog-v1/${row.architecture.geometryAssetId}` && row.architecture.sourceDistrictChanged === false && positiveText(row.architecture.rationale), `unexplained architecture mapping ${room.id}`);
    if (room.id === 'GRAIN-02') require(row.architecture.geometryAssetId === 'derived_GRAIN_02_restoration', 'GRAIN restoration-specific candidate lost');
    require(positiveText(row.interior.workSurface) && row.interior.requiredFeatures.length > 0 && row.interior.requiredFeatures.every(positiveText), `missing task-specific requirements ${room.id}`);
    require(same(row.interior.zones.map(zone => zone.role), plan.zones) && same(row.ports.map(port => port.role), Object.keys(plan.portRoles)), `zone/port contract drift ${room.id}`);
    const track = ({ 3: 'derived_INT_StageTrack_3Step', 4: 'INT_StageTrack_4Step', 5: 'derived_INT_StageTrack_5Step' })[room.stages.length];
    require(row.interior.orderedStageSlots === room.stages.length && row.interior.candidateTrackSlots === room.stages.length && row.interior.candidateTrackAssetId === track && row.interior.assignedParticipants === false, `truncated/padded stage geometry or participant overclaim ${room.id}`);
    require(row.interior.workflow.length === room.stages.length, `dropped source workflow ${room.id}`);
    for (const [ordinal, stage] of room.stages.entries()) {
      const mapped = row.interior.workflow[ordinal]; const action = metadata.workflow[ordinal];
      const role = metadata.residents.find(record => record.id === action.roleId);
      require(same(mapped, { id: `stage:${room.id}/${stage.id}`, sourceStageId: stage.id, order: ordinal + 1, contributor: stage.contributor, evidence: stage.evidence, roleId: role.id, roleName: role.name, roleKind: role.kind, action: action.action, ...(Object.hasOwn(action, 'manualEvidence') ? { manualEvidence: action.manualEvidence } : {}), ...(Object.hasOwn(action, 'inputStepIds') ? { inputStepIds: copy(action.inputStepIds) } : {}), proposedStationId: `station:${room.id}/${stage.id}`, assignmentStatus: 'unassigned-source-definition' }), `stage/role/action drift ${room.id}/${stage.id}`);
      stages++;
    }
    const required = unique(row.requiredAssets, 'sourceAssetId', `required assets ${room.id}`);
    for (const assetId of [row.architecture.geometryAssetId, track, ...Object.values(plan.portRoles), 'INT_StewardConsole', 'ART_ExchangeBriefCapsule']) require(required.has(assetId), `missing required asset ${room.id}/${assetId}`);
    for (const asset of row.requiredAssets) require(candidateIds.has(asset.sourceAssetId) && asset.candidateAssetId === `catalog-v1/${asset.sourceAssetId}`, `dangling candidate dependency ${room.id}/${asset.sourceAssetId}`);
    require(row.requests.length === room.exchanges.length, `missing directed request ${room.id}`);
    for (const [ordinal, request] of room.exchanges.entries()) {
      const mapped = row.requests[ordinal]; const native = atlas.native_targets.some(record => record.id === request.target);
      require(mapped.id === `request:${room.id}/${ordinal + 1}` && mapped.sourceId === `blueprint:${room.id}` && mapped.targetId === `${native ? 'native' : 'blueprint'}:${request.target}` && mapped.request === request.request, `directed request meaning/order drift ${room.id}/${ordinal + 1}`);
      requests++;
    }
  }
  unique(mapping.nativeReferences, 'id', 'native asset proposal');
  require(mapping.nativeReferences.length === atlas.native_targets.length, 'native proposal inventory drift');
  for (const native of atlas.native_targets) {
    const row = mapping.nativeReferences.find(record => record.id === `native:${native.id}`);
    require(row?.label === native.id && row.roomId === native.room_id && row.availability === 'unverified' && noAuthority(row) && nativeLabels[row.sourceAssetId] === native.id && candidateIds.has(row.sourceAssetId) && row.candidateAssetId === `catalog-v1/${row.sourceAssetId}`, `native label/room_id/authority drift ${native.id}`);
  }
  require(mapping.publicNativeDisplay.count === 11 && mapping.publicNativeDisplay.scope.includes('no model/installation identity join'), 'public display count promoted to identity roster');
  require(lods === 120 && stages === 325 && requests === 101, 'candidate mapping census drift');
  require(socketContract?.format === 'spawn-observatory.kit-socket-contract/v1' && socketContract.revision === catalog.revision && noAuthority(socketContract.authority), 'kit socket contract format/authority drift');
  require(same(socketContract.sourcePins.map(pin => pin.path), ['authoring/catalog_work/kits.py', 'authoring/catalog_work/common.py']), 'kit socket source inventory drift');
  for (const pin of socketContract.sourcePins) require(same(pin, catalog.sourcePins.find(row => row.path === pin.path)), `kit socket source pin drift ${pin.path}`);
  unique(socketContract.assets, 'sourceAssetId', 'kit socket contract');
  const socketAssets = catalogue.filter(row => row.tier === 'Tier1_Kit' && row.asset_id !== 'INT_StageTrack_4Step').map(row => row.asset_id).sort();
  require(same(socketContract.assets.map(row => row.sourceAssetId).sort(), socketAssets), 'kit socket candidate inventory drift');
  let socketDefinitions = 0;
  for (const asset of socketContract.assets) {
    require(asset.rootNode === `Root_${asset.sourceAssetId}` && same(asset.expectedLods, [0, 1, 2]) && positiveText(asset.sourceBuilder), `kit socket root/LOD contract drift ${asset.sourceAssetId}`);
    unique(asset.sockets, 'name', `kit sockets ${asset.sourceAssetId}`);
    for (const socket of asset.sockets) {
      const p = socket.sourcePositionBlender;
      require(socket.name.startsWith('Socket_') && positiveText(socket.semanticRole) && positiveText(socket.sourceStatement) && p.length === 3 && p.every(Number.isFinite), `kit socket semantic frame drift ${asset.sourceAssetId}`);
      require(same(socket.position, [p[0], p[2], -p[1]]) && same(socket.rotation, [0, 0, 0, 1]) && same(socket.scale, [1, 1, 1]), `kit socket coordinate/orientation/scale drift ${asset.sourceAssetId}/${socket.name}`);
      socketDefinitions++;
    }
  }
  require(same(socketContract.counts, { assets: 11, socketDefinitions: 17, lodFiles: 33, socketFramesAcrossLODs: 51 }) && socketDefinitions === 17, 'kit socket census drift');
  return { sourceProposals: 37, authoredDerivatives: 3, candidateModels: candidateIds.size, candidateLODs: lods, blueprintAssetProposals: mapping.blueprints.length, mappedWorkflowStages: stages, mappedDirectedRequests: requests, publicNativeDisplayRecords: mapping.publicNativeDisplay.count, candidateSocketModels: socketContract.assets.length, candidateSocketDefinitions: socketDefinitions, authority: 'authored-candidates-and-design-proposals-only' };
}

export function buildCoverage(sources, lock) {
  const { atlas, platform, assets, catalogue, fixtures, canvas, creative, diagnostic, publicCatalog, catalogMetadata, catalogReceipt, catalogPlan, blueprintAssets, candidateCatalog, kitSocketContract } = sources;
  if (lock.baselineCommit !== assets.baselineSourceCommit) throw new Error('source-lock: baseline commit differs from the preserved master registry');
  const blueprintIds = unique(atlas.rooms, 'id', 'blueprint');
  const nativeIds = unique(atlas.native_targets, 'id', 'native');
  unique(atlas.native_targets, 'room_id', 'native room_id');
  unique(platform.templates, 'seed_id', 'seed');
  unique(assets.proposedAssets, 'proposalId', 'asset proposal');
  unique(assets.proposedAssets, 'sourceAssetId', 'source asset');
  unique(assets.deliveredAssets, 'assetId', 'master');
  unique(catalogue, 'asset_id', 'catalogue');
  unique(fixtures.rooms, 'room_id', 'fixture');
  unique(canvas.rooms, 'id', 'historical room');
  if ([...blueprintIds].some(id => nativeIds.has(id))) throw new Error('source identities: blueprint and native labels overlap; explicit reconciliation required');
  if (assets.proposedAssets.length !== catalogue.length) throw new Error('asset proposal and catalogue inventories differ');
  const pins = Object.fromEntries(lock.files.map(file => [file.id, file]));
  if (pins.publicCatalog.sha256 !== catalogMetadata.source.assetSha256 || pins.publicCatalog.byteLength !== catalogMetadata.source.assetBytes) throw new Error('public-catalog: registered bundle pin mismatch');
  const catalogValidation = validatePublicCatalog(publicCatalog, catalogMetadata, atlas, catalogReceipt);
  const creativeBaseline = validateCreativeCoverage(creative, atlas, pins.atlas.sha256);
  validateDiagnosticCoverage(diagnostic);
  const candidateValidation = validateCandidateCoverage(sources, pins);
  const source = (id, pointer) => ({ id, pointer, sha256: pins[id].sha256 });
  const records = [];
  const add = (coverageId, kind, label, input, pointer, sourceRecord, profileId, extra = {}) => {
    const row = { coverageId, kind, label, source: source(input, pointer), sourceRecord: copy(sourceRecord), profileId, ...extra };
    records.push(row); return row;
  };
  const unresolvedAssets = () => ({ status: 'unmapped', gapId: 'blueprint-asset-mapping', issueId: 843 });
  const proposedBlueprintAssets = id => {
    const mapping = blueprintAssets.blueprints.find(row => row.blueprintId === id);
    return {
      status: 'proposed-candidate-binding', gapId: 'blueprint-asset-mapping', issueId: 843,
      coverageId: `blueprint-asset-proposal:${id}`,
      candidate: `asset-candidate:${mapping.architecture.candidateAssetId}`,
      stageTrack: `asset-candidate:catalog-v1/${mapping.interior.candidateTrackAssetId}`,
      productionApproved: false, installed: false,
    };
  };
  const unresolvedMembership = () => ({ campus: unknown('campus-roster'), district: unknown('live-directory-and-service'), topic: unknown('source-scope') });
  const relations = [];
  const relate = (from, to, type, evidence, ownerIssue = 828) => relations.push({ id: `${type}/${from}/${to}`, from, to, type, evidence, ownerIssue });
  const stats = { blueprints: 0, stages: 0, requests: 0, blueprintTargetRequests: 0, nativeTargetRequests: 0, nativeReferences: 0, platformSeeds: 0, subjectDistricts: 0, displayGroupings: 0, shellFamilies: 0, privateVariants: 0, sharedKits: 0, nativeArtProposals: 0, launchpadTemplates: 0, sourceFixtures: 0, deliveredMasters: 0, historicalRooms: 0, historicalGroups: 0, historicalP2PPairs: 0, historicalEconomicPairs: 0, historicalFirewallPairs: 0, creativeFixturePlaces: 0, creativeFixtureScenarios: 0, creativeFixtureWorkflows: 0, creativeFixtureStageReferences: 0, creativeFixtureEvents: 0, diagnosticSubregisters: 0, workflowsByStageCount: {} };
  Object.assign(stats, { catalogDistricts: 0, catalogDefinitions: 0, proposedAgentRoles: 0, proposedHumanRoles: 0, proposedStageRoleBindings: 0, sourceCandidateModels: 0, derivativeCandidateModels: 0, candidateModels: 0, candidateLODs: 0, blueprintAssetProposals: 0, proposedStageTrackBindings: 0, proposedNativeAssetBindings: 0, publicNativeDisplayRecords: blueprintAssets.publicNativeDisplay.count, candidateSocketModels: candidateValidation.candidateSocketModels, candidateSocketDefinitions: candidateValidation.candidateSocketDefinitions });

  atlas.rooms.forEach((room, i) => {
    const id = `blueprint:${room.id}`;
    if (!/^sha256:[0-9a-f]{64}$/.test(room.definition_hash || '') || !['input', 'deliverable', 'acceptance'].every(field => positiveText(room[field]))) throw new Error(`blueprint: invalid semantic record ${room.id}`);
    unique(room.stages, 'id', `stages ${room.id}`);
    if (!room.stages.length || !Array.isArray(room.exchanges)) throw new Error(`blueprint: invalid workflow ${room.id}`);
    const metadataIndex = catalogMetadata.blueprints.findIndex(record => record.id === room.id);
    const metadata = catalogMetadata.blueprints[metadataIndex];
    add(id, 'blueprint', room.id, 'atlas', `/rooms/${i}`, room, 'blueprint', {
      assetMapping: proposedBlueprintAssets(room.id), membership: {
        campus: unknown('campus-roster'),
        district: { status: 'source-defined-blueprint', coverageId: `catalog-district:${metadata.districtId}`, source: source('catalogMetadata', `/blueprints/${metadataIndex}/districtId`) },
        topic: { status: 'source-defined-blueprint', coverageId: `topic:${metadata.topicId}`, source: source('catalogMetadata', `/blueprints/${metadataIndex}/topicId`) },
      }, catalogDefinition: `catalog-definition:${room.id}`,
      residentBindings: unknown('resident-role-bindings'), availability: unknown('live-directory-and-service'),
    });
    stats.blueprints++;
    stats.workflowsByStageCount[room.stages.length] = (stats.workflowsByStageCount[room.stages.length] || 0) + 1;
    room.stages.forEach((stage, j) => {
      if (!positiveText(stage.contributor) || !positiveText(stage.evidence)) throw new Error(`stage: missing contributor/evidence ${room.id}/${stage.id}`);
      add(`stage:${room.id}/${stage.id}`, 'workflow-stage', `${room.id} / ${stage.id}`, 'atlas', `/rooms/${i}/stages/${j}`, stage, 'stage', {
        ordinal: j, parent: id, dependencies: [id, `blueprint-asset-proposal:${room.id}`, proposedBlueprintAssets(room.id).stageTrack], assetMapping: proposedBlueprintAssets(room.id), proposedRoleBinding: `stage-role:${room.id}/${stage.id}`,
      }); stats.stages++;
    });
    room.exchanges.forEach((request, j) => {
      if (!positiveText(request.request)) throw new Error(`request: missing text ${room.id}/${j}`);
      const target = blueprintIds.has(request.target) ? `blueprint:${request.target}` : nativeIds.has(request.target) ? `native:${request.target}` : null;
      if (!target) throw new Error(`request: dangling target ${room.id} -> ${request.target}`);
      add(`request:${room.id}/${j + 1}`, 'directed-request', `${room.id} → ${request.target}`, 'atlas', `/rooms/${i}/exchanges/${j}`, request, 'request', {
        ordinal: j, from: id, to: target, dependencies: [id, target], evidenceStatus: 'declared-request-only',
      });
      stats.requests++; stats[target.startsWith('native:') ? 'nativeTargetRequests' : 'blueprintTargetRequests']++;
    });
  });
  atlas.native_targets.forEach((record, i) => {
    const binding = blueprintAssets.nativeReferences.find(row => row.id === `native:${record.id}`);
    add(`native:${record.id}`, 'native-directory-reference', record.id, 'atlas', `/native_targets/${i}`, record, 'native', {
      membership: unresolvedMembership(), assetMapping: {
        status: 'proposed-art-for-exact-source-reference', gapId: 'blueprint-asset-mapping', issueId: 843,
        candidate: `asset-candidate:${binding.candidateAssetId}`, installed: false, productionApproved: false,
      }, availability: unknown('live-directory-and-service'),
    }); stats.nativeReferences++;
  });
  platform.templates.forEach((record, i) => {
    const id = `seed:${record.seed_id}`;
    add(id, 'platform-seed', record.name, 'platform', `/templates/${i}`, record, 'seed', {
      policy: copy(platform.policy), policySource: source('platform', '/policy'),
      membership: unresolvedMembership(), assetMapping: unresolvedAssets(), availability: unknown('live-directory-and-service'),
    }); stats.platformSeeds++;
    if (nativeIds.has(record.name)) relate(id, `native:${record.name}`, 'same-label-reference', 'Exact seed name equals the atlas native label; this is not an instance binding.');
  });
  catalogMetadata.districts.forEach((district, i) => {
    const id = `catalog-district:${district.id}`;
    const members = catalogMetadata.blueprints.filter(room => room.districtId === district.id).map(room => `blueprint:${room.id}`);
    add(id, 'catalog-subject-district', district.label, 'catalogMetadata', `/districts/${i}`, district, 'catalog_district', {
      members, dependencies: members, evidenceStatus: 'public-blueprint-classification', campus: unknown('campus-roster'), sharedFacilities: unknown('shared-facility-topology'),
    }); stats.catalogDistricts++;
  });
  catalogMetadata.topics.forEach((topic, i) => {
    const id = `topic:${topic.id}`; const district = `catalog-district:${topic.districtId}`;
    const members = catalogMetadata.blueprints.filter(room => room.topicId === topic.id).map(room => `blueprint:${room.id}`);
    add(id, 'catalog-topic', topic.label, 'catalogMetadata', `/topics/${i}`, topic, 'catalog_topic', {
      district, members, dependencies: [district, ...members], evidenceStatus: 'public-blueprint-classification',
    });
    relate(id, district, 'topic-in-subject-district', 'Exact published blueprint taxonomy. No installed-room or campus-owner relationship is asserted.', 826);
  });
  catalogMetadata.blueprints.forEach((definition, i) => {
    const parent = `blueprint:${definition.id}`; const id = `catalog-definition:${definition.id}`;
    const district = `catalog-district:${definition.districtId}`; const topic = `topic:${definition.topicId}`;
    const definitionHash = atlas.rooms.find(room => room.id === definition.id).definition_hash;
    add(id, 'public-blueprint-definition', definition.id, 'catalogMetadata', `/blueprints/${i}`, definition, 'catalog_definition', {
      parent, definitionHash, district, topic, dependencies: [parent, district, topic], evidenceStatus: 'public-blueprint-definition',
      assetMapping: proposedBlueprintAssets(definition.id), installedParticipants: unknown('resident-role-bindings'), availability: unknown('live-directory-and-service'),
    }); stats.catalogDefinitions++;
    relate(id, parent, 'exact-definition-metadata', 'Every full definition hash and limited atlas field matches the original pinned atlas; this preserves one blueprint identity.', 830);
    relate(parent, district, 'blueprint-subject-membership', 'Exact district ID in the published matching blueprint definition; it establishes subject classification only.', 830);
    relate(parent, topic, 'blueprint-topic-membership', 'Exact topic ID in the published matching blueprint definition; it establishes blueprint topic classification only.', 826);
    definition.residents.forEach((role, j) => {
      const roleId = `proposed-role:${definition.id}/${role.id}`;
      add(roleId, 'proposed-blueprint-role', `${definition.id} / ${role.name}`, 'catalogMetadata', `/blueprints/${i}/residents/${j}`, role, 'proposed_role', {
        parent, definitionHash, dependencies: [id], evidenceStatus: 'proposed-role-definition', installedIdentity: unknown('resident-role-bindings'),
      }); stats[role.kind === 'agent' ? 'proposedAgentRoles' : 'proposedHumanRoles']++;
      relate(roleId, parent, 'proposed-role-for-blueprint', 'Blueprint-scoped proposed contributor definition; no actual person, installed agent, grant or accepted work is identified.', 832);
    });
    definition.workflow.forEach((step, j) => {
      const binding = `stage-role:${definition.id}/${step.id}`;
      const stage = `stage:${definition.id}/${step.id}`; const role = `proposed-role:${definition.id}/${step.roleId}`;
      add(binding, 'proposed-stage-role-binding', `${definition.id} / ${step.id} / ${step.roleId}`, 'catalogMetadata', `/blueprints/${i}/workflow/${j}`, step, 'stage_role_binding', {
        parent, stage, role, ordinal: j, definitionHash, dependencies: [id, stage, role], evidenceStatus: 'proposed-role-binding',
      }); stats.proposedStageRoleBindings++;
      relate(binding, stage, 'proposed-binding-for-stage', 'Exact source stage order/action, with contributor kind and manual evidence matching the existing atlas stage.', 832);
      relate(binding, role, 'proposed-binding-to-role', 'Authored contributor assignment in the blueprint; actual task assignment, work and review require separate evidence.', 832);
    });
  });
  assets.proposedAssets.forEach((asset, i) => {
    const id = `asset-proposal:${asset.sourceAssetId}`;
    const csvIndex = catalogue.findIndex(row => row.asset_id === asset.sourceAssetId);
    if (csvIndex < 0) throw new Error(`catalogue: missing proposal ${asset.sourceAssetId}`);
    let kind; let profileId = 'asset'; let label = asset.sourceAssetId;
    if (asset.tier === 'Tier1_Kit') { kind = 'shared-kit'; profileId = 'shared'; stats.sharedKits++; }
    else if (asset.category === 'ShellFamily') { kind = 'shell-family'; stats.shellFamilies++; }
    else if (asset.category === 'PrivateVariant') { kind = 'private-variant'; stats.privateVariants++; }
    else if (asset.tier === 'Tier3_Native') { kind = 'native-art-proposal'; label = nativeLabels[asset.sourceAssetId]; stats.nativeArtProposals++; }
    else if (asset.tier === 'Tier3_Launchpad') { kind = 'launchpad-template'; profileId = 'launchpad'; label = launchpadLabels[asset.sourceAssetId]; stats.launchpadTemplates++; }
    else throw new Error(`asset: unclassified proposal ${asset.sourceAssetId}; reviewed coverage kind required`);
    if (!label) throw new Error(`asset: unmapped named proposal ${asset.sourceAssetId}`);
    add(id, kind, label, 'assets', `/proposedAssets/${i}`, asset, profileId, {
      catalogueSource: source('catalogue', `/rows/${csvIndex}`), specification: copy(catalogue[csvIndex]),
      assetMapping: { status: 'proposed-not-delivered', proposalId: asset.proposalId, issueId: 843 },
      ...(kind === 'shared-kit' ? { facilityTopology: unknown('shared-facility-topology') } : {}),
      ...(['native-art-proposal', 'launchpad-template'].includes(kind) ? { membership: unresolvedMembership(), availability: unknown('live-directory-and-service') } : {}),
    });
    if (kind === 'shell-family') {
      const districtId = `district:${asset.districtLabel}`;
      if (!districtLabels[asset.districtLabel]) throw new Error(`district: unclassified subject ${asset.districtLabel}`);
      add(districtId, 'subject-district', districtLabels[asset.districtLabel], 'assets', `/proposedAssets/${i}/districtLabel`, asset.districtLabel, 'district', {
        proposedFamily: id, dependencies: [id], membership: { status: 'visual-family-proposal-only', gapId: 'blueprint-asset-mapping', members: null },
        campus: unknown('campus-roster'), sharedFacilities: unknown('shared-facility-topology'),
      }); stats.subjectDistricts++;
      relate(districtId, id, 'proposed-visual-family', 'Source asset districtLabel describes a shell proposal, not authoritative blueprint membership.');
      const catalogDistrict = catalogMetadata.districts.find(district => district.label === districtLabels[asset.districtLabel]);
      if (!catalogDistrict) throw new Error(`public-catalog: unmatched art subject label ${asset.districtLabel}`);
      relate(`catalog-district:${catalogDistrict.id}`, districtId, 'same-subject-label', 'Exact subject label agrees across sources. Catalog identity and art-family proposal remain separate; this does not approve production geometry.', 826);
    }
    if (kind === 'native-art-proposal' && nativeIds.has(label)) relate(id, `native:${label}`, 'same-label-reference', 'Explicit pack proposal label matches the atlas target label; no installed geometry or identity binding is asserted.');
  });
  candidateCatalog.assets.forEach((candidate, i) => {
    const id = `asset-candidate:${candidate.assetId}`;
    const planIndex = catalogPlan.assets.findIndex(row => row.sourceAssetId === candidate.sourceAssetId);
    const design = catalogPlan.assets[planIndex];
    const socketIndex = kitSocketContract.assets.findIndex(row => row.sourceAssetId === candidate.sourceAssetId);
    const dependency = candidate.derivedFrom ? `asset-candidate:catalog-v1/${candidate.derivedFrom}` : `asset-proposal:${candidate.sourceAssetId}`;
    add(id, 'authored-asset-candidate', candidate.sourceAssetId, 'candidateCatalog', `/assets/${i}`, candidate, 'candidate_asset', {
      planSource: source('catalogPlan', `/assets/${planIndex}`), designPlan: copy(design),
      cohort: candidate.derivedFrom ? 'explicit-authored-derivative' : 'original-37-source-cohort',
      dependencies: [dependency], evidenceStatus: 'authored-candidate-delivery-manifest',
      deliveryStatus: 'three-lod-files-in-content-addressed-manifest',
      acceptance: copy(candidate.acceptance), campus: unknown('campus-roster'),
      validationGuards: ['scripts/check-catalog-assets.mjs', 'scripts/check-catalog-mapping.mjs'],
      ...(socketIndex >= 0 ? { socketContract: {
        source: source('kitSocketContract', `/assets/${socketIndex}`), expectedFrames: copy(kitSocketContract.assets[socketIndex]),
        status: 'source-derived-root-local-interface-requirements', guard: 'scripts/check-catalog-assets.mjs', issueId: 843,
        evidenceLimit: 'The guard compares all three actual GLB LODs to these independent expected frames; attachment geometry does not confer authority.',
      } } : {}),
    });
    stats.candidateModels++; stats[candidate.derivedFrom ? 'derivativeCandidateModels' : 'sourceCandidateModels']++;
    relate(id, dependency, candidate.derivedFrom ? 'explicit-candidate-derivation' : 'candidate-for-source-proposal', candidate.derivedFrom ? 'Explicit authored derivative with its own identity, footprint and budgets. The original parent proposal remains unchanged.' : 'New authored model candidate joins the exact original CSV/proposal identity; historical not-supplied status and visual acceptance remain independent.', 843);
    candidate.lods.forEach((lod, j) => {
      const lodId = `asset-lod:${candidate.assetId}/${lod.level}`;
      add(lodId, 'candidate-lod-delivery', `${candidate.sourceAssetId} / LOD${lod.level}`, 'candidateCatalog', `/assets/${i}/lods/${j}`, lod, 'candidate_lod', {
        parent: id, ordinal: lod.level, dependencies: [id], evidenceStatus: 'candidate-lod-delivery-manifest',
        artifactPath: `web/assets/catalog-v1/${lod.path}`, acceptance: { productionApproved: false, installed: false },
      }); stats.candidateLODs++;
      relate(lodId, id, 'lod-of-authored-candidate', 'Exact candidate/LOD identity, file digest and decoded geometry measurement retained in the export manifest; approval is separate.', 843);
    });
  });
  blueprintAssets.blueprints.forEach((mapping, i) => {
    const id = `blueprint-asset-proposal:${mapping.blueprintId}`;
    const parent = `blueprint:${mapping.blueprintId}`;
    const candidates = mapping.requiredAssets.map(asset => `asset-candidate:${asset.candidateAssetId}`);
    const stageIds = mapping.interior.workflow.map(stage => stage.id);
    const requestIds = mapping.requests.map(request => request.id);
    const track = `asset-candidate:catalog-v1/${mapping.interior.candidateTrackAssetId}`;
    add(id, 'proposed-blueprint-asset-binding', mapping.blueprintId, 'blueprintAssets', `/blueprints/${i}`, mapping, 'blueprint_asset_proposal', {
      parent, definitionHash: mapping.definitionHash, dependencies: [parent, ...candidates, ...stageIds, ...requestIds],
      evidenceStatus: 'authored-blueprint-asset-proposal', candidate: `asset-candidate:${mapping.architecture.candidateAssetId}`,
      stageTrack: track, stageSlots: mapping.interior.candidateTrackSlots,
      authority: copy(mapping.authority), assetMapping: { status: 'proposed-candidate-binding', gapId: 'blueprint-asset-mapping', issueId: 843 },
    }); stats.blueprintAssetProposals++;
    relate(id, parent, 'proposed-assets-for-blueprint', 'Authored task-space proposal tied to this exact definition hash, source meaning, workflow and directed requests; source district and topic stay unchanged.', 843);
    for (const candidate of candidates) relate(id, candidate, 'requires-candidate-asset', 'Explicit proposed geometry, port, steward, artifact or stage-track dependency. Delivery does not prove blueprint-specific placement, interaction or production acceptance.', 843);
    for (const stage of stageIds) {
      relate(stage, track, 'proposed-stage-track-slot', 'The proposed physical track has the exact source workflow length; stage order, evidence and contributor remain independent of five zones and four port roles.', 849);
      stats.proposedStageTrackBindings++;
    }
  });
  for (const binding of blueprintAssets.nativeReferences) {
    relate(`asset-candidate:${binding.candidateAssetId}`, binding.id, 'proposed-art-for-native-reference', `Exact source label and room_id ${binding.roomId} retained. This is a design proposal; current installation, availability and accepted geometry are unverified.`, 843);
    stats.proposedNativeAssetBindings++;
  }
  fixtures.rooms.forEach((record, i) => {
    const id = `fixture:${record.room_id}`;
    const familyId = `asset-proposal:${record.shell_archetype}`;
    if (!records.some(row => row.coverageId === familyId)) throw new Error(`fixture: unknown shell ${record.shell_archetype}`);
    add(id, 'source-fixture', record.room_id, 'fixtures', `/rooms/${i}`, record, 'fixture', {
      dependencies: [familyId], proposedFamily: familyId,
      assetMapping: { status: 'source-lod-paths-not-supplied', lods: copy(record.lods), issueId: 843 },
      campus: unknown('campus-roster'), availability: { status: 'fixture-only', issueId: 842 },
    }); stats.sourceFixtures++;
    relate(id, familyId, 'fixture-uses-proposed-family', 'Exact supplied shell_archetype; this does not assign the blueprint district or a production asset.');
    const target = blueprintIds.has(record.room_id) ? `blueprint:${record.room_id}` : nativeIds.has(record.room_id) ? `native:${record.room_id}` : null;
    if (target) relate(id, target, 'same-label-reference', 'Exact fixture label matches a source label; fixture state and direction do not overwrite the source definition.');
  });
  assets.deliveredAssets.forEach((record, i) => {
    const id = `master:${record.assetId}`;
    add(id, 'delivered-architectural-master', record.architecturalLabel, 'assets', `/deliveredAssets/${i}`, record, 'master', {
      assetMapping: { status: 'bundled-illustrative', assetId: record.assetId, issueId: 843 },
      availability: { status: 'illustration-only', issueId: 845 },
    }); stats.deliveredMasters++;
    // This one relationship is explicitly reviewed; no general case-folding identity rule exists.
    if (record.assetId === 'observatory-master/splice-01' && blueprintIds.has('SPLICE-01')) relate(id, 'blueprint:SPLICE-01', 'architectural-label-reference', 'The existing architectural label evokes SPLICE-01; production fit, purpose and asset binding remain unresolved.');
  });
  for (const label of ['central_native', 'launchpad']) {
    const members = assets.proposedAssets.map((asset, i) => ({ asset, i })).filter(({ asset }) => asset.districtLabel === label);
    if (!members.length) throw new Error(`display grouping: missing ${label}`);
    add(`display-group:${label}`, 'proposed-display-group', label === 'central_native' ? 'Central Native District' : 'Launchpad', 'assets', `/proposedAssets/${members[0].i}/districtLabel`, label, 'district', {
      proposedMembers: members.map(({ asset }) => `asset-proposal:${asset.sourceAssetId}`),
      dependencies: members.map(({ asset }) => `asset-proposal:${asset.sourceAssetId}`),
      membership: { status: 'proposal-only', gapId: 'display-groupings' }, campus: unknown('campus-roster'),
    }); stats.displayGroupings++;
  }
  const historicIds = new Set(canvas.rooms.map(room => room.id));
  for (const cluster of new Set(canvas.rooms.map(room => room.cluster))) {
    const members = canvas.rooms.filter(room => room.cluster === cluster).map(room => `historical-room:${room.id}`);
    add(`historical-group:${cluster}`, 'historical-demo-group', cluster, 'canvas', '/HERO_LAYOUT', canvas.rooms.filter(room => room.cluster === cluster), 'historical', {
      members, dependencies: members, campus: { status: 'demonstration-only', issueId: 826 },
    }); stats.historicalGroups++;
  }
  canvas.rooms.forEach((record, i) => {
    const id = `historical-room:${record.id}`;
    add(id, 'historical-demo-room', record.id, 'canvas', `/HERO_LAYOUT/${i}`, record, 'historical', {
      group: `historical-group:${record.cluster}`, dependencies: [`historical-group:${record.cluster}`],
      assetMapping: { status: 'historical-procedural-illustration', issueId: 843 },
      availability: { status: 'demonstration-only', issueId: 826 },
    }); stats.historicalRooms++;
    const target = blueprintIds.has(record.id) ? `blueprint:${record.id}` : nativeIds.has(record.id) ? `native:${record.id}` : null;
    if (target) relate(id, target, 'same-label-reference', 'Historical demonstration label only; source identities, state and effects remain separate.');
  });
  for (const [key, kind, counter] of [['P2P_PAIRS', 'historical-demo-p2p', 'historicalP2PPairs'], ['ECON_PAIRS', 'historical-demo-economic-line', 'historicalEconomicPairs'], ['firewalls', 'historical-demo-firewall', 'historicalFirewallPairs']]) {
    canvas[key].forEach((pair, i) => {
      if (!pair.every(id => historicIds.has(id))) throw new Error(`canvas: dangling ${key} endpoint ${pair}`);
      add(`historical-edge:${key}/${i + 1}`, kind, `${pair[0]} → ${pair[1]}`, 'canvas', `/${key}/${i}`, pair, 'historical', {
        ordinal: i, from: `historical-room:${pair[0]}`, to: `historical-room:${pair[1]}`,
        dependencies: pair.map(id => `historical-room:${id}`), evidenceStatus: 'demonstration-only',
      }); stats[counter]++;
    });
  }
  creativeBaseline.place_requirements.forEach((place, index) => {
    const room = creativeBaseline.snapshot.entities.find(e => e.ref.kind === 'room' && e.ref.id === place.place_id);
    const id = `creative-place:${place.place_id}`;
    add(id, 'creative-fixture-place', room.label, 'creative', `/scenarios/0/place_requirements/${index}`, place, 'creative', {
      logicalRoomRef: copy(room.ref), evidenceStatus: 'synthetic-fixture-only', assetMapping: unresolvedAssets(),
      membership: unresolvedMembership(), availability: { status: 'fixture-only', issueId: 842 },
      dependencies: place.blueprint_id ? [`blueprint:${place.blueprint_id}`] : [],
    }); stats.creativeFixturePlaces++;
    if (place.blueprint_id) relate(id, `blueprint:${place.blueprint_id}`, 'creative-fixture-blueprint-reference', 'Explicit synthetic fixture instance copies this exact blueprint definition; no native installation or asset binding is inferred.');
  });
  for (const blueprintId of ['SPLICE-01', 'GRAIN-02']) {
    const workflowIndex = creativeBaseline.snapshot.entities.findIndex(e => e.ref.kind === 'workflow' && e.ref.id === `creative:workflow:${blueprintId}`);
    const workflow = creativeBaseline.snapshot.entities[workflowIndex];
    const id = `creative-workflow:${blueprintId}`;
    add(id, 'creative-fixture-workflow', `${blueprintId} fixture workflow`, 'creative', `/scenarios/0/snapshot/entities/${workflowIndex}`, workflow, 'creative', {
      dependencies: [`blueprint:${blueprintId}`], evidenceStatus: 'synthetic-fixture-only',
    }); stats.creativeFixtureWorkflows++;
    relate(id, `blueprint:${blueprintId}`, 'creative-fixture-blueprint-reference', 'Exact definition hash and complete ordered stage reuse; synthetic execution observations do not qualify native workflow stages.');
    const original = atlas.rooms.find(r => r.id === blueprintId);
    original.stages.forEach((stage, ordinal) => {
      const index = creativeBaseline.snapshot.entities.findIndex(e => e.ref.kind === 'workflow_stage' && e.ref.id === workflow.payload.ordered_stage_ids[ordinal]);
      const reused = creativeBaseline.snapshot.entities[index]; const stageId = `creative-stage:${blueprintId}/${stage.id}`;
      add(stageId, 'creative-fixture-stage-reference', `${blueprintId} / ${stage.id} fixture reuse`, 'creative', `/scenarios/0/snapshot/entities/${index}`, reused, 'creative', {
        ordinal, parent: id, dependencies: [id, `stage:${blueprintId}/${stage.id}`], evidenceStatus: 'synthetic-fixture-only',
      }); stats.creativeFixtureStageReferences++;
      relate(stageId, `stage:${blueprintId}/${stage.id}`, 'creative-fixture-stage-reference', 'Exact source stage identity, order, contributor and evidence kind preserved in every creative timeline.');
    });
  }
  const creativeDependencies = records.filter(r => ['creative-fixture-place', 'creative-fixture-workflow', 'creative-fixture-stage-reference'].includes(r.kind)).map(r => r.coverageId);
  creative.scenarios.forEach((scenario, index) => {
    add(`creative-scenario:${scenario.variant}`, 'creative-fixture-scenario', scenario.variant, 'creative', `/scenarios/${index}`, {
      variant: scenario.variant, mode: scenario.mode, snapshot_id: scenario.snapshot.snapshot_id,
      source_atlas: copy(scenario.source_atlas), corpus_sha256: scenario.corpus_sha256,
      placeIds: scenario.place_requirements.map(p => p.place_id),
      eventRecords: scenario.events.map((event, i) => ({ event_id: event.event_id, sequence: event.sequence, occurred_at: event.occurred_at, recorded_at: event.recorded_at, sha256: sha256(Buffer.from(JSON.stringify(event))), trace: copy(scenario.trace[i]) })),
      expected: copy(scenario.expected),
    }, 'creative', { dependencies: creativeDependencies, evidenceStatus: 'synthetic-fixture-only' });
    stats.creativeFixtureScenarios++; stats.creativeFixtureEvents += scenario.events.length;
  });
  add('diagnostic:world-contract-v1', 'contract-conformance-input', 'World-contract diagnostic fixtures', 'diagnostic', '/', diagnostic, 'diagnostic', {
    evidenceStatus: 'diagnostic-conformance-only', excludedFromWorldPlaceCensus: true,
    exclusionReason: 'Synthetic room:a, room:b and blueprint:shared exercise contract identity boundaries. They are diagnostic inputs, not planned campuses, Backrooms or installed services.',
    guard: { path: 'scripts/check-world-contract.mjs', issueId: 828 },
  }); stats.diagnosticSubregisters++;
  unique(records, 'coverageId', 'coverage');
  unique(relations, 'id', 'relation');
  return {
    format: 'spawn-world-coverage/v1', baselineCommit: lock.baselineCommit,
    scope: 'Read-only source coverage and implementation ownership; no installed census, live effects or production completion.',
    sourceLock: 'coverage/sources.json', issueCatalog: copy(issueCatalog), profiles: copy(profiles), gaps: copy(gaps),
    commonConformance: {
      lenses: ['World', 'Work', 'Economy', 'Methods', 'Evidence'],
      navigationScales: ['world', 'neighborhood', 'room', 'artifact'],
      interiorZones: ['memory spine', 'stewardship station', 'domain work area', 'exchange frame', 'resource foundation'],
      independentStates: ['ownership', 'disclosure', 'lifecycle', 'connectivity', 'freshness', 'authority'],
      acceptance: 'Each applicable room preserves distinct purpose/input/deliverable, exact ordered workflow, artifact evidence, human decisions, accessible fallback, permitted exchange, recovery and retained composed evidence. A common profile is required work, not a passed test.',
      ownerIssues: [828, 829, 832, 847, 849, 851, 852, 853, 857, 859, 861, 864],
    },
    sourceMetadata: {
      atlasVersion: atlas.version,
      platform: { schemaVersion: platform.schema_version, catalogueId: platform.catalogue_id, catalogueVersion: platform.catalogue_version, source: copy(platform.source), policy: copy(platform.policy) },
      import: { sourceName: sources.import.sourceName, sourceArchive: copy(sources.import.sourceArchive), importedEntryCount: sources.import.importedEntryCount },
      fixtures: { sliceName: fixtures.slice_name, schemaVersion: fixtures.schema_version, proposedBackgroundInstanceCount: fixtures.background_instanced_rooms, backgroundCountMeaning: 'Load proposal, not distinct interactive rooms or a measured performance result.' },
      assets: { format: assets.format, coordinateConvention: copy(assets.coordinateConvention), modelDelivery: copy(assets.modelDelivery) },
      historicalCanvas: { parsedDeclarations: ['HERO_LAYOUT', 'P2P_PAIRS', 'ECON_PAIRS', 'literal createFirewall calls'], executed: false, proposedBackgroundInstanceCount: canvas.backgroundInstances, laterBackgroundIncrements: copy(canvas.laterBackgroundIncrements), backgroundCountMeaning: 'Decorative demonstration instances, excluded from named-room and live-interactive-room counts.' },
      creativeFixture: { format: creative.schema_version, mode: creative.mode, corpusSha256: creativeBaseline.corpus_sha256, guard: 'scripts/check-creative-fixture.mjs', ownerIssue: 842, meaning: 'Purpose-bearing synthetic places, scenarios and blueprint-stage reuse. No installed room, campus or production asset binding is asserted.' },
      diagnosticConformance: { format: diagnostic.format, guard: 'scripts/check-world-contract.mjs', ownerIssue: 828, excludedFromWorldPlaceCensus: true, reason: 'Contract test identities are diagnostic-only; adversarial unit-test entities are not product roster requirements.' },
      publicCatalog: { source: copy(catalogMetadata.source), admissionReceipt: 'coverage/sources/public-catalog/source-receipt.json', guard: 'scripts/extract-public-catalog.mjs', validation: catalogValidation, ownerIssues: [826, 830, 832, 868], meaning: 'Public blueprint definitions and subject classification; named campus owners, installed residents and current service authority remain unestablished.' },
      candidateProduction: {
        revision: candidateCatalog.revision, status: candidateCatalog.status, sourceIds: ['catalogPlan', 'blueprintAssets', 'candidateCatalog', 'kitSocketContract'],
        guards: ['scripts/check-catalog-assets.mjs', 'scripts/check-catalog-mapping.mjs'], validation: candidateValidation,
        materialPolicy: copy(candidateCatalog.materialPolicy), sourceReferenceGaps: copy(catalogPlan.referenceGaps), promptOnlyFamilies: copy(catalogPlan.promptOnlyFamilies),
        publicNativeDisplay: copy(blueprintAssets.publicNativeDisplay), ownerIssues: [810, 841, 843, 845, 849, 868],
        kitSockets: { format: kitSocketContract.format, counts: copy(kitSocketContract.counts), coordinateSpace: kitSocketContract.derivation.targetCoordinates, guard: 'scripts/check-catalog-assets.mjs', authority: copy(kitSocketContract.authority) },
        meaning: 'Authored candidate exports and per-blueprint design proposals. Original four masters, 37 historical source proposals, five fixtures, eight native references and eleven public native display records remain distinct. Production approval, installations and task-specific runtime acceptance remain pending.',
      },
    },
    denominators: {
      ...stats, namedCampuses: { status: 'unknown', gapId: 'campus-roster', count: null },
      namedSharedFacilities: { status: 'unknown', gapId: 'shared-facility-topology', count: null },
      topics: { status: 'source-defined-blueprint-taxonomy', count: catalogMetadata.topics.length, sourceId: 'catalogMetadata', scope: 'public-blueprint-definitions' },
      installedRooms: { status: 'unknown', gapId: 'live-directory-and-service', count: null },
      interpretation: 'Cohorts overlap by explicit relation; never sum them into a total room count. Registered-source completeness is not intended-world completion.',
    },
    records, relations,
  };
}

const cell = value => String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const issueLink = id => `[#${id}](https://github.com/Spawn-Backrooms/spawn/issues/${id})`;
export function renderCoverageMarkdown(register) {
  const d = register.denominators;
  const lines = [
    '# SPAWN world coverage register', '',
    'This generated register preserves every record in the pinned source set and links each to implementation requirements, assets, dependencies and owning GitHub issues. It is a traceability foundation, not a declaration that the world or any live service is complete.', '',
    `Programme ${issueLink(818)} · coverage ${issueLink(868)} · source decisions ${issueLink(826)}.`, '',
    'Machine-readable register: [world-coverage.json](coverage/world-coverage.json). Reviewed pins: [sources.json](coverage/sources.json). Run `npm run check:coverage` from this example. Regenerate after a reviewed source/contract change with `node coverage/generate-world-coverage.mjs --write`; this command never refreshes source pins.', '',
    '## Denominators and identity boundaries', '',
    '| Cohort | Count | Meaning |', '| --- | ---: | --- |',
    `| Atlas blueprints | ${d.blueprints} | Exact source definitions, input, deliverable and acceptance |`,
    `| Ordered workflow stages | ${d.stages} | ${Object.entries(d.workflowsByStageCount).map(([n, count]) => `${count} workflows with ${n} stages`).join('; ')} |`,
    `| Directed requests | ${d.requests} | ${d.blueprintTargetRequests} target blueprints; ${d.nativeTargetRequests} target native references |`,
    `| Native directory references | ${d.nativeReferences} | Exact label **and** room_id; availability unverified |`,
    `| Platform seeds | ${d.platformSeeds} | Full editable definitions; idle/private/no automatic runs preserved |`,
    `| Public catalog subject districts / topics | ${d.catalogDistricts} / ${d.topics.count} | Exact public blueprint classification; complete assignments for all ${d.catalogDefinitions} definitions |`,
    `| Proposed agent / human roles | ${d.proposedAgentRoles} / ${d.proposedHumanRoles} | Blueprint-scoped definitions, not actual installed participants |`,
    `| Proposed stage-to-role bindings | ${d.proposedStageRoleBindings} | Exact stage order, contributor role and action text; no execution claim |`,
    `| Subject districts / shell families | ${d.subjectDistricts} / ${d.shellFamilies} | Editorial subjects and visual proposals, not campus owners |`,
    `| Additional display groupings | ${d.displayGroupings} | Central Native District and launchpad proposals, not campuses |`,
    `| Shared kits / private variants | ${d.sharedKits} / ${d.privateVariants} | Separate asset cohorts; no shared-facility topology inferred |`,
    `| Native art proposals / launchpad templates | ${d.nativeArtProposals} / ${d.launchpadTemplates} | Labels do not prove installation or institutional affiliation |`,
    `| Source fixtures / delivered masters | ${d.sourceFixtures} / ${d.deliveredMasters} | Fixture inputs and illustrative bundled geometry remain distinct |`,
    `| New authored candidate models | ${d.candidateModels} | ${d.sourceCandidateModels} exact original source proposals plus ${d.derivativeCandidateModels} explicit derivatives; no production approval or installation claim |`,
    `| Candidate LOD deliveries | ${d.candidateLODs} | Every LOD0/1/2 path, byte count, digest and geometry measurement is retained; separate asset gates validate actual bytes |`,
    `| Socket-bearing kit models / socket definitions | ${d.candidateSocketModels} / ${d.candidateSocketDefinitions} | Independently source-derived root-local frames, compared against all 51 socket instances across 33 GLBs; no effect or installation authority |`,
    `| Proposed blueprint asset bindings | ${d.blueprintAssetProposals} | Per-definition task-space choices, required assets, exact workflows and remaining adaptation work |`,
    `| Proposed stage-track / native-art bindings | ${d.proposedStageTrackBindings} / ${d.proposedNativeAssetBindings} | Variable 3/4/5-slot tracks and exact-label native art proposals; no runtime or installed identity assertion |`,
    `| Public native display records | ${d.publicNativeDisplayRecords} | Retained public display count only; separate from eight atlas references and eleven art proposals |`,
    `| Historical demo rooms / groups | ${d.historicalRooms} / ${d.historicalGroups} | Pinned earlier canvas illustration; no actual private topology inferred |`,
    `| Historical P2P / economic / firewall lines | ${d.historicalP2PPairs} / ${d.historicalEconomicPairs} / ${d.historicalFirewallPairs} | Demonstrations, separate from the 101 atlas requests and all actual effects |`,
    `| Creative fixture places / scenarios | ${d.creativeFixturePlaces} / ${d.creativeFixtureScenarios} | Synthetic purpose-bearing places and complete scenario variants; no installed-room claim |`,
    `| Creative workflow / stage references / events | ${d.creativeFixtureWorkflows} / ${d.creativeFixtureStageReferences} / ${d.creativeFixtureEvents} | Exact copied GRAIN/SPLICE workflows and declared canonical fixture events; not additional atlas stages or native exchanges |`,
    `| Diagnostic conformance subregisters | ${d.diagnosticSubregisters} | Explicitly excluded from the world-place census; checked under #828 |`,
    '| Named campuses / named shared facilities / installed rooms | Unknown | Open source gaps; unknown is not zero |', '',
    '**Do not add these overlapping cohorts into a total room count.** Same-label relations preserve separate identities. In particular, GRAIN restoration, the SPLICE fixture and master, a native CLIPS reference, and private/cold state are not interchangeable. The atlas does not provide a separate purpose field: this register preserves the input, deliverable and acceptance it actually exports.', '',
    'Five architectural zones do not cap workflow length. All three-, four- and five-stage workflows retain order, contributor and evidence. The five lenses, four navigation scales, six independent state dimensions, accessible fallback and retained acceptance evidence are required through the common profiles; their presence in this file is not a passed qualification.', '',
    '## Gap status and scoped resolutions', '',
    `${register.gaps.filter(gap => gap.status !== 'resolved-blueprint-scope').length} gaps remain open. Two source gaps are resolved only for public blueprint classification. Their retained rows explain the boundary; implementation issues remain open until their own acceptance is demonstrated.`, '',
    '| Gap | Owner / dependencies | Effect on readiness |', '| --- | --- | --- |',
    ...register.gaps.map(gap => `| ${cell(gap.id)} (${gap.status}): ${cell(gap.description)} | ${[gap.ownerIssue, ...gap.dependencies].map(issueLink).join(', ')} | ${cell(gap.effect)} |`), '',
    '## Implementation profiles', '',
    'Each row names one profile. Its owner and dependencies are the implementation/evidence responsibility for that row, including each individual stage and request. Specific source requirements are retained in the row’s full `sourceRecord`; stage and request rows also name their parent/endpoint dependencies.', '',
    '| Profile | Owner / dependencies | Required behavior |', '| --- | --- | --- |',
    ...Object.entries(register.profiles).map(([id, p]) => `| ${id} | ${[p.ownerIssue, ...p.dependencies].map(issueLink).join(', ')} | ${p.requirements.map(cell).join(' ')} |`), '',
    '## Public catalog taxonomy and proposed contributors', '',
    'The [retained public catalog source](coverage/sources/public-catalog/README.md) supplies ten subject districts, 31 topics and complete blueprint classifications. All 100 full-definition hashes match the existing atlas. The data-only parser never executes the public bundle. Declared capabilities, role instructions and workflow actions remain proposed blueprint requirements; installed identities and current authority require separate evidence.', '',
    '| Coverage ID | Kind / label | Exact blueprint membership | Owner |', '| --- | --- | --- | --- |',
    ...register.records.filter(r => ['catalog-subject-district', 'catalog-topic'].includes(r.kind)).map(r => `| ${cell(r.coverageId)} | ${r.kind}: ${cell(r.label)} | ${cell(r.members.join(', '))} | ${issueLink(register.profiles[r.profileId].ownerIssue)} |`), '',
    '| Proposed role ID | Blueprint-scoped name / kind | Declared native role | Owner |', '| --- | --- | --- | --- |',
    ...register.records.filter(r => r.kind === 'proposed-blueprint-role').map(r => `| ${cell(r.coverageId)} | ${cell(r.sourceRecord.name)} / ${cell(r.sourceRecord.kind)} | ${cell(r.sourceRecord.nativeRole || 'Not declared')} | ${issueLink(832)} |`), '',
    '| Stage binding | Proposed role | Exact authored action | Owner |', '| --- | --- | --- | --- |',
    ...register.records.filter(r => r.kind === 'proposed-stage-role-binding').map(r => `| ${cell(r.stage)} | ${cell(r.role)} | ${cell(r.sourceRecord.action)} | ${issueLink(832)} |`), '',
    '## Subject districts and shared assets', '',
    '| Coverage ID | Kind / label | Required asset or mapping | Profile / owner |', '| --- | --- | --- | --- |',
    ...register.records.filter(r => ['subject-district', 'proposed-display-group', 'shared-kit', 'shell-family', 'private-variant'].includes(r.kind)).map(r => `| ${cell(r.coverageId)} | ${r.kind}: ${cell(r.label)} | ${cell(r.proposedFamily || r.assetMapping?.proposalId || 'Source-backed membership unavailable')} | ${r.profileId} / ${issueLink(register.profiles[r.profileId].ownerIssue)} |`), '',
    '## Native references, seeds, proposals, launchpads, fixtures and masters', '',
    'Native references preserve room_id below. Seed purposes/roles/capabilities and fixture semantics remain complete in the JSON. A source fixture’s district does not assign authoritative blueprint membership. A bundled master does not satisfy a proposed LOD path.', '',
    '| Coverage ID | Kind / label | Source identity or asset state | Profile / owner |', '| --- | --- | --- | --- |',
    ...register.records.filter(r => ['native-directory-reference', 'platform-seed', 'native-art-proposal', 'launchpad-template', 'source-fixture', 'delivered-architectural-master'].includes(r.kind)).map(r => `| ${cell(r.coverageId)} | ${r.kind}: ${cell(r.label)} | ${cell(r.sourceRecord.room_id || r.sourceRecord.seed_id || r.assetMapping?.status)} | ${r.profileId} / ${issueLink(register.profiles[r.profileId].ownerIssue)} |`), '',
    '## Authored candidate models and explicit derivatives', '',
    'The [production plan](authoring/catalog-plan.v1.json), [per-blueprint asset proposals](authoring/blueprint-assets.v1.json) and [actual export manifest](web/assets/catalog-v1/catalog.json) are separately pinned. The 37 original source records remain historically not-supplied; their new candidate deliveries live in a different cohort. GRAIN restoration and the three- and five-slot tracks are explicit new derivatives, preserving the original 37-row catalog. Every candidate has LOD0/1/2 file evidence. These records do not claim production approval, current installation, complete blueprint-specific interiors or renderer acceptance.', '',
    'The three missing reference sheets and five prompt-only families now have authored concept candidates. Their historical reference gaps and visual approval work remain visible in the plan and register. ECHO/CHAR reference ambiguity remains explicit. Material-factor geometry does not establish trim/atlas or KTX2 qualification.', '',
    '| Candidate | Source cohort / parent | LOD0 / LOD1 / LOD2 triangles | Approval | Owner |', '| --- | --- | --- | --- | --- |',
    ...register.records.filter(r => r.kind === 'authored-asset-candidate').map(r => `| ${cell(r.coverageId)} | ${cell(r.cohort)} / ${cell(r.sourceRecord.derivedFrom || r.designPlan.proposalId)} | ${r.sourceRecord.lods.map(lod => `${lod.triangles}/${lod.triangleBudget}`).join(' · ')} | ${cell(r.acceptance.status)} | ${issueLink(843)} |`), '',
    '## Per-blueprint task-space and asset proposals', '',
    'Every row preserves the public district/topic separately from the authored architectural choice. Selection considers each topic and task; ten room-specific overrides include GRAIN restoration, PETTY hearing and SPLITSHEET credit provenance. Generic family geometry supplies a proposed starting structure; every blueprint retains its own required features and pending interaction/placement work. Five functional zones and four port roles are independent of the exact source stage count. Optional inputStepIds and manualEvidence remain exact in each mapped workflow, including explicit empty input lists; ordered stations do not imply a new dependency chain.', '',
    '| Blueprint / proposed geometry | Task-specific work surface | Required interior features | Track slots / candidate | Dependencies / owners |', '| --- | --- | --- | --- | --- |',
    ...register.records.filter(r => r.kind === 'proposed-blueprint-asset-binding').map(r => {
      const m = r.sourceRecord;
      return `| ${cell(m.blueprintId)} / ${cell(m.architecture.geometryAssetId)} | ${cell(m.interior.workSurface)} | ${cell(m.interior.requiredFeatures.join('; '))} | ${m.interior.candidateTrackSlots} / ${cell(m.interior.candidateTrackAssetId)} | ${cell(m.requiredAssets.map(asset => asset.sourceAssetId).join(', '))}; ${issueLink(843)}, ${issueLink(849)}, ${issueLink(832)} |`;
    }), '',
    '## Complete blueprint, stage and handoff matrix', '',
    'All blueprints have source-backed subject district/topic assignments, proposed role/workflow bindings and authored candidate-asset proposals. Authoritative campus ownership and approved production/installation bindings remain unresolved. Owners are source/catalogue '+issueLink(830)+', taxonomy '+issueLink(826)+', assets '+issueLink(843)+', interiors '+issueLink(849)+', workflow '+issueLink(832)+' and directed work '+issueLink(406)+'. Stage and request order are preserved; declared text does not prove a completed transfer.', '',
    '| Blueprint / definition hash | Subject / topic | Input → deliverable | Acceptance | Ordered stages (contributor / evidence) | Directed requests in source order |', '| --- | --- | --- | --- | --- | --- |',
    ...register.records.filter(r => r.kind === 'blueprint').map(r => {
      const s = r.sourceRecord;
      return `| ${cell(s.id)} · ${cell(s.definition_hash)} | ${cell(r.membership.district.coverageId)} / ${cell(r.membership.topic.coverageId)} | ${cell(s.input)} → ${cell(s.deliverable)} | ${cell(s.acceptance)} | ${s.stages.map(stage => `${cell(stage.id)} (${cell(stage.contributor)} / ${cell(stage.evidence)})`).join('; ')} | ${s.exchanges.map((e, i) => `${i + 1}. → ${cell(e.target)}: ${cell(e.request)}`).join('; ')} |`;
    }), '',
    '## Cross-source relations', '',
    'Every relation has an explicit type and evidence limit. None confers installed identity, accepted work, service authority or campus membership.', '',
    '| From | Relation | To | Evidence limit |', '| --- | --- | --- | --- |',
    ...register.relations.map(r => `| ${cell(r.from)} | ${r.type} | ${cell(r.to)} | ${cell(r.evidence)} |`), '',
    '## Historical network-canvas demonstration', '',
    'This earlier HTML is preserved only as a design input and is never executed by the coverage check. Its PRIVATE, OWNED and COLD labels describe fictional demonstration configuration. Five CLUSTER groups are display neighborhoods, not five actual campuses. The 250 decorative background instances are excluded from every named-room denominator.', '',
    '| Coverage ID | Kind | Exact source group or ordered endpoints | Owner |', '| --- | --- | --- | --- |',
    ...register.records.filter(r => r.kind.startsWith('historical-demo-')).map(r => `| ${cell(r.coverageId)} | ${r.kind} | ${cell(r.group || (r.from ? `${r.from} → ${r.to}` : r.members.join(', ')))} | ${issueLink(register.profiles[r.profileId].ownerIssue)} |`), '',
    '## Creative-work fixture coverage', '',
    'The [creative fixture](fixtures/creative-work-v1/README.md) has five synthetic purpose-bearing places, eight scenario timelines and complete copies of the GRAIN-02 and SPLICE-01 blueprint stages. Each timeline retains every event ID, order, occurrence/recording time and content digest. Its synthetic room identities are distinct from native room IDs and from production campus/asset mappings. The commissioning-place and live-directory gaps above remain open.', '',
    '| Coverage ID | Kind / source identity | Dependencies | Owner |', '| --- | --- | --- | --- |',
    ...register.records.filter(r => r.kind.startsWith('creative-fixture-')).map(r => `| ${cell(r.coverageId)} | ${r.kind}: ${cell(r.label)} | ${cell(r.dependencies.join(', '))} | ${issueLink(register.profiles[r.profileId].ownerIssue)} |`), '',
    '## Diagnostic conformance exclusion', '',
    'The [world-contract pins](fixtures/world-contract-v1/pins.json) register the immutable synthetic contract test snapshot and its compatibility inputs. The coverage loader verifies their exact hashes; `check-world-contract.mjs` verifies their semantics. Diagnostic `room:a`, `room:b`, `blueprint:shared` and adversarial test records are not additional intended world places. Their source and exclusion have an owner rather than silently entering the campus roster.', '',
    '| Coverage ID | Classification | Owner / guard |', '| --- | --- | --- |',
    ...register.records.filter(r => r.kind === 'contract-conformance-input').map(r => `| ${cell(r.coverageId)} | ${cell(r.exclusionReason)} | ${issueLink(828)} / \`${r.guard.path}\` |`), '',
    '## Source scope, updates and release use', '',
    '| Pinned input | Purpose |', '| --- | --- |',
    ...Object.entries(sourcePaths).map(([id, path]) => `| ${id}: \`${path}\` | Exact SHA-256 and byte length in sources.json |`), '',
    'The guard rejects stale source bytes, duplicate/dropped records, changed definition hashes, changed/reordered stage or request semantics, wrong native room IDs, dangling relationships, missing owners, unresolved mappings without an owned gap, dropped creative places/scenarios/stage references, stale diagnostic subregister inputs, dropped candidate/LOD/mapping records, changed candidate source parents, incorrect three-/four-/five-slot tracks, promoted source/reference/approval status, stale generated Markdown, and new or missing catalogue JSON files that have not been explicitly registered. It uses only local source bytes and Node built-ins. Actual GLB bytes and decoded mesh payloads are checked by the dedicated asset and mapping gates. CI performs no writes, dependency installs or provider calls for this guard.', '',
    'An intentional source revision requires a reviewed source-pin diff, regenerated coverage and its semantic diff. Add any newly discovered named campus, Backroom, facility or relationship as a versioned source with an owner. The source-scope gap stays open until the wider authoritative roster and required exports are reconciled; an unchanged registered set cannot certify unknown sources.', '',
    'Implementation PRs identify their coverage IDs, linked owner issues, asset/contract/evidence changes and explicit deferred acceptance. Completion follows retained acceptance evidence; rows, shells, fixtures and passing drift checks do not close implementation or release issues.', '',
  ];
  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 3 || process.argv[2] !== '--write') throw new Error('Use --write to explicitly regenerate coverage; source pins are never refreshed automatically.');
  const { sources, lock } = await loadCoverageInputs();
  const register = buildCoverage(sources, lock);
  await writeFile(resolve(packageRoot, 'coverage/world-coverage.json'), serialize(register));
  await writeFile(resolve(packageRoot, 'WORLD-COVERAGE.md'), renderCoverageMarkdown(register));
  console.log(`Wrote coverage for ${register.denominators.blueprints} blueprints, ${register.denominators.stages} stages and ${register.denominators.requests} directed requests; source pins unchanged.`);
}

import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
});

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const serialize = value => `${JSON.stringify(value, null, 2)}\n`;
const copy = value => structuredClone(value);

const issueNames = {
  405: 'Complete room and service coverage', 406: 'Qualify directed peer work',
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
    'Apply the common world conformance requirements; report missing campus/topic/role mappings explicitly.',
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
};

export const gaps = [
  { id: 'campus-roster', ownerIssue: 826, dependencies: [828, 830], status: 'unavailable', description: 'No authoritative named campus roster or campus ownership/membership export is present in the registered public sources. Ten subject districts are not ten asserted campus owners.', effect: 'Campus count and complete campus placement remain unknown; no complete-world claim.' },
  { id: 'district-membership', ownerIssue: 830, dependencies: [826, 828, 844], status: 'unavailable', description: 'The public atlas has no district membership. Fixture-declared districts and visual-family labels do not assign all blueprint members.', effect: 'Every atlas blueprint retains unknown district membership until a reviewed authoritative export is added.' },
  { id: 'topic-taxonomy', ownerIssue: 826, dependencies: [828, 830], status: 'unavailable', description: 'The referenced 31-topic taxonomy and per-blueprint topic assignments are absent from the registered exports.', effect: 'Topic count is a historical requirement, not a reproduced roster; topic membership remains unavailable.' },
  { id: 'resident-role-bindings', ownerIssue: 832, dependencies: [828, 830, 850], status: 'unavailable', description: 'Atlas stage contributor kinds do not export named resident identities or complete specialist/role bindings. Platform-seed roles are retained only for those seeds.', effect: 'No invented resident, specialist provenance or installed roster.' },
  { id: 'blueprint-asset-mapping', ownerIssue: 843, dependencies: [828, 830, 844, 849], status: 'unavailable', description: 'A reviewed production family/work-wing/variant/asset mapping for all 100 blueprints is missing. Same labels do not prove identical geometry or purpose.', effect: 'Per-room assets remain unmapped even when a similar fixture or bundled master exists.' },
  { id: 'live-directory-and-service', ownerIssue: 405, dependencies: [829, 830, 832, 406], status: 'unavailable', description: 'These public contracts and fixtures do not prove current installation, viewer-permitted availability, offer qualification or accepted work.', effect: 'Coverage records are not live observations, authorizations or completed services.' },
  { id: 'shared-facility-topology', ownerIssue: 844, dependencies: [826, 828, 830, 843], status: 'unavailable', description: 'Twelve shared kit proposals do not establish named shared campus facilities, their membership or permitted cross-campus relationships.', effect: 'Shared facility roster and relationships require explicit source records; shared kits remain a separate cohort.' },
  { id: 'commissioning-place', ownerIssue: 842, dependencies: [826, 828, 849, 856, 861], status: 'unavailable', description: 'The first effective journey requires a purposeful commissioning/work room. The five supplied fixture names do not supply that separate place or its reviewed identity; a private vault is not an implied commissioner.', effect: 'Complete the commissioner-to-GRAIN-to-SPLICE-to-permitted-CLIPS-to-method journey with explicit place, artifact and review bindings.' },
  { id: 'display-groupings', ownerIssue: 844, dependencies: [826, 828, 830], status: 'partial', description: 'central_native (Central Native District) and launchpad are proposed display groupings in addition to ten subject districts. Neither establishes an authoritative campus or shared ownership.', effect: 'Preserve the distinct source labels while qualifying membership and world navigation separately.' },
  { id: 'source-scope', ownerIssue: 826, dependencies: [830, 868], status: 'partial', description: 'Coverage is exhaustive for the seven pinned inputs, including the historical network-canvas demonstration, not an assertion that every historical document, proposal, private room, installation or future project source has been exported. Newly discovered places or relationships require a registered source and owner before completeness can be claimed.', effect: 'The larger intended-world denominator is open. Historical claims and private membership must not be silently inferred.' },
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
    return [id, id === 'catalogue' ? parseCsv(text) : id === 'canvas' ? parseHistoricalCanvas(text) : JSON.parse(text)];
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
  return { lock, bytes, sources: parseSources(bytes) };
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

export function buildCoverage(sources, lock) {
  const { atlas, platform, assets, catalogue, fixtures, canvas } = sources;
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
  const source = (id, pointer) => ({ id, pointer, sha256: pins[id].sha256 });
  const records = [];
  const add = (coverageId, kind, label, input, pointer, sourceRecord, profileId, extra = {}) => {
    const row = { coverageId, kind, label, source: source(input, pointer), sourceRecord: copy(sourceRecord), profileId, ...extra };
    records.push(row); return row;
  };
  const unresolvedAssets = () => ({ status: 'unmapped', gapId: 'blueprint-asset-mapping', issueId: 843 });
  const unresolvedMembership = () => ({ campus: unknown('campus-roster'), district: unknown('district-membership'), topic: unknown('topic-taxonomy') });
  const relations = [];
  const relate = (from, to, type, evidence) => relations.push({ id: `${type}/${from}/${to}`, from, to, type, evidence, ownerIssue: 828 });
  const stats = { blueprints: 0, stages: 0, requests: 0, blueprintTargetRequests: 0, nativeTargetRequests: 0, nativeReferences: 0, platformSeeds: 0, subjectDistricts: 0, displayGroupings: 0, shellFamilies: 0, privateVariants: 0, sharedKits: 0, nativeArtProposals: 0, launchpadTemplates: 0, sourceFixtures: 0, deliveredMasters: 0, historicalRooms: 0, historicalGroups: 0, historicalP2PPairs: 0, historicalEconomicPairs: 0, historicalFirewallPairs: 0, workflowsByStageCount: {} };

  atlas.rooms.forEach((room, i) => {
    const id = `blueprint:${room.id}`;
    if (!/^sha256:[0-9a-f]{64}$/.test(room.definition_hash || '') || !['input', 'deliverable', 'acceptance'].every(field => positiveText(room[field]))) throw new Error(`blueprint: invalid semantic record ${room.id}`);
    unique(room.stages, 'id', `stages ${room.id}`);
    if (!room.stages.length || !Array.isArray(room.exchanges)) throw new Error(`blueprint: invalid workflow ${room.id}`);
    add(id, 'blueprint', room.id, 'atlas', `/rooms/${i}`, room, 'blueprint', {
      assetMapping: unresolvedAssets(), membership: unresolvedMembership(),
      residentBindings: unknown('resident-role-bindings'), availability: unknown('live-directory-and-service'),
    });
    stats.blueprints++;
    stats.workflowsByStageCount[room.stages.length] = (stats.workflowsByStageCount[room.stages.length] || 0) + 1;
    room.stages.forEach((stage, j) => {
      if (!positiveText(stage.contributor) || !positiveText(stage.evidence)) throw new Error(`stage: missing contributor/evidence ${room.id}/${stage.id}`);
      add(`stage:${room.id}/${stage.id}`, 'workflow-stage', `${room.id} / ${stage.id}`, 'atlas', `/rooms/${i}/stages/${j}`, stage, 'stage', {
        ordinal: j, parent: id, dependencies: [id], assetMapping: unresolvedAssets(),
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
    add(`native:${record.id}`, 'native-directory-reference', record.id, 'atlas', `/native_targets/${i}`, record, 'native', {
      membership: unresolvedMembership(), assetMapping: unresolvedAssets(), availability: unknown('live-directory-and-service'),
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
        proposedFamily: id, dependencies: [id], membership: { status: 'unavailable', gapId: 'district-membership', members: null },
        campus: unknown('campus-roster'), sharedFacilities: unknown('shared-facility-topology'),
      }); stats.subjectDistricts++;
      relate(districtId, id, 'proposed-visual-family', 'Source asset districtLabel describes a shell proposal, not authoritative blueprint membership.');
    }
    if (kind === 'native-art-proposal' && nativeIds.has(label)) relate(id, `native:${label}`, 'same-label-reference', 'Explicit pack proposal label matches the atlas target label; no installed geometry or identity binding is asserted.');
  });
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
    },
    denominators: {
      ...stats, namedCampuses: { status: 'unknown', gapId: 'campus-roster', count: null },
      namedSharedFacilities: { status: 'unknown', gapId: 'shared-facility-topology', count: null },
      topics: { status: 'unknown', gapId: 'topic-taxonomy', count: null },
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
    `| Subject districts / shell families | ${d.subjectDistricts} / ${d.shellFamilies} | Editorial subjects and visual proposals, not campus owners |`,
    `| Additional display groupings | ${d.displayGroupings} | Central Native District and launchpad proposals, not campuses |`,
    `| Shared kits / private variants | ${d.sharedKits} / ${d.privateVariants} | Separate asset cohorts; no shared-facility topology inferred |`,
    `| Native art proposals / launchpad templates | ${d.nativeArtProposals} / ${d.launchpadTemplates} | Labels do not prove installation or institutional affiliation |`,
    `| Source fixtures / delivered masters | ${d.sourceFixtures} / ${d.deliveredMasters} | Fixture inputs and illustrative bundled geometry remain distinct |`,
    `| Historical demo rooms / groups | ${d.historicalRooms} / ${d.historicalGroups} | Pinned earlier canvas illustration; no actual private topology inferred |`,
    `| Historical P2P / economic / firewall lines | ${d.historicalP2PPairs} / ${d.historicalEconomicPairs} / ${d.historicalFirewallPairs} | Demonstrations, separate from the 101 atlas requests and all actual effects |`,
    '| Named campuses / named shared facilities / topics / installed rooms | Unknown | Open source gaps; unknown is not zero |', '',
    '**Do not add these overlapping cohorts into a total room count.** Same-label relations preserve separate identities. In particular, GRAIN restoration, the SPLICE fixture and master, a native CLIPS reference, and private/cold state are not interchangeable. The atlas does not provide a separate purpose field: this register preserves the input, deliverable and acceptance it actually exports.', '',
    'Five architectural zones do not cap workflow length. All three-, four- and five-stage workflows retain order, contributor and evidence. The five lenses, four navigation scales, six independent state dimensions, accessible fallback and retained acceptance evidence are required through the common profiles; their presence in this file is not a passed qualification.', '',
    '## Explicit unresolved work', '', '| Gap | Owner / dependencies | Effect on readiness |', '| --- | --- | --- |',
    ...register.gaps.map(gap => `| ${cell(gap.id)} (${gap.status}): ${cell(gap.description)} | ${[gap.ownerIssue, ...gap.dependencies].map(issueLink).join(', ')} | ${cell(gap.effect)} |`), '',
    '## Implementation profiles', '',
    'Each row names one profile. Its owner and dependencies are the implementation/evidence responsibility for that row, including each individual stage and request. Specific source requirements are retained in the row’s full `sourceRecord`; stage and request rows also name their parent/endpoint dependencies.', '',
    '| Profile | Owner / dependencies | Required behavior |', '| --- | --- | --- |',
    ...Object.entries(register.profiles).map(([id, p]) => `| ${id} | ${[p.ownerIssue, ...p.dependencies].map(issueLink).join(', ')} | ${p.requirements.map(cell).join(' ')} |`), '',
    '## Subject districts and shared assets', '',
    '| Coverage ID | Kind / label | Required asset or mapping | Profile / owner |', '| --- | --- | --- | --- |',
    ...register.records.filter(r => ['subject-district', 'proposed-display-group', 'shared-kit', 'shell-family', 'private-variant'].includes(r.kind)).map(r => `| ${cell(r.coverageId)} | ${r.kind}: ${cell(r.label)} | ${cell(r.proposedFamily || r.assetMapping?.proposalId || 'Source-backed membership unavailable')} | ${r.profileId} / ${issueLink(register.profiles[r.profileId].ownerIssue)} |`), '',
    '## Native references, seeds, proposals, launchpads, fixtures and masters', '',
    'Native references preserve room_id below. Seed purposes/roles/capabilities and fixture semantics remain complete in the JSON. A source fixture’s district does not assign authoritative blueprint membership. A bundled master does not satisfy a proposed LOD path.', '',
    '| Coverage ID | Kind / label | Source identity or asset state | Profile / owner |', '| --- | --- | --- | --- |',
    ...register.records.filter(r => ['native-directory-reference', 'platform-seed', 'native-art-proposal', 'launchpad-template', 'source-fixture', 'delivered-architectural-master'].includes(r.kind)).map(r => `| ${cell(r.coverageId)} | ${r.kind}: ${cell(r.label)} | ${cell(r.sourceRecord.room_id || r.sourceRecord.seed_id || r.assetMapping?.status)} | ${r.profileId} / ${issueLink(register.profiles[r.profileId].ownerIssue)} |`), '',
    '## Complete blueprint, stage and handoff matrix', '',
    'All blueprints currently have unavailable authoritative campus/district/topic membership and unmapped production assets. Owners are source/catalogue '+issueLink(830)+', taxonomy '+issueLink(826)+', assets '+issueLink(843)+', interiors '+issueLink(849)+', workflow '+issueLink(832)+' and directed work '+issueLink(406)+'. The blueprint profile lists the complete dependencies. Stage order and directed-request order are shown exactly as exported; declared text does not prove a completed transfer.', '',
    '| Blueprint / definition hash | Input → deliverable | Acceptance | Ordered stages (contributor / evidence) | Directed requests in source order |', '| --- | --- | --- | --- | --- |',
    ...register.records.filter(r => r.kind === 'blueprint').map(r => {
      const s = r.sourceRecord;
      return `| ${cell(s.id)} · ${cell(s.definition_hash)} | ${cell(s.input)} → ${cell(s.deliverable)} | ${cell(s.acceptance)} | ${s.stages.map(stage => `${cell(stage.id)} (${cell(stage.contributor)} / ${cell(stage.evidence)})`).join('; ')} | ${s.exchanges.map((e, i) => `${i + 1}. → ${cell(e.target)}: ${cell(e.request)}`).join('; ')} |`;
    }), '',
    '## Cross-source relations', '',
    'Every relation has an explicit type and evidence limit. None confers installed identity, accepted work, service authority or campus membership.', '',
    '| From | Relation | To | Evidence limit |', '| --- | --- | --- | --- |',
    ...register.relations.map(r => `| ${cell(r.from)} | ${r.type} | ${cell(r.to)} | ${cell(r.evidence)} |`), '',
    '## Historical network-canvas demonstration', '',
    'This earlier HTML is preserved only as a design input and is never executed by the coverage check. Its PRIVATE, OWNED and COLD labels describe fictional demonstration configuration. Five CLUSTER groups are display neighborhoods, not five actual campuses. The 250 decorative background instances are excluded from every named-room denominator.', '',
    '| Coverage ID | Kind | Exact source group or ordered endpoints | Owner |', '| --- | --- | --- | --- |',
    ...register.records.filter(r => r.kind.startsWith('historical-demo-')).map(r => `| ${cell(r.coverageId)} | ${r.kind} | ${cell(r.group || (r.from ? `${r.from} → ${r.to}` : r.members.join(', ')))} | ${issueLink(register.profiles[r.profileId].ownerIssue)} |`), '',
    '## Source scope, updates and release use', '',
    '| Pinned input | Purpose |', '| --- | --- |',
    ...Object.entries(sourcePaths).map(([id, path]) => `| ${id}: \`${path}\` | Exact SHA-256 and byte length in sources.json |`), '',
    'The guard rejects stale source bytes, duplicate/dropped records, changed definition hashes, changed/reordered stage or request semantics, wrong native room IDs, dangling relationships, missing owners, unresolved mappings without an owned gap, stale generated Markdown, and new or missing catalogue JSON files that have not been explicitly registered. It uses only local source bytes and Node built-ins. CI performs no writes, dependency installs or provider calls for this guard.', '',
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

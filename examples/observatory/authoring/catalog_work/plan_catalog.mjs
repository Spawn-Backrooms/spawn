// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Authored design proposals are separate from source facts and delivered geometry.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { parseCsv } from '../../coverage/generate-world-coverage.mjs';

export const PACKAGE_ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const SOURCE_PATHS = Object.freeze({
  catalogue: 'production-pack/v2.0/source/01-3D-ART-AND-MODELING/asset-catalog.csv',
  atlas: 'web/fixtures/bull-atlas.v1.json',
  metadata: 'web/fixtures/atlas-metadata.v1.json',
  registry: 'authoring/asset-registry.json',
  prompts: 'production-pack/v2.0/source/01-3D-ART-AND-MODELING/neural-3d-generation-prompts.json',
  derivatives: 'authoring/catalog_work/derivatives.json',
  artSpec: 'production-pack/v2.0/source/01-3D-ART-AND-MODELING/01-3D-ART-AND-RECONSTRUCTION-SPEC.md',
  publicDisplay: 'coverage/sources/public-catalog/backrooms-rendered.html',
});
export const PLAN_PATH = 'authoring/catalog-plan.v1.json';
export const MAPPING_PATH = 'authoring/blueprint-assets.v1.json';
export const CATALOG_PATH = 'web/assets/catalog-v1/catalog.json';
export const BROWSER_USE_PATH = 'web/catalog/blueprint-use.v1.json';
export const PORT_ASSETS = Object.freeze({ IN: 'PORT_IN_ReceiptAirlock', OUT: 'PORT_OUT_ReverseIris', ECON: 'PORT_ECON_ThreeLedger', GOV: 'PORT_GOV_StewardCrown' });
export const ZONES = Object.freeze(['memory', 'stewardship', 'work', 'exchange', 'resources']);
const prefix = 'backroom_';
const shell = name => `${prefix}${name}`;
export const DISTRICT_DEFAULTS = Object.freeze({
  visual: shell('03_cinema'), stage: shell('07_acoustic'), evidence: shell('04_research'),
  learning: shell('08_amphitheater'), play: shell('05_simulation'), food: shell('09_galley'),
  places: shell('10_observatory'), sport: shell('11_arena'), engineering: shell('01_workshop'), commerce: shell('02_commerce'),
});
// Topic choices are design proposals. The source taxonomy supplies meaning, not architecture.
const topicDesign = {
  screen: ['03_cinema', 'screen-and-sequence', 'A large shared frame surface and linear edit bench support frame, cue and shot-order inspection.'],
  image: ['04_research', 'image-archive', 'An archive and source-comparison surface support asset provenance, captions and retained originals.'],
  illustration: ['01_workshop', 'visual-making', 'A broad making bench and reference wall support layered image construction and placement review.'],
  gallery: ['01_workshop', 'exhibit-making', 'Configurable display planes and a making bench support print, identity and exhibition arrangement.'],
  writing: ['07_acoustic', 'text-and-performance', 'A quiet editorial surface and rehearsal area support passage, voice and scene comparison.'],
  recording: ['07_acoustic', 'audio-comparison', 'An acoustic room and comparison desk support recordings, stems, timing and listening evidence.'],
  stagecraft: ['07_acoustic', 'show-control', 'A cue/control surface and rehearsal area support live timing, calls and performance preparation.'],
  reporting: ['04_research', 'dated-evidence', 'Parallel evidence boards and an archive retain observations, denominators, versions and corrections.'],
  records: ['04_research', 'provenance-archive', 'An archive core and reading desks retain citations, alternate identities and exact source editions.'],
  checking: ['04_research', 'comparison-lab', 'Side-by-side source surfaces expose contradictory evidence and unresolved explanations.'],
  study: ['08_amphitheater', 'learning-workshop', 'A demonstration surface and learner stations support explanations and retained practice evidence.'],
  reflection: ['08_amphitheater', 'deliberation', 'A deliberation surface supports distinct viewpoints, reasons and later observations; privacy requires separate disclosure controls.'],
  interpretation: ['08_amphitheater', 'parallel-interpretation', 'Parallel reading and participant reflection surfaces keep interpretations and source editions distinct.'],
  tabletop: ['05_simulation', 'tabletop-state', 'A shared scenario table and separated record displays support state, clues and referee boundaries.'],
  simulation: ['05_simulation', 'simulation-ledger', 'A scenario table and retained ledger surfaces support fictional state, choices and replay.'],
  worldbuilding: ['05_simulation', 'world-construction', 'A construction/playtest surface and lineage archive support builds, canon branches and credits.'],
  recipe: ['09_galley', 'recipe-trials', 'A prep island, comparison bays and record surface support measurements, tasting and recipe revisions.'],
  table: ['09_galley', 'shared-table', 'A shared table with separated accounting/food records supports community portions and agreed contributions.'],
  kitchen: ['09_galley', 'kitchen-operations', 'Prep and thermal bays with dated operational records support batches, costs and shift observations.'],
  journeys: ['10_observatory', 'route-planning', 'A route surface and separate evidence cards support access constraints, dates and fallback legs.'],
  local: ['10_observatory', 'local-map', 'A map surface and dated local observations support public-place and route discovery.'],
  home: ['01_workshop', 'spatial-planning', 'A scale-plan bench and clearance display support household layouts and access decisions.'],
  training: ['11_arena', 'training-review', 'A tactical/practice surface and timestamped review display support athlete-controlled evidence.'],
  venue: ['11_arena', 'venue-evidence', 'A venue model and annotated observation display support access, scheduling and sightline evidence.'],
  clubnews: ['04_research', 'sports-evidence', 'An evidence desk is proposed for reporting tasks rather than treating a sport topic as a need for a court.'],
  software: ['01_workshop', 'software-bench', 'A versioned build/test bench supports runnable examples, compatibility and observed interface outcomes.'],
  hardware: ['01_workshop', 'physical-bench', 'A fabrication/measurement bench supports instruments, materials and physical fit evidence.'],
  methods: ['01_workshop', 'method-evaluation', 'A controlled evaluation bench and release archive support capability evidence and method transfer.'],
  enterprise: ['02_commerce', 'offer-experiments', 'Separate offer, evidence and decision surfaces support business proposals without implying transactions.'],
  buying: ['02_commerce', 'purchase-comparison', 'Parallel item/scope comparison surfaces retain costs, conditions and unresolved differences.'],
  finance: ['02_commerce', 'financial-records', 'Separated ledgers retain assumptions, dated observations and decisions without creating financial authority.'],
};
export const TOPIC_DESIGNS = Object.freeze(Object.fromEntries(Object.entries(topicDesign).map(([id, [family, profile, rationale]]) => [id, { familyAssetId: shell(family), profile, rationale }])));

// Each line names the task-specific surface and requirements from its exact definition.
// These are authored requirements for later interior adaptation, not claims that a family GLB implements them.
const intentText = `
BACKLABEL-84|Claim and disclosure bench|offer-version rack; phone-size placement comparison; source-linked claim board
BAROMETER-96|Sealed forecast ledger|pre-outcome registration display; dated observation shelf; calibration and misses board
BEATMAP-21|Cue-to-frame timing bench|cue ID strip; frame-accurate sequence display; accepted treatment rack
BEND-19|Two-take practice desk|paired take playback; target note/beat reference; learner-controlled exercise archive
BLINDSTAIR-42|Clue and theory table|public clue board; separately sealed answer storage; returning-party state record
BLUEICE-72|Rink calendar desk|tariff and signed-term comparison; disputed meter readings; recomputable date calendar
BOTTLECAP-85|Demand experiment board|hypothesis and threshold board; stopping-date marker; failed-trial archive
BREADBOARD-78|Sensor test bench|pin-map board; instrument settings; expected-versus-observed trace display
CALIPER-10|Measured-fit bench|parametric revision display; material and slicer record; physical fit-test tray
CARRY-34|Worked-example table|multiple representation panels; learner evidence station; private preference record
CASTING-80|Capability audition bench|requirements board; dated audition evidence; expired-offer shelf
CHALKMARK-65|Route and spoiler table|playable route edition; separate spoiler key; step-free route comparison
CHILANGO-60|Neighbourhood errand map|dated errand cards; local correction board; verification history
CHIMERA-00|Bestiary construction table|lineage display; habitat-rule board; accepted-sighting archive
COINOP-40|Arcade playtest bench|build revision selector; control map; credits and failed-playtest record
CONTRARY-33|Disagreement table|separate assumptions/replies; acceptable-test board; minority-position retention
COUNTERFOIL-29|Ward result audit desk|versioned notice panel; field provenance; denominator and correction board
COVERS-53|Recipe cost island|supplier-date shelf; waste assumptions; separate channel cost cards
CRISPER-54|Pantry and supper table|shared pantry tally; actual portion record; tested salvage recipe board
CROSSING-49|Private decision desk|original-reasons record; chosen trial surface; participant-controlled outcome archive
CURBSIDE-88|Repair and resale bench|condition and repair tray; time/fee ledger; realized-proceeds and misses display
CURFEW-23|Show-clock control desk|one-page running order; alternative cut cards; named caller responsibility board
CUTDECK-46|Optional reading table|credited layout cards; private participant journal; interpretation boundary notice
DAYBREAK-58|Bakery shift station|oven-specific timing board; batch/yield tray; accepted-bake photograph display
DERMIS-05|Placement and motif bench|placement sheet; motif revision comparison; wearer-controlled brief/retention display
DICEWELL-38|Campaign state table|public lore map; separately sealed referee notes; inventory and roll-history panels
DOCKET-28|Case citation desk|official judgment shelf; pinpoint comparison; open jurisdiction/history gaps
DOGEAR-13|Manuscript branch desk|protected-line panel; chapter comparison; author-rationale record
DRAFTLOT-71|Fictional club ledger|roster/cap boards; draft-history rack; season-snapshot comparison
DRUMHOUR-55|Roaster evidence desk|equipment dossier shelf; competing-hour estimates; dated maintenance record
DYELOT-92|Swatch and batch bench|physical swatch grid; stock/pack rounding board; observed colour-difference record
EARWORM-20|Recording comparison desk|candidate audio trail; recording-ID record; explicitly unresolved match shelf
ELSEWHERE-16|Fictional canon desk|versioned rulebook; named exceptions board; story-use references
EMBER-51|Five-stage recipe trial island|three distinct blind-coded trial records; pan and measurement board; dissenting tasting notes
FALSEWALL-66|Scale-plan and clearance bench|household choice board; tested clearance model; costed materials tray
FIELDNOTE-26|Investigation timeline desk|source snapshot archive; claim timeline; changed-conclusion reasons
FLIGHTCASE-63|Case and carrier desk|dated carrier allowance cards; case measurement surface; private fee calculation
FLYPOST-22|Dated gig map|local venue map; correction history; optional private taste notes
FOURTRACK-17|Song arrangement console|song-form/chord panels; permitted stem rack; composer approval record
GHOSTBOX-67|Private collection archive|source provenance drawers; display-permission record; redacted exhibit comparison
GLOSS-47|Parallel edition desk|side-by-side source editions; dated citation panels; competing interpretation record
GRAFT-98|Method release and evaluation bench|attribution tree; release/correction notices; independent child-test record
GRAIN-02|Restoration and mask-comparison bench|retained original/checksum; exact edit-mask/candidate comparison; accepted lossless-master settings
GROUNDLEVEL-68|Home access decision desk|cost-gap board; confirmed-date cards; responsible-person follow-up record
GUTTER-07|Layered comic assembly bench|page/layer comparison; lettering and reading-order panels; correction history
HALFROLL-11|Photo sequence bench|numbered image strip; continuity notes; selected frame-order record
HOTMIC-15|Dialogue rehearsal desk|playable scene surface; timing notes; approved voice-cue reference
KEDAI-35|Phrase practice desk|learner-selected phrases; correction/context cards; participant-controlled phrasebook
KERF-82|Physical calibration bench|failed-coupon tray; measured tolerance table; material-lot and printer record
KINLOOM-27|Family source-tree desk|source identity comparisons; alternate/confidence labels; shareable branch view
LANDING-62|Level-change route table|gradient and interchange model; explicit access gaps; expiry/recheck markers
LASTEGG-57|Substitution trial island|ingredient-function cards; cooking-stage controls; tested-outcome notebook
LAYOVER-59|Group itinerary table|accepted-decision cards; open-leg display; dated prices and constraints
LIVERY-83|Identity-kit proof bench|source asset shelf; approved-use boards; versioned exception record
LOOPBACK-69|Private habit experiment desk|participant wording; observed habit record; chosen next-step card
LOTMARK-31|Recall notice comparison desk|private item match; notice revision; exact matching criteria board
MAGPIE-77|Pinned software comparison bench|release/version rack; failing examples; adoption and reversal-cost record
MARGIN-14|Blind reading panel|passage-linked response stations; separated reader reactions; optional author revision notes
NAMEPLATE-87|Name-testing proof desk|spelling-test panels; language notes; rejected-candidate shelf
NEEDLEDROP-18|DJ cue console|tempo/entry-point strip; alternate mixes; rehearsal revision notes
NIB-09|Character inking bench|accepted sample sheets; palette/line recipe; reference revision rack
NIGHTJAR-48|Private motif journal desk|original-entry anchors; editable motif index; participant-controlled display
NIGHTWIRE-32|Local news timeline desk|dated edition rack; source/beat timeline; visible correction panel
ODDLIGHT-99|Incident reconstruction desk|original provenance; labelled reconstruction attempts; unresolved-explanation board
ODDWEEK-95|Private cash calendar|irregular-pay periods; explicit assumptions; reusable budget template
PARALLAX-37|Audience explanation stage|fixed-fact board; audience-specific displays; observed misunderstanding notes
PARCEL-90|Opt-in gift design table|recipient constraints; candidate ideas; actual feedback record
PARVALUE-94|Valuation reconciliation desk|dated filing lines; model sensitivity panels; assumption bridge
PETTY-25|Five-stage moderated hearing|opt-in case card; separate participant/vote records; ruling and precedent archive
PINCH-52|Family recipe capture island|voice-cue display; measurement tray; unresolved-guess record
PORTAGE-79|Compatibility test bench|exact version-pair display; runnable client slots; failing-request trace
PRESSBOX-74|Rumour evidence desk|source dependency graph; correction trail; dated eventual-outcome record
RELIEF-04|Relief print bench|editable terrain-layer display; place-name decisions; print-master proof
RESERVE-64|Charging-leg route table|range assumptions; dated charger observations; fallback/expiry cards
RIGBAY-91|Component compatibility bench|parts/constraint grid; dated quote board; actual owner benchmark record
ROUNDBELL-75|Training video review console|timestamped cue panels; attendance record; athlete reflection station
RUSHES-03|Treatment comparison screen|director treatment; alternate lookbook; reasons-for-dropping record
SALON-06|Exhibition sequence gallery|ordered display planes; approved wall labels; per-work display terms
SCENESHOP-44|Scenario playtest table|role brief slots; reference-rights shelf; playtest revision history
SHELFTEST-93|Garment fit comparison desk|product revision cards; size-chart comparison; verified fit notes
SHOEBOX-36|Source-linked deck table|passage reference rack; versioned card grid; optional review history
SIDECANON-45|Branching canon table|separate branch displays; source/credit shelf; approved-change history
SIDECAR-08|Accessible image catalog desk|asset-ID captions; controlled-tag board; retrieval test cases
SIEVE-50|Study design comparison desk|source/version cards; design-limit board; linked corrections
SIGHTLINE-73|Venue sightline model|redacted view atlas; obstruction evidence; private ticket-holder packet
SIXTOP-56|Bill reconciliation table|redacted line items; agreed-share panels; disputed-line record
SNAGLIST-86|Scope and quote comparison desk|versioned scope boards; bid comparison; homeowner-accepted answers
SPLICE-01|Shot-planning and integration screen|numbered shot board; exact contribution/cut evidence; director-accepted sequence
SPLITSHEET-24|Recording credit archive|source-linked contributor map; disputed/confirmed entries; limited-access document shelf
SPLITTIME-70|Training split review table|planned-versus-actual timeline; athlete-controlled block; reasons-for-change notes
SWITCHYARD-76|Troubleshooting recovery bench|symptom/version cards; verified fix sequence; retained failed attempts
THIRDPLACE-61|Public-place map table|dated place cards; house-custom notes; expiry/recheck markers
THUMBPRINT-81|Interface observation bench|screen-version/device viewports; observed task record; reusable pattern library
TIEBREAK-97|Group decision table|separate alternatives; minority reasons; revisit-condition board
TOPLINE-30|Poll denominator desk|exact question display; sample/funding dates; unsupported-inference warnings
TOUCHLINE-41|Fictional season table|relationship/commitment boards; selection history; explicit fictional-state labels
TURNAROUND-12|Character sheet proof bench|approved feature sheet; reference permissions; revision comparison
TWENTY-43|Question-tree game table|roster fact cards; versioned question tree; public wall of misses
VARIANT-89|Edition comparison desk|ambiguous-mark tray; condition grades; matched comparable records
WAYBILL-39|Travelling cinema scenario table|branching route map; supply ledger; separate expedition diaries
`;
export const ROOM_INTENTS = Object.freeze(Object.fromEntries(intentText.trim().split('\n').map(line => {
  const [id, label, features] = line.split('|');
  return [id, { label, features: features.split('; ') }];
})));
const overrides = {
  'GRAIN-02': ['01_workshop', 'restoration-comparison', 'Restoration needs a precision image/mask bench and retained-original archive. The district cinema shell alone does not provide that task-specific interior.'],
  'PETTY-25': ['08_amphitheater', 'moderated-hearing', 'Five ordered hearing stages need participant/vote/ruling separation and an audience arrangement, not an acoustic mixing desk.'],
  'SPLITSHEET-24': ['04_research', 'credit-provenance', 'This recording task concerns source-linked credit claims and restricted documents; the proposal prioritizes archive/comparison space.'],
  'FLYPOST-22': ['10_observatory', 'local-gig-map', 'Dated venue discovery is proposed on a geographic map with corrections, not a live sound-control surface.'],
  'MARGIN-14': ['08_amphitheater', 'blind-reading-panel', 'Distinct blind readers need separate passage-anchored response surfaces and optional author review.'],
  'SALON-06': ['04_research', 'exhibition-archive', 'Exhibition order, display rights and wall-label provenance need display/archive surfaces; final gallery adaptation remains a requirement.'],
  'GHOSTBOX-67': ['04_research', 'private-archive', 'Archive organization, permissions and redacted exhibit views drive the spatial proposal; the private vault is optional visual treatment only.'],
  'BLUEICE-72': ['02_commerce', 'venue-tariff-calendar', 'The task is a dated tariff and recomputation workflow, so a ledger/calendar layout is proposed over a tactical court.'],
  'GROUNDLEVEL-68': ['08_amphitheater', 'household-deliberation', 'The output is a private decision sheet and follow-up responsibility rather than a fabricated construction plan.'],
  'PARCEL-90': ['01_workshop', 'gift-design', 'Recipient constraints and tested ideas benefit from a design-comparison bench rather than transaction-like ledger hardware.'],
};
export const ROOM_OVERRIDES = Object.freeze(Object.fromEntries(Object.entries(overrides).map(([id, [family, profile, rationale]]) => [id, { familyAssetId: shell(family), profile, rationale }])));
const heroLabels = { native_CLIPS_00: 'CLIPS-00', native_VESPER_04: 'VESPER-04', native_RAVEL_12: 'RAVEL-12', native_INDEX_09: 'INDEX-09', native_LATCH_03: 'LATCH-03', native_MOTH_07: 'MOTH-07', native_ECHO_19: 'ECHO-19', native_AL1C3_00: 'AL1C3-00', native_CHAR_67: 'CHAR-67', native_CATGPT_00: 'CATGPT-00', native_THE_BACKROOMS: 'The Backrooms' };
const heroFamilies = { native_CLIPS_00: '03_cinema', native_VESPER_04: '01_workshop', native_RAVEL_12: '04_research', native_INDEX_09: '04_research', native_LATCH_03: '01_workshop', native_MOTH_07: '03_cinema', native_ECHO_19: '07_acoustic', native_AL1C3_00: '01_workshop', native_CHAR_67: '07_acoustic', native_CATGPT_00: '05_simulation', native_THE_BACKROOMS: null };
const sheets = { '01': 'asset-01-workshop-turnaround.png', '02': 'asset-02-commerce-pyramid-turnaround.png', '03': 'asset-03-cinema-bay-turnaround.png', '04': 'asset-04-research-rotunda-turnaround.png', '05': 'asset-05-simulation-dome-turnaround.png', '06': 'asset-06-private-vault-turnaround.png', '07': 'asset-07-kit-exchange-ports.png', '08': 'asset-08-kit-agents-and-firewall.png' };
const sourceSheetRoot = 'production-pack/v2.0/source/01-3D-ART-AND-MODELING/turnarounds-full-sheets/';
const clone = value => JSON.parse(JSON.stringify(value));
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const serialize = value => `${JSON.stringify(value, null, 2)}\n`;

export async function loadMappingSources(root = PACKAGE_ROOT) {
  const entries = await Promise.all(Object.entries(SOURCE_PATHS).map(async ([id, file]) => [id, await readFile(path.join(root, file))]));
  const bytes = Object.fromEntries(entries);
  const displayMatch = /data-atlas-key="district:native"[^>]*aria-description="(\d+) public rooms"/.exec(bytes.publicDisplay.toString('utf8'));
  if (!displayMatch) throw new Error('catalog-mapping: retained native display count absent');
  return { publicNativeDisplayCount: Number(displayMatch[1]), bytes, pins: entries.map(([id, b]) => ({ id, path: SOURCE_PATHS[id], bytes: b.length, sha256: digest(b) })), catalogue: parseCsv(bytes.catalogue.toString('utf8')), atlas: JSON.parse(bytes.atlas), metadata: JSON.parse(bytes.metadata), registry: JSON.parse(bytes.registry), prompts: JSON.parse(bytes.prompts), derivatives: JSON.parse(bytes.derivatives) };
}
function referenceFor(row) {
  const match = /(?:READY|BASE)_asset-(\d+)/.exec(row.turnaround_status);
  const sourceSheet = match ? sourceSheetRoot + sheets[match[1]] : null;
  const promptOnly = ['backroom_07_acoustic', 'backroom_08_amphitheater', 'backroom_09_galley', 'backroom_10_observatory', 'backroom_11_arena'].includes(row.asset_id);
  return { sourceStatus: row.turnaround_status, sourceSheet, specSource: SOURCE_PATHS.artSpec, promptSource: row.turnaround_status === 'PROMPT_READY' || ['native_ECHO_19', 'native_CHAR_67'].includes(row.asset_id) ? SOURCE_PATHS.prompts : null,
    classification: promptOnly ? 'source-prompt-only; new geometry is an authored concept' : sourceSheet ? 'source-sheet; candidate likeness requires review' : 'source-specification; new geometry is an authored concept',
    ambiguity: ['native_ECHO_19', 'native_CHAR_67'].includes(row.asset_id) ? 'BASE_asset-07 names the ports sheet, not an acoustic room. Acoustic family reuse is an explicit design proposal, not a corrected source assertion.' : row.asset_id === 'backroom_06_vault' ? 'Source sheet contains inconsistent port labels; use explicit IN/OUT/ECON/GOV contracts.' : null };
}
export function buildCatalogPlan(sources) {
  const { catalogue, registry, pins } = sources;
  const proposals = new Map(registry.proposedAssets.map(x => [x.sourceAssetId, x]));
  const sourceAssets = catalogue.map(row => {
    const proposal = proposals.get(row.asset_id); if (!proposal) throw new Error(`catalog-mapping: missing source proposal ${row.asset_id}`);
    return { kind: 'source-catalog-candidate', sourceAssetId: row.asset_id, proposalId: proposal.proposalId, candidateAssetId: `catalog-v1/${row.asset_id}`, category: row.category,
      sourceRow: clone(row), sourceDeliveryStatus: proposal.deliveryStatus, reference: referenceFor(row),
      familyDerivationProposal: heroFamilies[row.asset_id] ? shell(heroFamilies[row.asset_id]) : null,
      expectedLODPaths: [0,1,2].map(i => `web/assets/catalog-v1/${row.asset_id}/lod${i}.glb`),
      triangleBudgets: Object.fromEntries([0,1,2].map(i=>[`lod${i}`, Number(row[`lod${i}_tris_max`])])),
      deliveryEvidence: { manifest: CATALOG_PATH, joinKey: 'sourceAssetId', status: 'read-actual-manifest; no delivery claim from this plan' },
      acceptance: { design: 'proposed', productionApproved: false, installed: false, ownerIssue: 843, dependencies: [810, 841, 845, ...(row.category === 'ShellFamily' || row.category === 'HeroRoom' || row.category === 'PrivateVariant' || row.category === 'InstitutionalMonolith' ? [849] : [])] },
    };
  });
  const derivativeAssets = sources.derivatives.derivatives.map(d => {
    const parent = sourceAssets.find(x => x.sourceAssetId === d.derivedFrom);
    if (!parent) throw new Error(`catalog-mapping: derivative parent missing ${d.asset_id}`);
    return { ...clone(parent), kind: 'authored-derivative-candidate', sourceAssetId: d.asset_id, proposalId: null, candidateAssetId: `catalog-v1/${d.asset_id}`,
      derivedFrom: d.derivedFrom, derivativeSpec: clone(d), sourceDeliveryStatus: 'not-in-original-source-catalog', familyDerivationProposal: d.derivedFrom,
      expectedLODPaths: [0,1,2].map(i => `web/assets/catalog-v1/${d.asset_id}/lod${i}.glb`),
      triangleBudgets: Object.fromEntries([0,1,2].map(i => [`lod${i}`, Number(d[`lod${i}_tris_max`])])),
      reference: { ...clone(parent.reference), classification: 'explicit authored derivative; source parent and design rationale retained', derivativeReason: d.designReason },
    };
  });
  const assets = [...sourceAssets, ...derivativeAssets];
  return { format: 'spawn-observatory.catalog-plan/v1', revision: 'catalog-v1', status: 'authored-design-proposal', sourcePins: clone(pins),
    interpretation: 'A model candidate is neither an approved production asset nor an installed room. Source delivery status is historical and independent from actual candidate exports.',
    materialDecision: { baseline: 'neutral stone, natural nonemissive copper and SPAWN green', canonicalGreen: '#4CFFA9', alternatePackPaletteAccepted: false, ownerIssue: 841 },
    counts: { sourceProposals: 37, authoredDerivatives: 3, totalCandidates: 40, expectedLODOutputs: 120, sharedKitEntries: 12, shellFamilies: 10, privateVariants: 1, nativeHeroProposals: 11, launchpadProposals: 3, preservedMasters: 4 },
    referenceGaps: [
      { id: 'grain-restoration-reference', sourcePromptId: 'backroom_grain02_restoration', status: 'source-sheet-not-supplied', ownerIssue: 843 },
      { id: 'protocol-hardware-reference', sourcePromptId: 'kit_protocol_v2_hardware', status: 'source-sheet-not-supplied', ownerIssue: 843 },
      { id: 'workspace-units-reference', sourcePromptId: 'kit_workspace_interior_units', status: 'source-sheet-not-supplied', ownerIssue: 843 },
    ],
    promptOnlyFamilies: sources.prompts.gate4_remaining_5_districts.map(x=>x.asset_id),
    stageTrackPolicy: { sourceKitId: 'INT_StageTrack_4Step', sourceSlots: 4, allowedBlueprintStageCounts: [3,4,5], derivativeAssets: { 3: 'derived_INT_StageTrack_3Step', 5: 'derived_INT_StageTrack_5Step' }, policy: 'The four-pad source kit and explicit three-/five-pad derivatives supply matching candidate units. Exact stage identity, placement, interaction and participant bindings still require blueprint-specific integration.', ownerIssue: 849 },
    portRoles: clone(PORT_ASSETS), zones: [...ZONES], assets };
}

export function buildBlueprintMappings(sources, plan = buildCatalogPlan(sources)) {
  const { atlas, metadata, pins } = sources;
  const meta = new Map(metadata.blueprints.map(x=>[x.id,x]));
  const assets = new Map(plan.assets.map(x=>[x.sourceAssetId,x]));
  const blueprintIds = new Set(atlas.rooms.map(x=>x.id));
  const nativeIds = new Set(atlas.native_targets.map(x=>x.id));
  const blueprints = atlas.rooms.map((room, sourceIndex) => {
    const m=meta.get(room.id), intent=ROOM_INTENTS[room.id];
    if (!m || !intent || !TOPIC_DESIGNS[m.topicId]) throw new Error(`catalog-mapping: missing authored intent/source ${room.id}`);
    const design = ROOM_OVERRIDES[room.id] || TOPIC_DESIGNS[m.topicId];
    const roles = new Map(m.residents.map(x=>[x.id,x]));
    const geometryAssetId = room.id === 'GRAIN-02' ? 'derived_GRAIN_02_restoration' : design.familyAssetId;
    const trackAssetId = ({3:'derived_INT_StageTrack_3Step',4:'INT_StageTrack_4Step',5:'derived_INT_StageTrack_5Step'})[room.stages.length];
    if (!trackAssetId || !assets.has(geometryAssetId) || !assets.has(trackAssetId)) throw new Error(`catalog-mapping: missing geometry or stage track ${room.id}`);
    const required = [geometryAssetId, ...Object.values(PORT_ASSETS), 'INT_StewardConsole', trackAssetId, 'ART_ExchangeBriefCapsule'];
    if (m.topicId==='methods') required.push('ART_MethodCartridge');
    const requests = room.exchanges.map((x,index)=>{
      const targetKind=blueprintIds.has(x.target)?'blueprint':nativeIds.has(x.target)?'native-reference':null;
      if (!targetKind) throw new Error(`catalog-mapping: unknown request target ${room.id}/${x.target}`);
      return { id:`request:${room.id}/${index+1}`,sourceId:`blueprint:${room.id}`,targetId:`${targetKind==='blueprint'?'blueprint':'native'}:${x.target}`,targetKind,request:x.request,geometryRequirement:'Directed declaration between exact typed source identities; no observed transfer or acceptance claim.' };
    });
    return { id:`blueprint:${room.id}`,blueprintId:room.id,definitionHash:room.definition_hash,sourcePointer:`/rooms/${sourceIndex}`,
      source: {districtId:m.districtId,topicId:m.topicId,capability:m.capability,workspaceKind:m.workspaceKind,input:room.input,deliverable:room.deliverable,acceptance:room.acceptance,requirements:m.requirements},
      architecture: {status:'proposed-blueprint-family-mapping',familyAssetId:design.familyAssetId,geometryAssetId,candidateAssetId:assets.get(geometryAssetId)?.candidateAssetId,districtDefaultAssetId:DISTRICT_DEFAULTS[m.districtId],selectionBasis:ROOM_OVERRIDES[room.id]?'explicit-task-override':'authored-topic-task-profile',profile:design.profile,rationale:design.rationale,sourceDistrictChanged:false},
      interior: {status:room.id==='GRAIN-02'?'dedicated-restoration-candidate; visual-and-runtime-acceptance-pending':'blueprint-specific-adaptation-required',workSurface:intent.label,requiredFeatures:[...intent.features],zones:ZONES.map(zone=>({id:`zone:${room.id}/${zone}`,role:zone,status:'proposed-functional-zone'})),
        orderedStageSlots:room.stages.length,sourceTrackKit:'INT_StageTrack_4Step',candidateTrackAssetId:trackAssetId,candidateTrackSlots:room.stages.length,usesDerivedStageTrack:room.stages.length!==4,stagePlacementStatus:'candidate-unit-available-through-manifest; exact-stage-placement-and-interaction-pending',assignedParticipants:false,
        workflow:room.stages.map((s,index)=>{const action=m.workflow[index];if(action?.id!==s.id||!roles.has(action.roleId))throw new Error(`catalog-mapping: ordered source stage mismatch ${room.id}`);const role=roles.get(action.roleId);return {id:`stage:${room.id}/${s.id}`,sourceStageId:s.id,order:index+1,contributor:s.contributor,evidence:s.evidence,roleId:role.id,roleName:role.name,roleKind:role.kind,action:action.action,...(Object.hasOwn(action,'manualEvidence')?{manualEvidence:action.manualEvidence}:{}),...(Object.hasOwn(action,'inputStepIds')?{inputStepIds:clone(action.inputStepIds)}:{}),proposedStationId:`station:${room.id}/${s.id}`,assignmentStatus:'unassigned-source-definition'};}) },
      requiredAssets:required.map(sourceAssetId=>({sourceAssetId,candidateAssetId:assets.get(sourceAssetId)?.candidateAssetId,derivedFrom:assets.get(sourceAssetId)?.derivedFrom||null,status:'proposed-dependency'})),
      ports:Object.entries(PORT_ASSETS).map(([role,asset])=>({role,sourceAssetId:asset,anchor:`Anchor_${role}`,status:'required-architectural-interface; no native authority'})),
      requests,
      authority: {installed:false,campusId:null,installationId:null,ownerId:null,productionApproved:false,nativeActionsEnabled:false},
      issues: {mapping:843,interiors:849,coverage:868,campus:826,liveDirectory:830,participants:832},
      remainingAcceptance: ['Exact blueprint interior and stage-station placement', 'Visual acceptance of chosen family/variant', 'Measured delivery/performance on supported devices', 'Authoritative campus/installation/participant bindings where applicable'],
    };
  });
  const nativeReferences=atlas.native_targets.map((native,index)=>{
    const pair=Object.entries(heroLabels).find(([,label])=>label===native.id);if(!pair)throw new Error(`catalog-mapping: native art proposal missing ${native.id}`);
    return {id:`native:${native.id}`,label:native.id,roomId:native.room_id,sourcePointer:`/native_targets/${index}`,sourceAssetId:pair[0],candidateAssetId:`catalog-v1/${pair[0]}`,relationship:'proposed-art-for-exact-source-reference',installed:false,availability:'unverified',productionApproved:false,ownerIssue:843,dependencies:[830,849]};
  });
  return { format:'spawn-observatory.blueprint-assets/v1',revision:'catalog-v1',status:'authored-design-proposal',sourcePins:clone(pins),
    interpretation:'Per-definition task-space requirements and proposed family dependencies. Generic model delivery does not prove the 100 blueprint-specific interiors are built. Named campuses, installations and people remain source-owned unknowns.',
    counts:{blueprints:blueprints.length,workflowStages:blueprints.reduce((n,r)=>n+r.interior.workflow.length,0),directedRequests:blueprints.reduce((n,r)=>n+r.requests.length,0),nativeReferences:nativeReferences.length,sourceAssetProposals:plan.counts.sourceProposals,authoredDerivatives:plan.counts.authoredDerivatives,totalCandidates:plan.assets.length,preservedMasters:sources.registry.deliveredAssets.length,creativeFixturePlaces:5,publicNativeDisplayCount:sources.publicNativeDisplayCount},
    blueprints,nativeReferences,
    additionalHeroProposals:Object.entries(heroLabels).filter(([,label])=>!nativeIds.has(label)).map(([sourceAssetId,label])=>({sourceAssetId,label,candidateAssetId:`catalog-v1/${sourceAssetId}`,atlasNativeReference:null,installed:false,productionApproved:false,status:'source-art-proposal-only',ownerIssue:843})),
    launchpadProposals:plan.assets.filter(x=>x.category==='InstitutionalMonolith').map(x=>({sourceAssetId:x.sourceAssetId,candidateAssetId:x.candidateAssetId,atlasBlueprint:null,institutionalAffiliationVerified:false,installed:false,productionApproved:false,status:'source-template-proposal-only',ownerIssue:843})),
    publicNativeDisplay: { count:sources.publicNativeDisplayCount, source:SOURCE_PATHS.publicDisplay, selector:'data-atlas-key="district:native" / aria-description', scope:'Retained public display count only; no model/installation identity join is inferred.' },
    cohortRules:['Do not sum 4 masters, 37 catalog proposals, 3 derivatives, 5 fixture places, 100 blueprints, 8 atlas native references or 11 public native display records into a room census.','The ten editorial districts classify blueprints. They are not ten named campus owners.','A role definition is not an installed participant; stage actions remain source data.'],
  };
}

export function buildBlueprintUse(mappingBytes, catalogBytes) {
  const mapping = JSON.parse(mappingBytes), catalog = JSON.parse(catalogBytes);
  if (mapping.format !== 'spawn-observatory.blueprint-assets/v1' || catalog.format !== 'spawn-production-catalog/v1' || mapping.revision !== catalog.revision || mapping.status !== 'authored-design-proposal' || catalog.status !== 'authored-candidate') throw new Error('catalog-mapping: browser projection source format/status');
  const candidates = new Set(catalog.assets.map(asset => asset.sourceAssetId));
  for (const row of mapping.blueprints) {
    if (!candidates.has(row.architecture.geometryAssetId) || !candidates.has(row.interior.candidateTrackAssetId) || row.authority.productionApproved !== false || row.authority.installed !== false) throw new Error(`catalog-mapping: browser proposal authority/dependency ${row.blueprintId}`);
  }
  return {
    format: 'spawn-observatory.blueprint-use/v1', revision: mapping.revision, status: 'authored-design-proposal',
    sourcePins: [
      { path: MAPPING_PATH, bytes: mappingBytes.length, sha256: digest(mappingBytes) },
      { path: CATALOG_PATH, bytes: catalogBytes.length, sha256: digest(catalogBytes) },
    ],
    productionApproved: false, installed: false,
    blueprints: mapping.blueprints.map(row => ({
      blueprintId: row.blueprintId, definitionHash: row.definitionHash,
      sourceAssetId: row.architecture.geometryAssetId, familySourceAssetId: row.architecture.familyAssetId,
      stageTrackSourceAssetId: row.interior.candidateTrackAssetId, stageCount: row.interior.candidateTrackSlots,
      workSurface: row.interior.workSurface, rationale: row.architecture.rationale,
      requiredFeatures: [...row.interior.requiredFeatures], interiorStatus: row.interior.status,
      productionApproved: false, installed: false,
    })),
    nativeReferences: mapping.nativeReferences.map(row => ({
      label: row.label, roomId: row.roomId, sourceAssetId: row.sourceAssetId,
      availability: row.availability, productionApproved: false, installed: false,
    })),
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url) {
  const mode = process.argv.slice(2).join(' ');
  if (!['--write', '--write-browser-use'].includes(mode)) throw new Error('Usage: node authoring/catalog_work/plan_catalog.mjs --write | --write-browser-use; ordinary validation is read-only');
  const sources=await loadMappingSources(), plan=buildCatalogPlan(sources), mapping=buildBlueprintMappings(sources,plan);
  if (mode === '--write') {
    await writeFile(path.join(PACKAGE_ROOT,PLAN_PATH),serialize(plan));
    await writeFile(path.join(PACKAGE_ROOT,MAPPING_PATH),serialize(mapping));
    console.log(JSON.stringify({written:[PLAN_PATH,MAPPING_PATH],...mapping.counts}));
  } else {
    const [mappingBytes, catalogBytes] = await Promise.all([MAPPING_PATH, CATALOG_PATH].map(relative => readFile(path.join(PACKAGE_ROOT, relative))));
    if (mappingBytes.toString('utf8') !== serialize(mapping)) throw new Error('catalog-mapping: regenerate and review source mapping before publishing browser projection');
    const projection = buildBlueprintUse(mappingBytes, catalogBytes);
    await mkdir(path.dirname(path.join(PACKAGE_ROOT, BROWSER_USE_PATH)), { recursive: true });
    await writeFile(path.join(PACKAGE_ROOT, BROWSER_USE_PATH), serialize(projection));
    console.log(JSON.stringify({ written: [BROWSER_USE_PATH], blueprints: projection.blueprints.length, nativeReferences: projection.nativeReferences.length, productionApproved: false, installed: false }));
  }
}

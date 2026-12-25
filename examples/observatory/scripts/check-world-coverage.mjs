import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  buildCoverage, issueCatalog, loadCoverageInputs, parseSources, renderCoverageMarkdown,
  repositoryRoot, validateSourceLock,
} from '../coverage/generate-world-coverage.mjs';

const assert = (condition, message) => { if (!condition) throw new Error(`world-coverage: ${message}`); };
const text = value => typeof value === 'string' && value.trim().length > 0;

function firstDifference(a, b, path = '$') {
  if (a === b) return null;
  if (a === null || b === null || typeof a !== typeof b) return path;
  if (typeof a !== 'object') return path;
  if (Array.isArray(a) !== Array.isArray(b)) return path;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return `${path}.length`;
    for (let i = 0; i < a.length; i++) { const found = firstDifference(a[i], b[i], `${path}[${i}]`); if (found) return found; }
    return null;
  }
  const keys = Object.keys(a).sort(); const otherKeys = Object.keys(b).sort();
  if (keys.length !== otherKeys.length || keys.some((key, i) => key !== otherKeys[i])) return `${path}.keys`;
  for (const key of keys) { const found = firstDifference(a[key], b[key], `${path}.${key}`); if (found) return found; }
  return null;
}

function validateOwnershipAndReferences(register) {
  assert(register?.format === 'spawn-world-coverage/v1', 'invalid register format');
  assert(register.issueCatalog && register.profiles && Array.isArray(register.gaps) && Array.isArray(register.records) && Array.isArray(register.relations), 'missing ownership or record collections');
  const issue = (id, location) => {
    assert(Number.isSafeInteger(id) && issueCatalog[id] && register.issueCatalog[id], `unowned or unknown issue ${id} at ${location}`);
    assert(register.issueCatalog[id].url === issueCatalog[id].url && text(register.issueCatalog[id].title), `invalid issue link at ${location}`);
  };
  const ownerProfile = (id, location) => {
    const profile = register.profiles[id];
    assert(profile, `missing profile ${id} at ${location}`);
    issue(profile.ownerIssue, `${location}.owner`);
    assert(Array.isArray(profile.dependencies) && profile.dependencies.length > 0, `missing issue dependencies at ${location}`);
    profile.dependencies.forEach(id => issue(id, `${location}.dependency`));
    assert(Array.isArray(profile.requirements) && profile.requirements.length > 0 && profile.requirements.every(text), `missing requirements at ${location}`);
  };
  for (const id of Object.keys(register.profiles)) ownerProfile(id, `profiles.${id}`);
  const gaps = new Map();
  for (const gap of register.gaps) {
    assert(text(gap.id) && !gaps.has(gap.id), `duplicate or missing gap ${gap.id}`);
    issue(gap.ownerIssue, `gap.${gap.id}`);
    assert(Array.isArray(gap.dependencies) && gap.dependencies.length > 0, `missing gap dependencies ${gap.id}`);
    gap.dependencies.forEach(id => issue(id, `gap.${gap.id}.dependency`));
    assert(['unavailable', 'partial', 'resolved-blueprint-scope'].includes(gap.status) && text(gap.description) && text(gap.effect), `unexplained unresolved gap ${gap.id}`);
    if (gap.status === 'resolved-blueprint-scope') assert(gap.resolutionSource === 'catalogMetadata' && gap.resolutionScope === 'public-blueprint-definitions', `unscoped gap resolution ${gap.id}`);
    gaps.set(gap.id, gap);
  }
  const records = new Map();
  for (const record of register.records) {
    assert(text(record.coverageId) && !records.has(record.coverageId), `missing or duplicate coverage identity ${record.coverageId}`);
    assert(text(record.kind) && text(record.label) && record.source && text(record.source.id) && text(record.source.pointer), `missing source identity ${record.coverageId}`);
    assert(/^[0-9a-f]{64}$/.test(record.source.sha256 || ''), `missing source hash ${record.coverageId}`);
    ownerProfile(record.profileId, record.coverageId);
    records.set(record.coverageId, record);
  }
  const inspectMappings = (object, location) => {
    if (!object || typeof object !== 'object') return;
    if (Object.hasOwn(object, 'gapId')) assert(gaps.has(object.gapId), `unowned unresolved mapping ${object.gapId} at ${location}`);
    if (['unavailable', 'unknown', 'unmapped'].includes(object.status)) assert(text(object.gapId) && gaps.has(object.gapId), `unowned unresolved status at ${location}`);
    if (Object.hasOwn(object, 'issueId')) issue(object.issueId, location);
    for (const [key, value] of Object.entries(object)) {
      // Source payloads retain their own domain fields; they do not create coverage ownership.
      if (!['sourceRecord', 'specification'].includes(key)) inspectMappings(value, `${location}.${key}`);
    }
  };
  for (const record of records.values()) {
    inspectMappings(record, record.coverageId);
    for (const id of record.dependencies || []) assert(records.has(id), `dangling dependency ${id} at ${record.coverageId}`);
    if (record.kind === 'workflow-stage') {
      assert(records.get(record.parent)?.kind === 'blueprint', `stage parent mismatch ${record.coverageId}`);
      assert(Number.isSafeInteger(record.ordinal) && record.ordinal >= 0, `stage ordinal missing ${record.coverageId}`);
    }
    if (record.kind === 'directed-request') {
      assert(records.get(record.from)?.kind === 'blueprint', `request source mismatch ${record.coverageId}`);
      assert(['blueprint', 'native-directory-reference'].includes(records.get(record.to)?.kind), `request target mismatch ${record.coverageId}`);
      assert(record.evidenceStatus === 'declared-request-only', `request evidence overclaim ${record.coverageId}`);
    }
    if (record.kind.startsWith('creative-fixture-')) assert(record.evidenceStatus === 'synthetic-fixture-only' && register.profiles[record.profileId].ownerIssue === 842, `creative fixture evidence/ownership overclaim ${record.coverageId}`);
    if (record.kind === 'creative-fixture-stage-reference') assert(records.get(record.parent)?.kind === 'creative-fixture-workflow' && Number.isSafeInteger(record.ordinal), `creative stage parent mismatch ${record.coverageId}`);
    if (record.kind === 'contract-conformance-input') assert(record.excludedFromWorldPlaceCensus === true && record.evidenceStatus === 'diagnostic-conformance-only' && register.profiles[record.profileId].ownerIssue === 828, `diagnostic fixture census overclaim ${record.coverageId}`);
    if (['catalog-subject-district', 'catalog-topic'].includes(record.kind)) assert(record.evidenceStatus === 'public-blueprint-classification', `catalog classification overclaim ${record.coverageId}`);
    if (record.kind === 'public-blueprint-definition') assert(record.evidenceStatus === 'public-blueprint-definition' && records.get(record.parent)?.kind === 'blueprint', `catalog definition overclaim ${record.coverageId}`);
    if (record.kind === 'proposed-blueprint-role') assert(record.evidenceStatus === 'proposed-role-definition' && records.get(record.parent)?.kind === 'blueprint', `proposed role overclaim ${record.coverageId}`);
    if (record.kind === 'proposed-stage-role-binding') assert(record.evidenceStatus === 'proposed-role-binding' && records.get(record.stage)?.kind === 'workflow-stage' && records.get(record.role)?.kind === 'proposed-blueprint-role' && records.get(record.stage).parent === record.parent && records.get(record.role).parent === record.parent && record.ordinal === records.get(record.stage).ordinal, `proposed stage role mismatch ${record.coverageId}`);
    if (record.kind === 'authored-asset-candidate') {
      assert(record.evidenceStatus === 'authored-candidate-delivery-manifest' && record.acceptance?.productionApproved === false && record.acceptance?.installed === false && record.acceptance?.status === 'pending-independent-visual-review', `candidate approval/installation overclaim ${record.coverageId}`);
      assert(record.source.id === 'candidateCatalog' && record.planSource?.id === 'catalogPlan' && record.sourceRecord.assetId === record.coverageId.slice('asset-candidate:'.length), `candidate source identity mismatch ${record.coverageId}`);
      assert(['original-37-source-cohort', 'explicit-authored-derivative'].includes(record.cohort), `candidate cohort mismatch ${record.coverageId}`);
      assert(Array.isArray(record.sourceRecord.lods) && record.sourceRecord.lods.length === 3, `candidate LOD inventory mismatch ${record.coverageId}`);
    }
    if (record.kind === 'candidate-lod-delivery') {
      assert(record.evidenceStatus === 'candidate-lod-delivery-manifest' && records.get(record.parent)?.kind === 'authored-asset-candidate' && [0, 1, 2].includes(record.ordinal) && record.ordinal === record.sourceRecord.level, `candidate LOD parent/level mismatch ${record.coverageId}`);
      assert(record.acceptance?.productionApproved === false && record.acceptance?.installed === false, `candidate LOD approval/installation overclaim ${record.coverageId}`);
    }
    if (record.kind === 'proposed-blueprint-asset-binding') {
      assert(record.evidenceStatus === 'authored-blueprint-asset-proposal' && records.get(record.parent)?.kind === 'blueprint' && records.get(record.candidate)?.kind === 'authored-asset-candidate' && records.get(record.stageTrack)?.kind === 'authored-asset-candidate', `blueprint candidate binding mismatch ${record.coverageId}`);
      assert(record.authority?.installed === false && record.authority?.productionApproved === false && record.authority?.campusId === null && record.authority?.installationId === null && record.authority?.ownerId === null && record.authority?.nativeActionsEnabled === false, `blueprint candidate authority overclaim ${record.coverageId}`);
      assert(record.stageSlots === records.get(record.parent).sourceRecord.stages.length, `blueprint candidate stage count mismatch ${record.coverageId}`);
    }
  }
  inspectMappings(register.denominators, 'denominators');
  const seenRelations = new Set();
  for (const relation of register.relations) {
    assert(text(relation.id) && !seenRelations.has(relation.id), `duplicate or missing relation ${relation.id}`);
    seenRelations.add(relation.id);
    const from = records.get(relation.from); const to = records.get(relation.to);
    assert(from && to && text(relation.evidence), `dangling or unexplained relation ${relation.id}`);
    issue(relation.ownerIssue, relation.id);
    const valid = (
      (relation.type === 'same-label-reference' && ['platform-seed', 'native-art-proposal', 'source-fixture', 'historical-demo-room'].includes(from.kind) && ['blueprint', 'native-directory-reference'].includes(to.kind)) ||
      (relation.type === 'proposed-visual-family' && from.kind === 'subject-district' && to.kind === 'shell-family') ||
      (relation.type === 'fixture-uses-proposed-family' && from.kind === 'source-fixture' && ['shell-family', 'private-variant'].includes(to.kind)) ||
      (relation.type === 'architectural-label-reference' && from.kind === 'delivered-architectural-master' && to.kind === 'blueprint') ||
      (relation.type === 'creative-fixture-blueprint-reference' && ['creative-fixture-place', 'creative-fixture-workflow'].includes(from.kind) && to.kind === 'blueprint') ||
      (relation.type === 'creative-fixture-stage-reference' && from.kind === 'creative-fixture-stage-reference' && to.kind === 'workflow-stage') ||
      (relation.type === 'topic-in-subject-district' && from.kind === 'catalog-topic' && to.kind === 'catalog-subject-district') ||
      (relation.type === 'exact-definition-metadata' && from.kind === 'public-blueprint-definition' && to.kind === 'blueprint') ||
      (relation.type === 'blueprint-subject-membership' && from.kind === 'blueprint' && to.kind === 'catalog-subject-district') ||
      (relation.type === 'blueprint-topic-membership' && from.kind === 'blueprint' && to.kind === 'catalog-topic') ||
      (relation.type === 'proposed-role-for-blueprint' && from.kind === 'proposed-blueprint-role' && to.kind === 'blueprint') ||
      (relation.type === 'proposed-binding-for-stage' && from.kind === 'proposed-stage-role-binding' && to.kind === 'workflow-stage') ||
      (relation.type === 'proposed-binding-to-role' && from.kind === 'proposed-stage-role-binding' && to.kind === 'proposed-blueprint-role') ||
      (relation.type === 'same-subject-label' && from.kind === 'catalog-subject-district' && to.kind === 'subject-district') ||
      (relation.type === 'candidate-for-source-proposal' && from.kind === 'authored-asset-candidate' && ['shared-kit', 'shell-family', 'private-variant', 'native-art-proposal', 'launchpad-template'].includes(to.kind)) ||
      (relation.type === 'explicit-candidate-derivation' && from.kind === 'authored-asset-candidate' && to.kind === 'authored-asset-candidate' && from.cohort === 'explicit-authored-derivative') ||
      (relation.type === 'lod-of-authored-candidate' && from.kind === 'candidate-lod-delivery' && to.kind === 'authored-asset-candidate' && from.parent === to.coverageId) ||
      (relation.type === 'proposed-assets-for-blueprint' && from.kind === 'proposed-blueprint-asset-binding' && to.kind === 'blueprint' && from.parent === to.coverageId) ||
      (relation.type === 'requires-candidate-asset' && from.kind === 'proposed-blueprint-asset-binding' && to.kind === 'authored-asset-candidate') ||
      (relation.type === 'proposed-stage-track-slot' && from.kind === 'workflow-stage' && to.kind === 'authored-asset-candidate') ||
      (relation.type === 'proposed-art-for-native-reference' && from.kind === 'authored-asset-candidate' && to.kind === 'native-directory-reference')
    );
    assert(valid, `identity/family/variant conflation in relation ${relation.id}`);
  }
}

export function validateWorldCoverage({ lock, bytes, register, markdown }) {
  validateSourceLock(lock, bytes);
  validateOwnershipAndReferences(register);
  const expected = buildCoverage(parseSources(bytes), lock);
  const difference = firstDifference(expected, register);
  assert(!difference, `source or contract drift at ${difference}; review the source/coverage diff and regenerate explicitly`);
  assert(typeof markdown === 'string' && markdown === renderCoverageMarkdown(expected), 'readable matrix is stale or missing');
  return {
    format: 'spawn-world-coverage-check/v1', status: 'pass',
    sourceFiles: lock.files.length, records: register.records.length, relations: register.relations.length,
    denominators: register.denominators,
    openGaps: register.gaps.filter(gap => gap.status !== 'resolved-blueprint-scope').map(({ id, ownerIssue, status }) => ({ id, ownerIssue, status })),
    resolvedGaps: register.gaps.filter(gap => gap.status === 'resolved-blueprint-scope').map(({ id, ownerIssue, status, resolutionScope }) => ({ id, ownerIssue, status, resolutionScope })),
    evidence: 'Local source consistency and ownership only; no live-world, service or rendering qualification.',
  };
}

export async function checkWorldCoverage(root = repositoryRoot) {
  const input = await loadCoverageInputs(root);
  const base = resolve(root, 'examples/observatory');
  const [json, markdown] = await Promise.all([
    readFile(resolve(base, 'coverage/world-coverage.json'), 'utf8'),
    readFile(resolve(base, 'WORLD-COVERAGE.md'), 'utf8'),
  ]);
  return validateWorldCoverage({ ...input, register: JSON.parse(json), markdown });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 2) throw new Error('Coverage check accepts no write/update flags.');
  try {
    const report = await checkWorldCoverage();
    console.log(`World coverage: PASS (${report.sourceFiles} pinned sources; ${report.records} typed records; ${report.denominators.blueprints} blueprints; ${report.denominators.stages} stages; ${report.denominators.requests} directed requests).`);
    console.log(`Open source/implementation gaps: ${report.openGaps.length}. This is a coverage check, not live-world qualification.`);
  } catch (error) {
    console.error(error.message); process.exitCode = 1;
  }
}

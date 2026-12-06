import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  buildCoverage, loadCoverageInputs, packageRoot, parseHistoricalCanvas, parseSources,
  renderCoverageMarkdown, sha256, validateCatalogueInventory,
} from '../coverage/generate-world-coverage.mjs';
import { checkWorldCoverage, validateWorldCoverage } from './check-world-coverage.mjs';

const sourceInput = await loadCoverageInputs();
const original = JSON.parse(await readFile(resolve(packageRoot, 'coverage/world-coverage.json'), 'utf8'));
const originalMarkdown = await readFile(resolve(packageRoot, 'WORLD-COVERAGE.md'), 'utf8');
const input = () => ({
  lock: structuredClone(sourceInput.lock),
  bytes: Object.fromEntries(Object.entries(sourceInput.bytes).map(([id, value]) => [id, Buffer.from(value)])),
  register: structuredClone(original), markdown: originalMarkdown,
});
const record = (context, kind) => context.register.records.find(row => row.kind === kind);
const reject = (change, expected = /world-coverage|source-lock|source-scope/) => {
  const context = input(); change(context);
  assert.throws(() => validateWorldCoverage(context), expected);
};

test('full pinned source census passes with separate identities and owned unknowns', async () => {
  const result = await checkWorldCoverage();
  assert.equal(result.status, 'pass');
  assert.equal(result.sourceFiles, 7);
  assert.equal(result.denominators.blueprints, 100);
  assert.equal(result.denominators.stages, 325);
  assert.equal(result.denominators.requests, 101);
  assert.equal(result.denominators.blueprintTargetRequests, 78);
  assert.equal(result.denominators.nativeTargetRequests, 23);
  assert.deepEqual(result.denominators.workflowsByStageCount, { 3: 77, 4: 21, 5: 2 });
  assert.equal(result.denominators.namedCampuses.count, null);
  assert.equal(result.denominators.installedRooms.count, null);
  assert.equal(result.denominators.historicalRooms, 21);
  assert.equal(result.denominators.historicalGroups, 5);
  assert.equal(result.denominators.historicalP2PPairs, 21);
  assert.equal(result.denominators.historicalEconomicPairs, 8);
  assert.equal(result.denominators.historicalFirewallPairs, 4);
  assert.equal(original.sourceMetadata.historicalCanvas.executed, false);
});

test('deterministic regeneration preserves pins and the complete readable register', () => {
  const before = JSON.stringify(sourceInput.lock);
  const generated = buildCoverage(parseSources(sourceInput.bytes), sourceInput.lock);
  assert.deepEqual(generated, original);
  assert.equal(renderCoverageMarkdown(generated), originalMarkdown);
  assert.equal(JSON.stringify(sourceInput.lock), before);
});

test('missing blueprint fails even if other cohorts remain', () => reject(c => { c.register.records = c.register.records.filter(r => r.coverageId !== 'blueprint:BACKLABEL-84'); }, /dangling|stage parent/));
test('duplicate blueprint fails without relying on total count', () => reject(c => { c.register.records.push(structuredClone(record(c, 'blueprint'))); }, /duplicate coverage/));
test('changed definition hash fails source comparison', () => reject(c => { record(c, 'blueprint').sourceRecord.definition_hash = `sha256:${'f'.repeat(64)}`; }, /source or contract drift/));
test('changed input, deliverable or acceptance text fails', () => {
  for (const field of ['input', 'deliverable', 'acceptance']) reject(c => { record(c, 'blueprint').sourceRecord[field] = 'A different room requirement.'; }, /source or contract drift/);
});
test('dropped workflow stage fails even if aggregate counts are unchanged', () => reject(c => { record(c, 'blueprint').sourceRecord.stages.pop(); }, /source or contract drift/));
test('reordered stages fail despite unchanged identities and counts', () => reject(c => { record(c, 'blueprint').sourceRecord.stages.reverse(); }, /source or contract drift/));
test('rewritten stage contributor/evidence and lost standalone stage fail', () => {
  for (const field of ['contributor', 'evidence']) reject(c => { record(c, 'workflow-stage').sourceRecord[field] = 'invented'; }, /source or contract drift/);
  reject(c => { c.register.records.splice(c.register.records.findIndex(r => r.kind === 'workflow-stage'), 1); }, /source or contract drift/);
});
test('five-stage room cannot be reduced to a four-step interior', () => reject(c => {
  const room = c.register.records.find(r => r.coverageId === 'blueprint:EMBER-51');
  assert.equal(room.sourceRecord.stages.length, 5);
  room.sourceRecord.stages.length = 4;
}, /source or contract drift/));
test('missing or rewritten directed request fails', () => {
  reject(c => { c.register.records.splice(c.register.records.findIndex(r => r.kind === 'directed-request'), 1); }, /source or contract drift/);
  reject(c => { record(c, 'directed-request').sourceRecord.request = 'Different work on the same endpoints.'; }, /source or contract drift/);
});
test('reordered requests fail while preserving their endpoints, text and counts', () => reject(c => {
  const room = c.register.records.find(row => row.kind === 'blueprint' && row.sourceRecord.exchanges.length > 1);
  assert.ok(room, 'baseline must exercise multiple ordered requests');
  room.sourceRecord.exchanges.reverse();
}, /source or contract drift/));
test('reversed request fails even where both endpoints are blueprints', () => reject(c => {
  const edge = c.register.records.find(r => r.kind === 'directed-request' && r.to.startsWith('blueprint:'));
  [edge.from, edge.to] = [edge.to, edge.from];
}, /source or contract drift/));
test('request target substitution and dangling target both fail', () => {
  reject(c => { record(c, 'directed-request').to = 'native:CATGPT-00'; }, /source or contract drift/);
  reject(c => { record(c, 'directed-request').to = 'native:NOT-A-ROOM'; }, /request target mismatch/);
});
test('request cannot be promoted from declared text to accepted work', () => reject(c => { record(c, 'directed-request').evidenceStatus = 'accepted'; }, /evidence overclaim/));
test('exact native room_id binding is retained and substitutions fail', () => reject(c => { record(c, 'native-directory-reference').sourceRecord.room_id = 'room_wrong_identity'; }, /source or contract drift/));
test('stale source bytes and stale recorded hash both fail', () => {
  reject(c => { c.bytes.atlas = Buffer.concat([c.bytes.atlas, Buffer.from(' ')]); }, /stale source atlas/);
  reject(c => { c.lock.files.find(f => f.id === 'atlas').sha256 = '0'.repeat(64); }, /stale source atlas/);
});
test('reviewed source-pin edit still requires semantic regeneration', () => reject(c => {
  const atlas = JSON.parse(c.bytes.atlas);
  atlas.rooms[0].deliverable += ' Reviewed revision.';
  c.bytes.atlas = Buffer.from(JSON.stringify(atlas));
  const pin = c.lock.files.find(f => f.id === 'atlas');
  pin.sha256 = sha256(c.bytes.atlas); pin.byteLength = c.bytes.atlas.length;
}, /source or contract drift/));
test('source lock cannot change a path or duplicate a source', () => {
  reject(c => { c.lock.files[0].path = '../outside.json'; }, /wrong path/);
  reject(c => { c.lock.files[0] = structuredClone(c.lock.files[1]); }, /duplicate/);
  reject(c => { c.lock.baselineCommit = '0'.repeat(40); }, /baseline commit differs/);
});
test('new catalogue export requires explicit source registration', () => {
  assert.doesNotThrow(() => validateCatalogueInventory(['platform-rooms.v1.json', 'bull-atlas.v1.json']));
  assert.throws(() => validateCatalogueInventory(['platform-rooms.v1.json', 'bull-atlas.v1.json', 'campuses.v1.json']), /inventory changed/);
  assert.throws(() => validateCatalogueInventory(['bull-atlas.v1.json']), /inventory changed/);
});
test('missing ownership profile and unknown owner issue fail', () => {
  reject(c => { record(c, 'blueprint').profileId = 'no-owner'; }, /missing profile/);
  reject(c => { c.register.profiles.blueprint.ownerIssue = 99999; }, /unknown issue/);
});
test('invalid issue links and unowned issue dependencies fail', () => {
  reject(c => { c.register.issueCatalog['830'].url = 'https://example.com/830'; }, /invalid issue link/);
  reject(c => { c.register.profiles.blueprint.dependencies.push(99999); }, /unknown issue/);
});
test('unresolved mapping must name an existing owned gap', () => {
  reject(c => { delete record(c, 'blueprint').membership.campus.gapId; }, /unowned unresolved status/);
  reject(c => { record(c, 'blueprint').assetMapping.gapId = 'hidden-gap'; }, /unowned unresolved mapping/);
  reject(c => { c.register.gaps.find(g => g.id === 'campus-roster').ownerIssue = null; }, /unowned/);
});
test('invented campus membership is not accepted as a resolved source fact', () => reject(c => {
  record(c, 'blueprint').membership.campus = { status: 'known', campusId: 'Campus 01' };
}, /source or contract drift/));
test('asset family, private variant and actual identity cannot be conflated', () => {
  reject(c => { record(c, 'shell-family').kind = 'private-variant'; }, /conflation/);
  reject(c => { c.register.relations.find(r => r.type === 'same-label-reference').type = 'same-installed-room'; }, /conflation/);
  reject(c => { record(c, 'native-art-proposal').assetMapping.status = 'delivered'; }, /source or contract drift/);
});
test('missing shared kit and changed master geometry contract fail', () => {
  reject(c => { c.register.records.splice(c.register.records.findIndex(r => r.kind === 'shared-kit'), 1); }, /source or contract drift/);
  reject(c => { record(c, 'delivered-architectural-master').sourceRecord.contract.anchors.pop(); }, /source or contract drift/);
});
test('platform roles, purpose and no-automatic-run policy cannot silently drift', () => {
  reject(c => { record(c, 'platform-seed').sourceRecord.roles = []; }, /source or contract drift/);
  reject(c => { record(c, 'platform-seed').sourceRecord.purpose = 'Different purpose'; }, /source or contract drift/);
  reject(c => { record(c, 'platform-seed').policy.automatic_runs = true; }, /source or contract drift/);
});
test('historical demonstration rooms and links remain exhaustive but distinct', () => {
  reject(c => { record(c, 'historical-demo-room').sourceRecord.id = 'RENAMED'; }, /source or contract drift/);
  reject(c => { record(c, 'historical-demo-economic-line').sourceRecord.reverse(); }, /source or contract drift/);
  reject(c => { record(c, 'historical-demo-room').availability.status = 'installed-private'; }, /source or contract drift/);
});
test('historical parser refuses executable expressions in literal declarations', () => {
  const html = sourceInput.bytes.canvas.toString('utf8');
  assert.equal(parseHistoricalCanvas(html).rooms.length, 21);
  assert.throws(() => parseHistoricalCanvas(html.replace("id: 'AL1C3-HOME'", "id: globalThis.execute()")), /unsupported HERO_LAYOUT/);
  assert.throws(() => parseHistoricalCanvas(html.replace("['AL1C3-HOME', 'SPLICE-01']", "[globalThis.execute(), 'SPLICE-01']")), /unsupported P2P_PAIRS/);
  assert.throws(() => parseHistoricalCanvas(html.replace("createFirewall('AL1C3-HOME', 'PRIV-VAULT-11')", "createFirewall(globalThis.execute(), 'PRIV-VAULT-11')")), /unsupported firewall call/);
  assert.throws(() => parseHistoricalCanvas(html.replace('addBackgroundRooms(250)', 'addBackgroundRooms(globalThis.execute())')), /unsupported background instance/);
  const changedCount = parseHistoricalCanvas(html.replace('addBackgroundRooms(250)', 'addBackgroundRooms(251)'));
  assert.equal(changedCount.backgroundInstances, 251);
  assert.deepEqual(changedCount.laterBackgroundIncrements, [100, 500]);
});
test('fresh source projection refuses dangling declared endpoints and duplicated identities', () => {
  const sources = parseSources(sourceInput.bytes);
  sources.atlas.rooms[0].exchanges[0].target = 'MISSING-ROOM';
  assert.throws(() => buildCoverage(sources, sourceInput.lock), /dangling target/);
  const duplicate = parseSources(sourceInput.bytes);
  duplicate.atlas.rooms.push(structuredClone(duplicate.atlas.rooms[0]));
  assert.throws(() => buildCoverage(duplicate, sourceInput.lock), /duplicate identity/);
});
test('readable matrix omissions fail without writing generated files', () => reject(c => { c.markdown = c.markdown.replace('EMBER-51', 'OMITTED-51'); }, /readable matrix is stale/));

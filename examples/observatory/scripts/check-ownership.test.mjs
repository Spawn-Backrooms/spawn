import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { auditRetention, classifyPaths, createRevisionInventory, OwnershipError, PACKAGE_PATH, REPOSITORY_ROOT,
  validateDecisions, validateInventory, validateOwnershipRegistry } from './check-ownership.mjs';

const registry = JSON.parse(await readFile(path.join(REPOSITORY_ROOT, PACKAGE_PATH, 'ownership/paths.v1.json'), 'utf8'));
const baseline = JSON.parse(await readFile(path.join(REPOSITORY_ROOT, PACKAGE_PATH, 'ownership/baseline.edb8cf2.json'), 'utf8'));
const decisions = JSON.parse(await readFile(path.join(REPOSITORY_ROOT, PACKAGE_PATH, 'ownership/decisions.v1.json'), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const errors = code => error => error instanceof OwnershipError && error.code === code;
const filePath = `${PACKAGE_PATH}/web/source.js`;
const bytes = Buffer.from('export const fixture = true;\n');
const gitBlob = value => createHash('sha1').update(`blob ${value.length}\0`).update(value).digest('hex');

function fixtureInventory() {
  return { schema_version: 'observatory-retention/v1', repository: 'Spawn-Backrooms/spawn', source_commit: '1'.repeat(40), source_tree: '2'.repeat(40),
    files: [{ path: filePath, mode: '100644', git_blob: gitBlob(bytes) }] };
}

async function temporaryCandidate(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'observatory-ownership-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, PACKAGE_PATH, 'web'), { recursive: true });
  await writeFile(path.join(root, filePath), bytes, { mode: 0o644 });
  return root;
}

test('all 148 published baseline files have one ownership class without inferring acceptance', () => {
  assert.equal(baseline.source_commit, 'edb8cf250ac7003b630d1f606ce3bcce4937f767');
  assert.equal(baseline.files.length, 148);
  assert.equal(classifyPaths(baseline.files.map(file => file.path), registry).classified_files, 148);
  assert.equal(registry.canonical_proposal.approval_receipt, null);
  assert.equal(registry.canonical_proposal.status, 'pending-coordinator-acceptance');
});

test('a new unclassified root document or package family cannot silently enter the publication candidate', () => {
  assert.throws(() => classifyPaths([`${PACKAGE_PATH}/UNREVIEWED.md`], registry), errors('OWNERSHIP_UNCLASSIFIED_PATH'));
  assert.throws(() => classifyPaths([`${PACKAGE_PATH}/native-secrets/config.json`], registry), errors('OWNERSHIP_UNCLASSIFIED_PATH'));
});

test('planned contract and fixture additions are classified alongside their schema documentation', () => {
  assert.equal(classifyPaths([`${PACKAGE_PATH}/web/contracts/state.js`, `${PACKAGE_PATH}/fixtures/creative-work-v1/scenario.json`, `${PACKAGE_PATH}/WORLD-CONTRACT.md`], registry).classified_files, 3);
});

test('overlapping classification cannot obscure the accountable owner', () => {
  const next = clone(registry);
  next.rules.push({ ...next.rules.find(rule => rule.path === `${PACKAGE_PATH}/web`), path: `${PACKAGE_PATH}/web/contracts` });
  assert.throws(() => validateOwnershipRegistry(next), errors('OWNERSHIP_OVERLAPPING_RULE'));
});

test('a package-wide catch-all cannot silently disable unclassified-path detection', () => {
  const next = clone(registry);
  next.rules = [{ ...next.rules.find(rule => rule.match === 'directory'), path: PACKAGE_PATH }];
  assert.throws(() => validateOwnershipRegistry(next), errors('OWNERSHIP_RULE_PATH'));
});

test('unknown ownership versions and fabricated approval status fail closed', () => {
  const version = clone(registry); version.schema_version = 'observatory-ownership/v99';
  assert.throws(() => validateOwnershipRegistry(version), errors('OWNERSHIP_SCHEMA'));
  const approval = clone(registry); approval.canonical_proposal.status = 'accepted';
  assert.throws(() => validateOwnershipRegistry(approval), errors('OWNERSHIP_APPROVAL_STATE'));
});

test('retention manifest rejects traversal, duplicate paths, invalid mode and mutable revision', () => {
  for (const invalid of ['../../external', `${PACKAGE_PATH}/../external`, `${PACKAGE_PATH}/web\\external`, `${PACKAGE_PATH}/web/line\nbreak`]) {
    const manifest = fixtureInventory(); manifest.files[0].path = invalid;
    assert.throws(() => validateInventory(manifest), errors('RETENTION_ENTRY'));
  }
  const duplicate = fixtureInventory(); duplicate.files.push({ ...duplicate.files[0] });
  assert.throws(() => validateInventory(duplicate), errors('RETENTION_DUPLICATE_PATH'));
  const mode = fixtureInventory(); mode.files[0].mode = '120000';
  assert.throws(() => validateInventory(mode), errors('RETENTION_ENTRY'));
  const revision = fixtureInventory(); revision.source_commit = 'main';
  assert.throws(() => validateInventory(revision), errors('RETENTION_SCHEMA'));
});

test('candidate byte and executable-mode retention passes without claiming native export or adoption', async t => {
  const result = await auditRetention(fixtureInventory(), await temporaryCandidate(t));
  assert.equal(result.retained_files, 1);
  assert.equal(result.exact_modes_and_bytes, true);
  assert.equal(result.native_exporter_executed, false);
  assert.equal(result.native_adoption_qualified, false);
});

test('retention fails if an accepted public file disappears', async t => {
  const root = await temporaryCandidate(t);
  await rm(path.join(root, filePath));
  await assert.rejects(auditRetention(fixtureInventory(), root), error => errors('RETENTION_FAILED')(error) && error.details[0].code === 'RETENTION_MISSING');
});

test('retention fails if a stale export rewrites accepted bytes', async t => {
  const root = await temporaryCandidate(t);
  await writeFile(path.join(root, filePath), 'export const stale = true;\n');
  await assert.rejects(auditRetention(fixtureInventory(), root), error => errors('RETENTION_FAILED')(error) && error.details[0].code === 'RETENTION_CONTENT');
});

test('retention fails if executable mode changes while bytes are preserved', async t => {
  const root = await temporaryCandidate(t);
  await chmod(path.join(root, filePath), 0o755);
  await assert.rejects(auditRetention(fixtureInventory(), root), error => errors('RETENTION_FAILED')(error) && error.details[0].code === 'RETENTION_MODE');
});

test('retention refuses a symlink to matching bytes', async t => {
  const root = await temporaryCandidate(t);
  await writeFile(path.join(root, 'elsewhere.js'), bytes);
  await rm(path.join(root, filePath));
  await symlink(path.join(root, 'elsewhere.js'), path.join(root, filePath));
  await assert.rejects(auditRetention(fixtureInventory(), root), error => errors('RETENTION_FAILED')(error) && error.details[0].code === 'RETENTION_SYMLINK');
});

test('retention refuses a parent-directory symlink', async t => {
  const root = await temporaryCandidate(t);
  await mkdir(path.join(root, 'other'));
  await writeFile(path.join(root, 'other/source.js'), bytes);
  await rm(path.join(root, PACKAGE_PATH, 'web'), { recursive: true });
  await symlink(path.join(root, 'other'), path.join(root, PACKAGE_PATH, 'web'));
  await assert.rejects(auditRetention(fixtureInventory(), root), error => errors('RETENTION_FAILED')(error) && error.details[0].code === 'RETENTION_SYMLINK');
});

test('bounded diagnostics do not dump an arbitrarily large export diff', async t => {
  const root = await temporaryCandidate(t);
  const manifest = fixtureInventory();
  manifest.files = Array.from({ length: 25 }, (_, i) => ({ ...manifest.files[0], path: `${PACKAGE_PATH}/web/missing-${i}.js` }));
  await assert.rejects(auditRetention(manifest, root), error => errors('RETENTION_FAILED')(error) && error.details.length === 20);
});

test('inventory captures an exact immutable Git revision rather than a dirty checkout or moving branch', async t => {
  const root = await temporaryCandidate(t);
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-q'); git('add', '.');
  git('-c', 'user.name=Fixture author', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Synthetic ownership test');
  const commit = git('rev-parse', 'HEAD');
  await writeFile(path.join(root, filePath), 'dirty worktree\n');
  const captured = createRevisionInventory(root, commit);
  assert.equal(captured.files.length, 1);
  assert.equal(captured.files[0].git_blob, gitBlob(bytes));
  assert.throws(() => createRevisionInventory(root, 'HEAD'), errors('RETENTION_EXACT_REVISION_REQUIRED'));
});

test('every decision has a bounded state, owner, consequence, source and demonstration', () => {
  assert.ok(validateDecisions(decisions).unresolved > 0);
  const orphan = clone(decisions); delete orphan.decisions[0].owner_issue;
  assert.throws(() => validateDecisions(orphan), errors('DECISIONS_METADATA'));
  const invented = clone(decisions); invented.decisions[0].state = 'passed-because-written';
  assert.throws(() => validateDecisions(invented), errors('DECISIONS_METADATA'));
});

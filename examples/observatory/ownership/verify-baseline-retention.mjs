import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { auditRetention, createRevisionInventory, PACKAGE_PATH, REPOSITORY_ROOT } from '../scripts/check-ownership.mjs';

// This executes the public candidate-retention comparator on original baseline
// bytes. It does not impersonate or replace the absent private export runner.
const baselinePath = path.join(REPOSITORY_ROOT, PACKAGE_PATH, 'ownership/baseline.edb8cf2.json');
const baselineBytes = await readFile(baselinePath);
const baseline = JSON.parse(baselineBytes);
assert.deepEqual(createRevisionInventory(REPOSITORY_ROOT, baseline.source_commit), baseline);
const temporary = await mkdtemp(path.join(os.tmpdir(), 'observatory-baseline-retention-'));
const rejections = [];

async function expectFailure(operation, expectedCode) {
  await assert.rejects(operation, error => error.code === 'RETENTION_FAILED' && error.details.some(detail => detail.code === expectedCode));
  rejections.push(expectedCode);
}

try {
  const archive = execFileSync('git', ['-C', REPOSITORY_ROOT, 'archive', baseline.source_commit, PACKAGE_PATH, '.github/workflows/observatory.yml'], { maxBuffer: 100 * 1024 * 1024 });
  execFileSync('tar', ['-xf', '-', '-C', temporary], { input: archive });
  const before = await auditRetention(baseline, temporary);

  const notice = path.join(temporary, PACKAGE_PATH, 'THIRD_PARTY_NOTICES.md');
  const noticeBytes = await readFile(notice);
  await rm(notice);
  await expectFailure(() => auditRetention(baseline, temporary), 'RETENTION_MISSING');
  await writeFile(notice, noticeBytes, { mode: 0o644 });

  const world = path.join(temporary, PACKAGE_PATH, 'web/assets/world.json');
  const worldBytes = await readFile(world);
  await writeFile(world, '{}\n');
  await expectFailure(() => auditRetention(baseline, temporary), 'RETENTION_CONTENT');
  await writeFile(world, worldBytes);

  const source = path.join(temporary, PACKAGE_PATH, 'web/app.js');
  await chmod(source, 0o755);
  await expectFailure(() => auditRetention(baseline, temporary), 'RETENTION_MODE');
  await chmod(source, 0o644);
  const restored = await auditRetention(baseline, temporary);

  const result = {
    schema_version: 'observatory-retention-receipt/v1', status: 'pass',
    source_commit: baseline.source_commit, source_tree: baseline.source_tree,
    inventory_sha256: createHash('sha256').update(baselineBytes).digest('hex'),
    node_version: process.version,
    command: 'node examples/observatory/ownership/verify-baseline-retention.mjs --write-report',
    evidence_level: 'local-public-candidate-comparison',
    original_baseline_retained: before.retained_files,
    rejected_regressions: rejections,
    restored_baseline_retained: restored.retained_files,
    exact_modes_and_bytes: true,
    native_exporter_executed: false,
    coordinator_ownership_approval: 'pending',
    native_adoption_qualified: false,
    limitations: [
      'Checks original public baseline bytes in disposable directories; does not execute the absent native public-export runner.',
      'Future accepted public revisions require their own immutable inventory; this historical baseline does not freeze intentional implementation changes.',
      'Actual coordinator acceptance, native manifest/overlay changes, two-pass export and configured host adoption remain #827/#861/#864.'
    ]
  };
  if (process.argv.includes('--write-report')) await writeFile(path.join(REPOSITORY_ROOT, PACKAGE_PATH, 'ownership/retention-check.json'), `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
} finally {
  await rm(temporary, { recursive: true, force: true });
}

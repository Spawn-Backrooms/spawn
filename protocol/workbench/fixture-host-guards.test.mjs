import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { A, B, C, openFixtureWorkbench } from './fixture-host.mjs';

test('openFixtureWorkbench normalizes revoked Proxy options and throwing capacity getters', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spawn-fixture-opt-'));
  try {
    const { proxy: revoked, revoke } = Proxy.revocable({}, {});
    revoke();
    assert.throws(() => openFixtureWorkbench(dir, revoked), /FIXTURE_OPTIONS/);
    const throwingCap = { get capacity() { throw new Error('cap boom'); } };
    assert.throws(() => openFixtureWorkbench(dir, throwingCap), /FIXTURE_OPTIONS/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('fixture host who() and ws() fail closed on revoked Proxy and throwing scope getters', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spawn-fixture-scope-'));
  const host = openFixtureWorkbench(dir);
  try {
    const { proxy: revoked, revoke } = Proxy.revocable({ project_ref: 'project-a', room_ref: 'room-a' }, {});
    revoke();
    const throwingScope = { get project_ref() { throw new Error('scope boom'); }, room_ref: 'room-a' };
    assert.equal(host.who(revoked), undefined);
    assert.equal(host.ws(revoked), undefined);
    assert.equal(host.who(throwingScope), undefined);
    assert.equal(host.ws(throwingScope), undefined);
  } finally {
    host.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('openFixtureWorkbench refuses an out-of-range capacity before creating any store', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spawn-fixture-cap-'));
  try {
    for (const capacity of [0, -1, 1.5, 513, '8', Number.NaN]) {
      assert.throws(() => openFixtureWorkbench(dir, { capacity }), /FIXTURE_OPTIONS/);
    }
    // The refused opens left no half-prepared topology behind: the same
    // directory still opens cleanly with a valid capacity.
    const host = openFixtureWorkbench(dir, { capacity: 2 });
    host.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the exported fixture scopes cannot be rewritten into one another', () => {
  // A/B/C are the scopes openFixtureWorkbench keys its identity and
  // workspace maps by: mutating A into B's refs before open would collapse
  // two participants into one identity and one workspace.
  for (const scope of [A, B, C]) assert.equal(Object.isFrozen(scope), true);
  assert.throws(() => { A.project_ref = B.project_ref; }, TypeError);
  assert.throws(() => { A.room_ref = B.room_ref; }, TypeError);
  assert.deepEqual({ ...A }, { project_ref: 'project-a', room_ref: 'room-a' });
});

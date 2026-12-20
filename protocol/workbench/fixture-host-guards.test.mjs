import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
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

test('close attempts every workspace and the control store even when one close throws', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spawn-fixture-close-'));
  const host = openFixtureWorkbench(dir);
  try {
    const aStore = host.ws(A).store;
    const bStore = host.ws(B).store;
    const cStore = host.ws(C).store;
    host.ws(A).close = () => { throw new Error('close boom'); };
    assert.throws(() => host.close(), /close boom/);
    // The failure of the first workspace must not strand the others or the
    // control store (whose clock now refuses, as after a clean close).
    assert.equal(bStore.closed, true);
    assert.equal(cStore.closed, true);
    assert.throws(() => host.now(), /FIXTURE_CLOCK/);
    // The failed workspace stayed reachable, so close can be retried.
    delete host.ws(A).close;
    host.close();
    assert.equal(aStore.closed, true);
  } finally {
    try { host.close(); } catch { /* already asserted above */ }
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

test('openFixtureWorkbench refuses an empty or non-string dir and unknown options before creating any store', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spawn-fixture-dir-'));
  try {
    // An empty dir would join to bare filenames in the process cwd; a
    // typo'd option would silently run at the default capacity.
    for (const badDir of ['', undefined, null, 42]) {
      assert.throws(() => openFixtureWorkbench(badDir), /FIXTURE_OPTIONS/);
    }
    for (const badOptions of [{ capcity: 2 }, { capacity: 2, typo: true }, { [Symbol('capacity')]: 2 }]) {
      assert.throws(() => openFixtureWorkbench(dir, badOptions), /FIXTURE_OPTIONS/);
    }
    // The refused opens created nothing: the same directory still opens.
    assert.deepEqual(readdirSync(dir), []);
    const host = openFixtureWorkbench(dir, { capacity: 2 });
    host.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a research envelope minted after the fixture clock advances is not already expired', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spawn-fixture-clock-'));
  const host = openFixtureWorkbench(dir);
  try {
    // The clock starts at 1000 and only moves forward; a fixed expiry of
    // 1000000 made every envelope minted at or past that time expired at
    // creation, so the authority refused it as unauthorized.
    host.advance(999000);
    assert.equal(host.now(), 1000000);
    const envelope = host.research(A, C, 'late-thread');
    assert.ok(envelope.expires_at_ms > host.now());
    assert.equal(envelope.expires_at_ms, host.now() + 999000);
  } finally {
    host.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

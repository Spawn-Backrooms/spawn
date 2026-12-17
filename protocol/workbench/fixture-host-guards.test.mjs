import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { A, C, openFixtureWorkbench } from './fixture-host.mjs';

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

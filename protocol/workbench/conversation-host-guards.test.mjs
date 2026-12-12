import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openConversationHost } from './conversation-host.mjs';

const dir = mkdtempSync(join(tmpdir(), 'spawn-conversation-host-'));
after(() => rmSync(dir, { recursive: true, force: true }));
let sequence = 0;
const path = () => join(dir, 'host-' + (sequence++) + '.sqlite');

test('openConversationHost snapshots pageSize once against a mutable getter', () => {
  let reads = 0;
  const options = { get pageSize() { reads += 1; return reads === 1 ? 4 : 2; } };
  const host = openConversationHost(path(), options);
  try {
    assert.equal(reads, 1);
    assert.equal(host.pageSize, 4);
  } finally {
    host.close();
  }
});

test('openConversationHost normalizes hostile options to FIXTURE_OPTIONS', () => {
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.throws(() => openConversationHost(path(), revoked), /FIXTURE_OPTIONS/);
  const throwing = { get pageSize() { throw new Error('boom'); } };
  assert.throws(() => openConversationHost(path(), throwing), /FIXTURE_OPTIONS/);
  for (const pageSize of [0, -1, 1.5, 101, '4', Number.NaN]) {
    // A readable but out-of-range size keeps the negotiation's own refusal.
    assert.throws(() => openConversationHost(path(), { pageSize }), /CONVERSATION_INVALID/);
  }
});

test('a hostile thrown value is normalized without inspecting it and opens no store', () => {
  const hostile = {};
  Object.defineProperty(hostile, 'message', { get() { throw new Error('message getter'); } });
  const target = path();
  let caught;
  try {
    openConversationHost(target, { get pageSize() { throw hostile; } });
  } catch (error) {
    caught = error;
  }
  assert.ok(caught instanceof Error);
  assert.notEqual(caught, hostile);
  assert.equal(caught.message, 'FIXTURE_OPTIONS');
  assert.equal(existsSync(target), false);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalJson, sha256 } from '../src/contracts.ts';
import {
  PRIVATE_AGENT_OWNER,
  PRIVATE_AGENT_PROTOCOL,
  privateAgentConversation,
  type PrivateAgentAuthority,
  type PrivateAgentBinding,
} from '../src/private-agent-contract.ts';
import { PrivateAgentBridge } from '../src/private-agent-bridge.ts';

const selector = {
  owner_id: 'owner',
  project_id: 'project',
  room_id: 'room',
  run_id: 'run',
  run_epoch: 1,
};

async function fixture() {
  const payload = {
    version: PRIVATE_AGENT_PROTOCOL,
    runtime_owner: PRIVATE_AGENT_OWNER,
    selector,
    owner_hash: await sha256('owner'),
    binding_ref: 'binding',
    conversation_id: privateAgentConversation(selector),
    delivery_key: 'delivery',
    deadline_ms: Date.now() + 120_000,
  };
  const binding: PrivateAgentBinding = {
    ...payload,
    binding_hash: await sha256(canonicalJson(payload)),
  };
  let admissions = 0;
  let stops = 0;
  const native: PrivateAgentAuthority = {
    resolve: async () => binding,
    resolveConversation: async () => binding,
    admitted: async () => {
      admissions++;
    },
    admission: async () => ({
      submissionId: 'submission',
      acceptedAt: '2026-11-23T00:00:00Z',
      uid: 'uid',
    }),
    stop: async () => {
      stops++;
    },
    execute: async () => {
      throw new Error('execute must not run from the bridge');
    },
  };
  return { native, admissions: () => admissions, stops: () => stops };
}

test('the private bridge refuses a malformed authority or conversation factory', async () => {
  const f = await fixture();
  assert.throws(
    () => new PrivateAgentBridge({} as PrivateAgentAuthority, () => {
      throw new Error('unused');
    }),
    /PRIVATE_ROOM_RUNTIME_AUTHORITY_UNAVAILABLE/,
  );
  assert.throws(
    () => new PrivateAgentBridge(f.native, undefined as never),
    /PRIVATE_ROOM_RUNTIME_CONVERSATION_UNAVAILABLE/,
  );
});

test('a throwing conversation factory surfaces a typed private error, not its raw message', async () => {
  const f = await fixture();
  const bridge = new PrivateAgentBridge(f.native, () => {
    throw new Error('PRIVATE_SENTINEL_9247');
  });
  await assert.rejects(bridge.send(selector), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error.message, 'PRIVATE_ROOM_RUNTIME_CONVERSATION_UNAVAILABLE');
    return true;
  });
  assert.equal(f.admissions(), 0);
});

test('a conversation without dispatch is refused before any admission is recorded', async () => {
  const f = await fixture();
  const bridge = new PrivateAgentBridge(f.native, () => ({
    async read() {
      return {};
    },
    async abort() {},
  }) as never);
  await assert.rejects(
    bridge.send(selector),
    /PRIVATE_ROOM_RUNTIME_CONVERSATION_UNAVAILABLE/,
  );
  assert.equal(f.admissions(), 0);
});

test('a conversation without read is refused with the typed private error', async () => {
  const f = await fixture();
  const bridge = new PrivateAgentBridge(f.native, () => ({
    async dispatch() {
      return {
        submissionId: 'submission',
        acceptedAt: '2026-11-23T00:00:00Z',
        uid: 'uid',
      };
    },
    async abort() {},
  }) as never);
  await assert.rejects(
    bridge.read(selector),
    /PRIVATE_ROOM_RUNTIME_CONVERSATION_UNAVAILABLE/,
  );
});

test('abort still stops the native run when the conversation cannot be opened', async () => {
  const f = await fixture();
  const bridge = new PrivateAgentBridge(f.native, () => {
    throw new Error('PRIVATE_SENTINEL_9247');
  });
  await assert.rejects(bridge.abort(selector), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error.message, 'PRIVATE_ROOM_RUNTIME_CONVERSATION_UNAVAILABLE');
    return true;
  });
  assert.equal(f.stops(), 1);
});

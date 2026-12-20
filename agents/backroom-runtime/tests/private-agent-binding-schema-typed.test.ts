import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalJson, sha256 } from '../src/contracts.ts';
import {
  PRIVATE_AGENT_OWNER,
  PRIVATE_AGENT_PROTOCOL,
  privateAgentConversation,
  type PrivateAgentAuthority,
} from '../src/private-agent-contract.ts';
import { PrivateAgentBridge } from '../src/private-agent-bridge.ts';
import { parsePrivateAgentBinding } from '../src/private-agent-schemas.ts';

const selector = { owner_id: 'owner', project_id: 'project', room_id: 'room', run_id: 'run', run_epoch: 1 };

async function signed(fields: Record<string, unknown>) {
  const payload = {
    version: PRIVATE_AGENT_PROTOCOL, runtime_owner: PRIVATE_AGENT_OWNER, selector,
    owner_hash: await sha256('owner'), binding_ref: 'binding',
    conversation_id: privateAgentConversation(selector), delivery_key: 'delivery',
    deadline_ms: Date.now() + 120_000, ...fields,
  };
  return { ...payload, binding_hash: await sha256(canonicalJson(payload)) };
}

test('a schema-invalid private binding fails with the typed code, not a raw ValiError', async () => {
  await parsePrivateAgentBinding(await signed({}));
  const { delivery_key: _dropped, ...missing } = await signed({});
  for (const binding of [await signed({ deadline_ms: '1' }), missing]) {
    await assert.rejects(parsePrivateAgentBinding(binding), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, 'PRIVATE_ROOM_RUNTIME_BINDING_CHANGED');
      return true;
    });
  }
  // The bridge read path surfaces the same code to its caller.
  const bad = await signed({ deadline_ms: '1' });
  const native = {
    resolve: async () => bad, admission: async () => null, admitted: async () => {}, stop: async () => {},
  } as unknown as PrivateAgentAuthority;
  const bridge = new PrivateAgentBridge(native, () => { throw new Error('no conversation'); });
  await assert.rejects(bridge.read(selector), /^Error: PRIVATE_ROOM_RUNTIME_BINDING_CHANGED$/);
});

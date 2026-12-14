import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { normalizeContext, type Tool } from '@earendil-works/pi-ai';
import { canonicalJson, sha256 } from '../src/contracts.ts';
import { nativeExecutionInstrumentation } from '../src/execution-context.ts';
import { NATIVE_RESEARCH_EMPTY_ROSTER } from '../src/native-research-contract.ts';
import {
  PRIVATE_AGENT_OWNER,
  PRIVATE_AGENT_PROTOCOL,
  PRIVATE_AGENT_MESSAGE,
  PRIVATE_AGENT_SYSTEM,
  privateAgentConversation,
  type PrivateAgentAuthority,
  type PrivateAgentBinding,
  type PrivateAgentReceipt,
} from '../src/private-agent-contract.ts';
import { privateAgentProvider } from '../src/private-agent-provider.ts';

const task = JSON.parse(
  readFileSync(new URL('./fixtures/flue-2.3.0-task.json', import.meta.url), 'utf8'),
) as Tool;

async function invokeWithDate(dateLabel: string) {
  const selector = {
    owner_id: 'owner',
    project_id: 'project',
    room_id: 'room',
    run_id: 'run',
    run_epoch: 1,
  };
  const payload = {
    version: PRIVATE_AGENT_PROTOCOL,
    runtime_owner: PRIVATE_AGENT_OWNER,
    selector,
    owner_hash: await sha256('owner'),
    binding_ref: 'binding',
    conversation_id: privateAgentConversation(selector),
    delivery_key: 'delivery',
    deadline_ms: 2_000_000,
  };
  const binding: PrivateAgentBinding = {
    ...payload,
    binding_hash: await sha256(canonicalJson(payload)),
  };
  const receipt: PrivateAgentReceipt = {
    version: PRIVATE_AGENT_PROTOCOL,
    binding_hash: binding.binding_hash,
    state: 'succeeded',
    result_ref: await sha256('result'),
  };
  let effects = 0;
  const native: PrivateAgentAuthority = {
    resolve: async () => binding,
    resolveConversation: async () => binding,
    admitted: async () => {},
    admission: async () => null,
    stop: async () => {},
    execute: async () => {
      effects++;
      return structuredClone(receipt);
    },
  };
  const provider = privateAgentProvider(() => native);
  const model = provider.getModels()[0];
  const context = normalizeContext({
    systemPrompt:
      PRIVATE_AGENT_SYSTEM +
      '\n\n' +
      NATIVE_RESEARCH_EMPTY_ROSTER +
      '\n\nDate: ' +
      dateLabel,
    tools: [structuredClone(task)],
    messages: [{ role: 'user', content: PRIVATE_AGENT_MESSAGE, timestamp: 0 }],
  });
  const result = await nativeExecutionInstrumentation().interceptor(
    { type: 'model', turnId: 'transient' },
    { instanceId: binding.conversation_id },
    () => provider.streamSimple(model, context, {}).result(),
  );
  return { result, effects };
}

// The sealed system prompt ends in a framework date label. A shape-only
// check accepted nonexistent dates and wrong weekdays as that date,
// unlike the calendar check research-wire/research-contracts apply.
test('private runtime refuses a nonexistent or mislabelled prompt date', async () => {
  for (const label of [
    'Xyz, Abc 99, 9999',
    'Mon, Feb 30, 2026',
    'Mon, Nov 31, 2026',
    'Sat, Feb 29, 2025',
    'Tue, Nov 23, 2026',
  ]) {
    const { result, effects } = await invokeWithDate(label);
    assert.equal(result.stopReason, 'error', label);
    assert.equal(result.errorMessage, 'PRIVATE_ROOM_RUNTIME_UNAVAILABLE', label);
    assert.equal(effects, 0, label);
  }
});

test('private runtime still accepts real prompt dates', async () => {
  for (const label of ['Mon, Nov 23, 2026', 'Thu, Feb 29, 2024']) {
    const { result, effects } = await invokeWithDate(label);
    assert.equal(result.stopReason, 'stop', label);
    assert.equal(effects, 1, label);
  }
});

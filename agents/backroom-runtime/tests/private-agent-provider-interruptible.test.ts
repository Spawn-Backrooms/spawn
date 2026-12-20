import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import {
  normalizeContext,
  type SimpleStreamOptions,
  type Tool,
} from '@earendil-works/pi-ai';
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
} from '../src/private-agent-contract.ts';
import { privateAgentProvider } from '../src/private-agent-provider.ts';

const task = JSON.parse(
  readFileSync(
    new URL('./fixtures/flue-2.3.0-task.json', import.meta.url),
    'utf8',
  ),
) as Tool;

async function hangingFixture(deadlineMs: number) {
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
    deadline_ms: deadlineMs,
  };
  const binding: PrivateAgentBinding = {
    ...payload,
    binding_hash: await sha256(canonicalJson(payload)),
  };
  const native: PrivateAgentAuthority = {
    resolve: async () => binding,
    resolveConversation: async () => binding,
    admitted: async () => {},
    admission: async () => null,
    stop: async () => {},
    // The authority never settles: only the deadline/abort bound on the
    // wait itself can close the turn.
    execute: () => new Promise(() => {}),
  };
  const provider = privateAgentProvider(() => native),
    model = provider.getModels()[0],
    instrumentation = nativeExecutionInstrumentation();
  const context = normalizeContext({
    systemPrompt:
      PRIVATE_AGENT_SYSTEM +
      '\n\n' +
      NATIVE_RESEARCH_EMPTY_ROSTER +
      '\n\nDate: Mon, Nov 23, 2026',
    tools: [structuredClone(task)],
    messages: [
      { role: 'user', content: PRIVATE_AGENT_MESSAGE, timestamp: 0 },
    ],
  });
  const invoke = (options?: SimpleStreamOptions) =>
    instrumentation.interceptor(
      { type: 'model', turnId: 'transient' },
      { instanceId: binding.conversation_id },
      () => provider.streamSimple(model, context, options ?? {}).result(),
    );
  return { invoke };
}

test('a hung private authority is cut off at the binding deadline', async () => {
  const f = await hangingFixture(Date.now() + 50);
  const output = await f.invoke();
  assert.equal(output.stopReason, 'error');
});

test('a hung private authority is cut off when the caller aborts', async () => {
  const f = await hangingFixture(Date.now() + 120_000);
  const controller = new AbortController();
  const pending = f.invoke({ signal: controller.signal });
  setTimeout(() => controller.abort(), 20);
  const output = await pending;
  assert.equal(output.stopReason, 'error');
});

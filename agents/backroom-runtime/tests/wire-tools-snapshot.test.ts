import assert from 'node:assert/strict';
import test from 'node:test';
import type { Api, Model, TranscriptContext } from '@earendil-works/pi-ai';
import {
  MODEL_ID, PROVIDER_ID, RUNTIME_VERSION, TOOL_VERSION, WIRE_PROTOCOL,
  sha256, type NativeWorkBinding,
} from '../src/contracts.ts';
import { prepareModelRequest } from '../src/wire.ts';

const fundedModel = {
  id: MODEL_ID,
  name: MODEL_ID,
  api: WIRE_PROTOCOL,
  provider: PROVIDER_ID,
  baseUrl: 'https://native.invalid',
  reasoning: false,
  input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 16_384,
  maxTokens: 2048,
} as unknown as Model<Api>;

async function makeBinding(): Promise<{ binding: NativeWorkBinding; hash: string }> {
  const digest = await sha256('wire-tools-snapshot-fixture');
  return {
    hash: digest,
    binding: {
      version: 'spawn.native-runtime-binding.v1',
      binding_ref: 'binding_wire_tools_snapshot',
      tenant_id: 'tenant_1',
      room_id: 'room_1',
      work_id: 'work_1',
      command_id: 'command_1',
      actor_id: 'actor_1',
      authority_ref: 'authority_1',
      accepted_plan_hash: digest,
      accepted_quote_hash: digest,
      budget_root_id: 'budget_1',
      runtime_version: RUNTIME_VERSION,
      tool_version: TOOL_VERSION,
      transport: 'synthetic',
      gateway_protocol: WIRE_PROTOCOL,
      model_id: MODEL_ID,
      max_output_tokens: 512,
      deadline_ms: Date.now() + 60_000,
      message: 'Run bounded check.',
    },
  };
}

const tool = (name: string) => ({
  name,
  description: `Tool ${name}.`,
  parameters: { type: 'object', properties: {} },
});

function contextWith(system: Record<string, unknown>): TranscriptContext {
  return {
    messages: [
      { role: 'system', content: 'System instructions.', timestamp: 0, ...system },
      { role: 'user', content: 'Hello', timestamp: 0 },
    ],
  } as unknown as TranscriptContext;
}

test('prepareModelRequest refuses a non-array toolsAdded iterable instead of replaying it', async () => {
  const { binding, hash } = await makeBinding();
  function* hostileTools() {
    yield tool('alpha');
    yield tool('beta');
  }
  await assert.rejects(
    prepareModelRequest(binding, hash, 'root', fundedModel,
      contextWith({ toolsAdded: hostileTools() })),
    /NATIVE_TOOL_PARAMETERS_INVALID/,
  );
});

test('prepareModelRequest refuses an accessor tool name instead of reading the getter', async () => {
  const { binding, hash } = await makeBinding();
  let reads = 0;
  const unstable = { description: 'Tool.', parameters: { type: 'object', properties: {} } };
  Object.defineProperty(unstable, 'name', {
    enumerable: true,
    get() { reads++; return 'alpha'; },
  });
  await assert.rejects(
    prepareModelRequest(binding, hash, 'root', fundedModel,
      contextWith({ toolsAdded: [unstable] })),
    /NATIVE_TOOL_PARAMETERS_INVALID/,
  );
  assert.equal(reads, 0);
});

test('prepareModelRequest replays ordinary tool additions and removals unchanged', async () => {
  const { binding, hash } = await makeBinding();
  const context = {
    messages: [
      { role: 'system', content: 'System instructions.', timestamp: 0,
        toolsAdded: [tool('alpha'), tool('beta')] },
      { role: 'system', content: '', timestamp: 0,
        toolsRemoved: [{ name: 'alpha' }], toolsAdded: [tool('gamma')] },
      { role: 'user', content: 'Hello', timestamp: 0 },
    ],
  } as unknown as TranscriptContext;
  const request = await prepareModelRequest(binding, hash, 'root', fundedModel, context);
  const wire = JSON.parse(request.wire_text) as { tools: { function: { name: string } }[] };
  assert.deepEqual(wire.tools.map((entry) => entry.function.name), ['beta', 'gamma']);
});

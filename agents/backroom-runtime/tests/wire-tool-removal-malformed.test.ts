import assert from 'node:assert/strict';
import test from 'node:test';
import type { Api, Model } from '@earendil-works/pi-ai';
import {
  MODEL_ID, PROVIDER_ID, RUNTIME_VERSION, TOOL_VERSION, WIRE_PROTOCOL,
  sha256, type NativeWorkBinding,
} from '../src/contracts.ts';
import { prepareModelRequest } from '../src/wire.ts';

const model = {
  id: MODEL_ID, name: MODEL_ID, api: WIRE_PROTOCOL, provider: PROVIDER_ID,
  baseUrl: 'https://native.invalid', reasoning: false, input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 16_384, maxTokens: 2048,
} as unknown as Model<Api>;

async function fixture(toolsRemoved: unknown) {
  const digest = await sha256('wire-tool-removal-fixture');
  const binding: NativeWorkBinding = {
    version: 'spawn.native-runtime-binding.v1', binding_ref: 'binding_tool_removal',
    tenant_id: 'tenant_1', room_id: 'room_1', work_id: 'work_1', command_id: 'command_1',
    actor_id: 'actor_1', authority_ref: 'authority_1', accepted_plan_hash: digest,
    accepted_quote_hash: digest, budget_root_id: 'budget_1', runtime_version: RUNTIME_VERSION,
    tool_version: TOOL_VERSION, transport: 'synthetic', gateway_protocol: WIRE_PROTOCOL,
    model_id: MODEL_ID, max_output_tokens: 512, deadline_ms: Date.now() + 60_000,
    message: 'Run bounded check.',
  };
  const context = {
    messages: [
      {
        role: 'system', content: 'System instructions.', timestamp: 0,
        toolsAdded: [{ name: 'native_read_v1', description: 'desc', parameters: { type: 'object' } }],
      },
      { role: 'system', content: '', timestamp: 1, toolsRemoved },
      { role: 'user', content: 'Hello', timestamp: 2 },
    ],
  };
  return { binding, hash: digest, context };
}

test('a well-formed tool removal takes the tool off the wire', async () => {
  const { binding, hash, context } = await fixture([{ name: 'native_read_v1' }]);
  const request = await prepareModelRequest(binding, hash, 'root', model, context as never);
  assert.equal('tools' in JSON.parse(request.wire_text), false);
});

test('a malformed tool removal is refused instead of silently keeping the tool', async () => {
  for (const toolsRemoved of [
    [{ name: 123 }],
    [{}],
    'native_read_v1',
    [{ name: '' }],
    [null],
  ]) {
    const { binding, hash, context } = await fixture(toolsRemoved);
    await assert.rejects(
      prepareModelRequest(binding, hash, 'root', model, context as never),
      /^Error: NATIVE_TOOL_(NAME|PARAMETERS)_INVALID$/,
      `toolsRemoved ${JSON.stringify(toolsRemoved)} must be refused`,
    );
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeContext, type Api, type Model, type TranscriptContext } from '@earendil-works/pi-ai';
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

test('prepareModelRequest refuses two tool declarations with the same name', async () => {
  const digest = await sha256('wire-duplicate-tool-fixture');
  const binding: NativeWorkBinding = {
    version: 'spawn.native-runtime-binding.v1', binding_ref: 'binding_wire_dup_tool',
    tenant_id: 'tenant_1', room_id: 'room_1', work_id: 'work_1', command_id: 'command_1',
    actor_id: 'actor_1', authority_ref: 'authority_1', accepted_plan_hash: digest,
    accepted_quote_hash: digest, budget_root_id: 'budget_1', runtime_version: RUNTIME_VERSION,
    tool_version: TOOL_VERSION, transport: 'synthetic', gateway_protocol: WIRE_PROTOCOL,
    model_id: MODEL_ID, max_output_tokens: 512, deadline_ms: Date.now() + 60_000,
    message: 'Run bounded check.',
  };
  const tool = (description: string) => ({
    name: 'native_read_v1', description, parameters: { type: 'object' } as never,
  });
  // Identical duplicates and same-name/different-schema declarations alike:
  // a tool call names only the function, so either pair is ambiguous on the wire.
  for (const tools of [[tool('read'), tool('read')], [tool('read'), tool('read other')]]) {
    const context = normalizeContext({ tools, messages: [{ role: 'user', content: 'Hi', timestamp: 0 }] });
    await assert.rejects(
      prepareModelRequest(binding, digest, 'root', model, context),
      /NATIVE_TOOL_NAME_INVALID/,
    );
  }
  const distinct = normalizeContext({
    tools: [tool('read'), { ...tool('write'), name: 'native_write_v1' }],
    messages: [{ role: 'user', content: 'Hi', timestamp: 0 }],
  });
  const request = await prepareModelRequest(binding, digest, 'root', model, distinct);
  assert.match(request.wire_text, /native_write_v1/);
  // A later batch replacing a tool is the transcript format's update path.
  const replaced = {
    messages: [
      { role: 'system', content: 'System instructions.', toolsAdded: [tool('read v1')], timestamp: 0 },
      { role: 'system', content: 'System instructions.', toolsAdded: [tool('read v2')], timestamp: 0 },
      { role: 'user', content: 'Hi', timestamp: 0 },
    ],
  } as unknown as TranscriptContext;
  const replacedRequest = await prepareModelRequest(binding, digest, 'root', model, replaced);
  assert.match(replacedRequest.wire_text, /read v2/);
  assert.doesNotMatch(replacedRequest.wire_text, /read v1/);
});

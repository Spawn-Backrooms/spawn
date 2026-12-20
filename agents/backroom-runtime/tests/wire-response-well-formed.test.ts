import assert from 'node:assert/strict';
import test from 'node:test';
import type { Api, Model } from '@earendil-works/pi-ai';
import { MODEL_ID, PROVIDER_ID, WIRE_PROTOCOL } from '../src/contracts.ts';
import { assistantFromResponse } from '../src/wire.ts';

const model = {
  id: MODEL_ID, name: MODEL_ID, api: WIRE_PROTOCOL, provider: PROVIDER_ID,
  baseUrl: 'https://native.invalid', reasoning: false, input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 16_384, maxTokens: 2048,
} as unknown as Model<Api>;

const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
const textResponse = (message: Record<string, unknown>) => JSON.stringify({
  id: 'gen_1', model: MODEL_ID,
  choices: [{ message: { role: 'assistant', ...message }, finish_reason: 'stop' }],
  usage,
});
const toolResponse = (argsText: string) => JSON.stringify({
  id: 'gen_1', model: MODEL_ID,
  choices: [{
    message: {
      role: 'assistant', content: null,
      tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'lookup', arguments: argsText } }],
    },
    finish_reason: 'tool_calls',
  }],
  usage,
});

test('assistantFromResponse refuses reply text with no UTF-8 encoding', () => {
  assert.throws(
    () => assistantFromResponse(textResponse({ content: 'bad \ud800 text' }), model, 200),
    /NATIVE_RESPONSE_INVALID/,
  );
  assert.throws(
    () => assistantFromResponse(textResponse({ content: null, refusal: 'no \udc00' }), model, 200),
    /NATIVE_RESPONSE_INVALID/,
  );
});

test('assistantFromResponse refuses tool arguments with no UTF-8 encoding', () => {
  assert.throws(
    () => assistantFromResponse(toolResponse('{"query":"bad \\ud800"}'), model, 200),
    /NATIVE_TOOL_ARGUMENTS_INVALID/,
  );
  assert.throws(
    () => assistantFromResponse(toolResponse('{"\\ud801":1}'), model, 200),
    /NATIVE_TOOL_ARGUMENTS_INVALID/,
  );
  assert.throws(
    () => assistantFromResponse(toolResponse('{"nested":[{"deep":"\\udfff"}]}'), model, 200),
    /NATIVE_TOOL_ARGUMENTS_INVALID/,
  );
});

test('assistantFromResponse accepts well-formed reply text and arguments', () => {
  const reply = assistantFromResponse(textResponse({ content: 'héllo 𝄞' }), model, 200);
  assert.deepEqual(reply.content, [{ type: 'text', text: 'héllo 𝄞' }]);
  const call = assistantFromResponse(toolResponse('{"query":"héllo 𝄞"}'), model, 200);
  assert.deepEqual(call.content, [{ type: 'toolCall', id: 'call_1', name: 'lookup', arguments: { query: 'héllo 𝄞' } }]);
});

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

const response = (usage: Record<string, unknown>) => JSON.stringify({
  id: 'gen_1', model: MODEL_ID,
  choices: [{ message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }],
  usage,
});

test('assistantFromResponse refuses a completion larger than the model context window', () => {
  assert.throws(
    () => assistantFromResponse(response({ prompt_tokens: 10, completion_tokens: 16_385, total_tokens: 16_395 }), model, 200),
    /NATIVE_USAGE_REQUIRED/,
  );
  assert.throws(
    () => assistantFromResponse(response({ prompt_tokens: 10, completion_tokens: 1_000_000_000_000, total_tokens: 1_000_000_000_010 }), model, 200),
    /NATIVE_USAGE_REQUIRED/,
  );
});

test('assistantFromResponse accepts a completion within the model context window', () => {
  const exact = assistantFromResponse(
    response({ prompt_tokens: 10, completion_tokens: 16_384, total_tokens: 16_394 }), model, 200);
  assert.equal(exact.usage.output, 16_384);
  // The prompt bound is unchanged: a prompt at the window with a small
  // completion stays accepted, as wire-usage-total.test.ts pins.
  const promptAtWindow = assistantFromResponse(
    response({ prompt_tokens: 16_384, completion_tokens: 5, total_tokens: 16_389 }), model, 200);
  assert.equal(promptAtWindow.usage.input, 16_384);
});

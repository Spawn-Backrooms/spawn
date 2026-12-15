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

const response = (content: string | null, promptTokens: number, completionTokens: number) => JSON.stringify({
  id: 'gen_1', model: MODEL_ID,
  choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
  usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: promptTokens + completionTokens },
});

test('assistantFromResponse rejects zero prompt tokens for a funded call', () => {
  // Every dispatched request carries at least one non-system turn
  // (prepareModelRequest refuses a system-only context), so a recorded
  // usage claiming the prompt cost zero tokens is false accounting
  // evidence, the mirror of the zero-completion-token refusal.
  assert.throws(() => assistantFromResponse(response('hi', 0, 5), model, 200), /NATIVE_USAGE_REQUIRED/);
  assert.throws(() => assistantFromResponse(response(null, 0, 0), model, 200), /NATIVE_USAGE_REQUIRED/);
});

test('assistantFromResponse accepts positive prompt tokens, including an empty completion', () => {
  assert.equal(assistantFromResponse(response('hi', 1, 5), model, 200).usage.input, 1);
  assert.equal(assistantFromResponse(response(null, 100, 0), model, 200).usage.input, 100);
});

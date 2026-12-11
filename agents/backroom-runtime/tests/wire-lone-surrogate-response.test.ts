import assert from 'node:assert/strict';
import test from 'node:test';
import type { Api, Model } from '@earendil-works/pi-ai';
import { MODEL_ID, PROVIDER_ID, WIRE_PROTOCOL } from '../src/contracts.ts';
import { assistantFromResponse } from '../src/wire.ts';

const model = {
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

function body(message: Record<string, unknown>, finishReason = 'stop'): string {
  return JSON.stringify({
    id: 'provider_original',
    model: MODEL_ID,
    choices: [{ message: { role: 'assistant', ...message }, finish_reason: finishReason }],
    usage: { prompt_tokens: 1, completion_tokens: 2 },
  });
}

// The recorded response text is ASCII when a lone surrogate arrives as a JSON
// escape, so its hash verifies; JSON.parse then materializes a string with no
// UTF-8 encoding, and distinct lone surrogates collapse to U+FFFD downstream.
test('assistantFromResponse rejects lone surrogates in assistant content', () => {
  assert.throws(
    () => assistantFromResponse(body({ content: 'bad\ud800text' }), model),
    /NATIVE_RESPONSE_INVALID/,
  );
  assert.throws(
    () => assistantFromResponse(body({ content: 'bad\udffftext' }), model),
    /NATIVE_RESPONSE_INVALID/,
  );
  const overflow = assistantFromResponse(JSON.stringify({
    id: 'provider\ud800',
    error: { code: 'context_length_exceeded' },
  }), model, 400);
  assert.equal(overflow.responseId, undefined);
});

test('assistantFromResponse rejects lone surrogates nested in tool arguments', () => {
  const call = (args: unknown) => body({
    content: null,
    tool_calls: [{
      type: 'function',
      id: 'call_1',
      function: { name: 'do_thing', arguments: JSON.stringify(args) },
    }],
  }, 'tool_calls');
  assert.throws(
    () => assistantFromResponse(call({ note: 'x\udfff' }), model),
    /NATIVE_TOOL_ARGUMENTS_INVALID/,
  );
  assert.throws(
    () => assistantFromResponse(call({ nested: ['ok', '\ud800'] }), model),
    /NATIVE_TOOL_ARGUMENTS_INVALID/,
  );
  assert.throws(
    () => assistantFromResponse(call({ ['key\ud800']: 'value' }), model),
    /NATIVE_TOOL_ARGUMENTS_INVALID/,
  );
});

test('assistantFromResponse still accepts well-formed astral text and arguments', () => {
  const message = assistantFromResponse(body({
    content: 'rocket \u{1f680}',
    tool_calls: [{
      type: 'function',
      id: 'call_1',
      function: { name: 'do_thing', arguments: JSON.stringify({ note: '\u{1f600}' }) },
    }],
  }, 'tool_calls'), model);
  assert.equal(message.content[0]?.type, 'text');
  assert.equal(message.content[1]?.type, 'toolCall');
});

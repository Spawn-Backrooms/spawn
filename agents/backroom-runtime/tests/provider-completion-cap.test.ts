import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeContext } from '@earendil-works/pi-ai';
import {
  MODEL_ID, WIRE_PROTOCOL, bindingIdentity, sha256, type NativeAuthority,
} from '../src/contracts.ts';
import { nativeExecutionInstrumentation } from '../src/execution-context.ts';
import { nativeFundedProvider } from '../src/provider.ts';
import { fixtureBinding } from './native-fixture.ts';

// The wire sent for a binding caps generation at max_output_tokens (further
// lowered by any caller maxTokens). A recorded response reporting more
// completion tokens than that cap cannot describe the authorized call, yet
// its usage was recorded as the accounting evidence for the spend.
async function replyFor(completionTokens: number, callerMaxTokens?: number) {
  const binding = await fixtureBinding('completion_cap', { max_output_tokens: 512 });
  const identity = await bindingIdentity(binding);
  const responseText = JSON.stringify({
    id: 'gen_completion_cap', model: MODEL_ID,
    choices: [{ message: { role: 'assistant', content: 'done' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 100, completion_tokens: completionTokens },
  });
  const authority = {
    resolveConversation: async () => binding,
    executeModel: async (request: { request_key: string; wire_sha256: string }) => ({
      protocol: WIRE_PROTOCOL, request_key: request.request_key, wire_sha256: request.wire_sha256,
      operation_id: 'op_1', operation_ordinal: 0, hold_ref: 'hold_1', state: 'recorded',
      provenance: 'synthetic', http_status: 200, response_text: responseText,
      response_sha256: await sha256(responseText), provider_request_id: 'gen_completion_cap',
      receipt_ref: 'receipt_1', cost_micro_usd: '0', accounting: 'settled',
    }),
  } as unknown as NativeAuthority;
  const provider = nativeFundedProvider(() => authority);
  const model = provider.getModels().find(item => item.id === MODEL_ID)!;
  const context = normalizeContext({
    systemPrompt: 'Sealed task',
    messages: [{ role: 'user', content: 'hello', timestamp: 100 }],
  });
  return nativeExecutionInstrumentation().interceptor!(
    { type: 'model', turnId: 'completion-cap' } as never,
    { instanceId: identity.conversation_id } as never,
    async () => provider.streamSimple(model, context,
      callerMaxTokens === undefined ? {} : { maxTokens: callerMaxTokens }).result(),
  );
}

test('a recorded response reporting completion above the binding cap is refused', async () => {
  const reply = await replyFor(513);
  assert.equal(reply.stopReason, 'error');
  assert.equal(reply.errorMessage, 'NATIVE_USAGE_REQUIRED');
});

test('a recorded response at the binding cap still completes', async () => {
  const reply = await replyFor(512);
  assert.equal(reply.stopReason, 'stop');
  assert.equal(reply.usage.output, 512);
});

test('a recorded response above a lower caller limit is refused, at that limit it completes', async () => {
  const over = await replyFor(129, 128);
  assert.equal(over.stopReason, 'error');
  assert.equal(over.errorMessage, 'NATIVE_USAGE_REQUIRED');
  const at = await replyFor(128, 128);
  assert.equal(at.stopReason, 'stop');
  assert.equal(at.usage.output, 128);
});

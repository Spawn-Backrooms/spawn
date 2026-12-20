import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeContext } from '@earendil-works/pi-ai';
import {
  MODEL_ID, WIRE_PROTOCOL, bindingIdentity, sha256, type NativeAuthority,
} from '../src/contracts.ts';
import { nativeExecutionInstrumentation } from '../src/execution-context.ts';
import { nativeFundedProvider } from '../src/provider.ts';
import { fixtureBinding } from './native-fixture.ts';

// The prepared wire is the authorized call: it names the tools offered on
// this call (or none, under tool_choice "none"). A recorded response calling
// a tool the wire never offered cannot describe that call, yet it was
// delivered as a toolUse turn naming a registered agent tool.
async function replyFor(options: {
  offered?: string[];
  toolChoice?: 'auto' | 'none';
  called: string;
}) {
  const binding = await fixtureBinding('tool_offered', { max_output_tokens: 512 });
  const identity = await bindingIdentity(binding);
  const responseText = JSON.stringify({
    id: 'gen_tool_offered', model: MODEL_ID,
    choices: [{
      message: {
        role: 'assistant', content: null,
        tool_calls: [{
          id: 'call_1', type: 'function',
          function: { name: options.called, arguments: '{"evidence_ref":"ev_1"}' },
        }],
      },
      finish_reason: 'tool_calls',
    }],
    usage: { prompt_tokens: 100, completion_tokens: 20 },
  });
  const authority = {
    resolveConversation: async () => binding,
    executeModel: async (request: { request_key: string; wire_sha256: string }) => ({
      protocol: WIRE_PROTOCOL, request_key: request.request_key, wire_sha256: request.wire_sha256,
      operation_id: 'op_1', operation_ordinal: 0, hold_ref: 'hold_1', state: 'recorded',
      provenance: 'synthetic', http_status: 200, response_text: responseText,
      response_sha256: await sha256(responseText), provider_request_id: 'gen_tool_offered',
      receipt_ref: 'receipt_1', cost_micro_usd: '0', accounting: 'settled',
    }),
  } as unknown as NativeAuthority;
  const provider = nativeFundedProvider(() => authority);
  const model = provider.getModels().find(item => item.id === MODEL_ID)!;
  const context = normalizeContext({
    systemPrompt: 'Sealed task',
    ...(options.offered?.length
      ? {
          tools: options.offered.map(name => ({
            name, description: 'desc', parameters: { type: 'object' } as never,
          })),
        }
      : {}),
    messages: [{ role: 'user', content: 'hello', timestamp: 100 }],
  });
  return nativeExecutionInstrumentation().interceptor!(
    { type: 'model', turnId: 'tool-offered' } as never,
    { instanceId: identity.conversation_id } as never,
    async () => provider.streamSimple(model, context,
      options.toolChoice === undefined ? {} : { toolChoice: options.toolChoice }).result(),
  );
}

test('a recorded call to a tool the wire never offered is refused', async () => {
  const reply = await replyFor({ called: 'native_read_v1' });
  assert.equal(reply.stopReason, 'error');
  assert.equal(reply.errorMessage, 'NATIVE_TOOL_CALL_NOT_OFFERED');
});

test('a recorded call under tool_choice none is refused even when offered', async () => {
  const reply = await replyFor({
    offered: ['native_read_v1'], toolChoice: 'none', called: 'native_read_v1',
  });
  assert.equal(reply.stopReason, 'error');
  assert.equal(reply.errorMessage, 'NATIVE_TOOL_CALL_NOT_OFFERED');
});

test('a recorded call to an offered tool still completes as toolUse', async () => {
  const reply = await replyFor({
    offered: ['native_read_v1'], toolChoice: 'auto', called: 'native_read_v1',
  });
  assert.equal(reply.stopReason, 'toolUse');
});

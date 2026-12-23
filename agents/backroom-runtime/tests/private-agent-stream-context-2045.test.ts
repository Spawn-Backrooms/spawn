import assert from 'node:assert/strict';
import test from 'node:test';
import { privateAgentProvider } from '../src/private-agent-provider.ts';

test('a private-agent stream opened without an execution context ends as an error result', async () => {
  const provider = privateAgentProvider(() => {
    throw new Error('authority must not be reached without a context');
  });
  const model = provider.getModels()[0];
  assert.ok(model);
  // No nativeExecutionInstrumentation interceptor wraps this call, so there
  // is no execution context: stream() must still return a stream whose
  // result is the provider's error message, not throw synchronously.
  const result = await provider
    .streamSimple(model, { messages: [] } as never, {})
    .result();
  assert.equal(result.stopReason, 'error');
  assert.equal(result.errorMessage, 'PRIVATE_ROOM_RUNTIME_UNAVAILABLE');
});

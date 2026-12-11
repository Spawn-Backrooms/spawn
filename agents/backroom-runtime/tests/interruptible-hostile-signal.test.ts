import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeContext } from '@earendil-works/pi-ai';
import { MODEL_ID, bindingIdentity, interruptible, type NativeAuthority } from '../src/contracts.ts';
import { nativeExecutionInstrumentation } from '../src/execution-context.ts';
import { nativeFundedProvider } from '../src/provider.ts';
import { fixtureBinding } from './native-fixture.ts';

// A signal is caller-supplied (pi-ai forwards stream options), so a broken or
// hostile AbortSignal stand-in must fail closed with the abort code. It must
// never throw out of a promise callback, which would leave the funded turn
// unsettled forever, or leak the deadline timer.
const hostile = (overrides: Record<string, unknown>) => ({
  aborted: false,
  addEventListener() {},
  removeEventListener() {},
  ...overrides,
}) as unknown as AbortSignal;

test('interruptible still settles when removeEventListener throws', async () => {
  const signal = hostile({ removeEventListener() { throw new Error('boom'); } });
  const outcome = await Promise.race([
    interruptible(Promise.resolve('done'), Date.now() + 60_000, signal),
    new Promise<string>(resolve => setTimeout(() => resolve('HUNG'), 300)),
  ]);
  assert.equal(outcome, 'done');
});

test('interruptible rejects as aborted when addEventListener throws', async () => {
  const signal = hostile({ addEventListener() { throw new Error('boom'); } });
  await assert.rejects(
    interruptible(new Promise(() => {}), Date.now() + 60_000, signal),
    /NATIVE_MODEL_ABORTED/,
  );
});

test('interruptible rejects as aborted when reading aborted throws', async () => {
  const signal = hostile({});
  Object.defineProperty(signal, 'aborted', { get() { throw new Error('boom'); } });
  await assert.rejects(
    interruptible(Promise.resolve('done'), Date.now() + 60_000, signal),
    /NATIVE_MODEL_ABORTED/,
  );
});

test('nativeFundedProvider fails closed instead of hanging on a signal that refuses listeners', async () => {
  const binding = await fixtureBinding('hostile_signal');
  const identity = await bindingIdentity(binding);
  const native = {
    resolveConversation: () => new Promise(() => {}),
    executeModel: async () => ({}),
  } as unknown as NativeAuthority;
  const provider = nativeFundedProvider(() => native);
  const model = provider.getModels().find(item => item.id === MODEL_ID)!;
  const context = normalizeContext({
    systemPrompt: 'Sealed task',
    messages: [{ role: 'user', content: 'hello', timestamp: 100 }],
  });
  const signal = hostile({ addEventListener() { throw new Error('boom'); } });
  const reply = await Promise.race([
    nativeExecutionInstrumentation().interceptor!(
      { type: 'model', turnId: 'hostile-signal' } as never,
      { instanceId: identity.conversation_id } as never,
      async () => provider.streamSimple(model, context, { signal }).result(),
    ),
    new Promise<'timeout'>(resolve => setTimeout(() => resolve('timeout'), 300)),
  ]);
  assert.notEqual(reply, 'timeout');
  if (reply !== 'timeout') {
    assert.equal(reply.stopReason, 'aborted');
    assert.equal(reply.errorMessage, 'NATIVE_MODEL_ABORTED');
  }
});

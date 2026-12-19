import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeContext } from '@earendil-works/pi-ai';
import { MODEL_ID, bindingIdentity, interruptible, type NativeAuthority } from '../src/contracts.ts';
import { nativeExecutionInstrumentation } from '../src/execution-context.ts';
import { nativeFundedProvider } from '../src/provider.ts';
import { nativeResearchConversation, type NativeResearchAuthority } from '../src/native-research-contract.ts';
import { nativeResearchProvider } from '../src/research-provider.ts';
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

const throwingAborted = () => {
  const signal = hostile({});
  Object.defineProperty(signal, 'aborted', { get() { throw new Error('boom'); } });
  return signal;
};

test('nativeFundedProvider entry preflight fails closed when reading aborted throws', async () => {
  // The entry path reads signal.aborted before the guarded helpers; a
  // throwing getter there must still surface as the abort outcome, not
  // NATIVE_PROVIDER_FAILED, and must not reach the authority.
  const binding = await fixtureBinding('hostile_signal_entry');
  const identity = await bindingIdentity(binding);
  let resolveCalls = 0;
  const native = {
    resolveConversation: async () => { resolveCalls += 1; return binding; },
    executeModel: async () => ({}),
  } as unknown as NativeAuthority;
  const provider = nativeFundedProvider(() => native);
  const model = provider.getModels().find(item => item.id === MODEL_ID)!;
  const context = normalizeContext({
    systemPrompt: 'Sealed task',
    messages: [{ role: 'user', content: 'hello', timestamp: 100 }],
  });
  const reply = await nativeExecutionInstrumentation().interceptor!(
    { type: 'model', turnId: 'hostile-signal-entry' } as never,
    { instanceId: identity.conversation_id } as never,
    async () => provider.streamSimple(model, context, { signal: throwingAborted() }).result(),
  );
  assert.equal(reply.stopReason, 'aborted');
  assert.equal(reply.errorMessage, 'NATIVE_MODEL_ABORTED');
  assert.equal(resolveCalls, 0);
});

test('nativeResearchProvider entry preflight fails closed when reading aborted throws', async () => {
  const selector = { owner_id: 'hostile_owner', project_id: 'hostile_project', run_id: 'hostile_run' };
  let resolveCalls = 0;
  const native = {
    resolveConversation: async () => { resolveCalls += 1; return {}; },
    executeModel: async () => ({}),
  } as unknown as NativeResearchAuthority;
  const provider = nativeResearchProvider(() => native);
  const model = provider.getModels()[0]!;
  const reply = await nativeExecutionInstrumentation().interceptor!(
    { type: 'model', turnId: 'hostile-research-entry' } as never,
    { instanceId: nativeResearchConversation(selector) } as never,
    async () => provider.streamSimple(model, normalizeContext({ messages: [] }), { signal: throwingAborted() }).result(),
  );
  assert.equal(reply.stopReason, 'aborted');
  assert.equal(reply.errorMessage, 'NATIVE_RESEARCH_ABORTED');
  assert.equal(resolveCalls, 0);
});

test('interruptible rejects when the abort becomes visible during listener registration', async () => {
  // The stand-in flips `aborted` inside addEventListener without invoking
  // the listener: registration succeeded, so only a recheck after it can
  // observe the abort before the deadline.
  const signal = hostile({});
  let aborted = false;
  Object.defineProperty(signal, 'aborted', { get: () => aborted });
  signal.addEventListener = () => { aborted = true; };
  await assert.rejects(
    interruptible(new Promise(() => {}), Date.now() + 60_000, signal),
    /NATIVE_MODEL_ABORTED/,
  );
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeContext } from '@earendil-works/pi-ai';
import { nativeExecutionInstrumentation } from '../src/execution-context.ts';
import { nativeFundedProvider } from '../src/provider.ts';
import { nativeResearchProvider } from '../src/research-provider.ts';
import type { NativeResearchAuthority } from '../src/native-research-contract.ts';
import type { NativeAuthority } from '../src/contracts.ts';

function hostileErrors(): Array<{ name: string; error: unknown }> {
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  const throwingMessage = new Error('unreadable');
  Object.defineProperty(throwingMessage, 'message', {
    get() {
      throw new Error('message getter boom');
    },
  });
  return [
    { name: 'revoked proxy', error: revoked },
    { name: 'throwing message getter', error: throwingMessage },
  ];
}

function settle<T>(pending: Promise<T>): Promise<T> {
  return Promise.race([
    pending,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('HANG_TIMEOUT')), 300)),
  ]);
}

// The terminal catch is the last chance to settle the turn: extracting the
// failure code from a hostile rejection value must not throw out of the
// catch and leave the stream hanging with no error event.
test('providers settle with their failure code when the authority rejects with a hostile error value', async () => {
  const instrumentation = nativeExecutionInstrumentation();
  const context = normalizeContext({ messages: [] });

  for (const { name, error } of hostileErrors()) {
    const funded = nativeFundedProvider(() => ({
      resolveConversation: () => {
        throw error;
      },
      executeModel: async () => undefined,
    }) as unknown as NativeAuthority);
    const fundedReply = await settle(instrumentation.interceptor!(
      { type: 'model', turnId: `turn-hostile-funded-${name}` },
      { instanceId: 'conv-1' } as never,
      () => funded.streamSimple(funded.getModels()[0], context, {}).result(),
    ));
    assert.equal(fundedReply.stopReason, 'error', name);
    assert.equal(fundedReply.errorMessage, 'NATIVE_PROVIDER_FAILED', name);

    const research = nativeResearchProvider(() => ({
      resolveConversation: () => {
        throw error;
      },
      executeModel: async () => undefined,
    }) as unknown as NativeResearchAuthority);
    const researchReply = await settle(instrumentation.interceptor!(
      { type: 'model', turnId: `turn-hostile-research-${name}` },
      { instanceId: 'conv-1' } as never,
      () => research.streamSimple(research.getModels()[0], context, {}).result(),
    ));
    assert.equal(researchReply.stopReason, 'error', name);
    assert.equal(researchReply.errorMessage, 'NATIVE_RESEARCH_PROVIDER_FAILED', name);
  }
});

test('providers keep preserving readable native codes and mapping foreign errors to their failure code', async () => {
  const instrumentation = nativeExecutionInstrumentation();
  const context = normalizeContext({ messages: [] });

  const fundedAborted = nativeFundedProvider(() => ({
    resolveConversation: () => {
      throw new Error('NATIVE_MODEL_ABORTED');
    },
    executeModel: async () => undefined,
  }) as unknown as NativeAuthority);
  const abortedReply = await settle(instrumentation.interceptor!(
    { type: 'model', turnId: 'turn-control-funded-aborted' },
    { instanceId: 'conv-1' } as never,
    () => fundedAborted.streamSimple(fundedAborted.getModels()[0], context, {}).result(),
  ));
  assert.equal(abortedReply.stopReason, 'aborted');
  assert.equal(abortedReply.errorMessage, 'NATIVE_MODEL_ABORTED');

  const researchForeign = nativeResearchProvider(() => ({
    resolveConversation: () => {
      throw new Error('foreign boom');
    },
    executeModel: async () => undefined,
  }) as unknown as NativeResearchAuthority);
  const foreignReply = await settle(instrumentation.interceptor!(
    { type: 'model', turnId: 'turn-control-research-foreign' },
    { instanceId: 'conv-1' } as never,
    () => researchForeign.streamSimple(researchForeign.getModels()[0], context, {}).result(),
  ));
  assert.equal(foreignReply.stopReason, 'error');
  assert.equal(foreignReply.errorMessage, 'NATIVE_RESEARCH_PROVIDER_FAILED');
});

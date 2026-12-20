import assert from 'node:assert/strict';
import test from 'node:test';
import { existingAdmission } from '../src/admission-recovery.ts';
import { parseBinding } from '../src/contracts.ts';
import { NativeResearchBridge } from '../src/research-bridge.ts';
import type { NativeResearchAuthority } from '../src/native-research-contract.ts';

function revokedProxy(): unknown {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
}

function throwingMessageError(): Error {
  const error = new Error('unreadable');
  Object.defineProperty(error, 'message', {
    get() {
      throw new Error('message getter boom');
    },
  });
  return error;
}

// The guarded code extraction merged for the terminal provider catches
// (#7440) is the only safe way to inspect a rejection value: a revoked
// proxy makes `instanceof` itself throw, and a throwing message getter
// escapes the catch. The remaining catch sites must settle the same way.
test('existingAdmission rethrows the original hostile rejection instead of a fresh inspection error', async () => {
  for (const hostile of [revokedProxy(), throwingMessageError()]) {
    await assert.rejects(
      existingAdmission(async () => { throw hostile; }, 'NATIVE_ADMISSION_NOT_RECORDED'),
      (error: unknown) => error === hostile,
    );
  }
  assert.equal(
    await existingAdmission(async () => { throw new Error('NATIVE_ADMISSION_NOT_RECORDED'); }, 'NATIVE_ADMISSION_NOT_RECORDED'),
    null,
  );
  const foreign = new Error('boom');
  await assert.rejects(
    existingAdmission(async () => { throw foreign; }, 'NATIVE_ADMISSION_NOT_RECORDED'),
    (error: unknown) => error === foreign,
  );
});

test('parseBinding refuses a binding whose prototype inspection throws a hostile value with the typed code', () => {
  const hostile = new Proxy({}, {
    getPrototypeOf() {
      throw revokedProxy();
    },
  });
  assert.throws(() => parseBinding(hostile), /^Error: NATIVE_BINDING_INVALID$/);
  assert.throws(() => parseBinding({}), /^Error: NATIVE_BINDING_INVALID$/);
});

test('research selector canonicalization settles a hostile thrown value as the typed selector code', async () => {
  const bridge = new NativeResearchBridge({
    resolve: async () => { throw new Error('unreachable'); },
    prepare: async () => undefined,
    admitted: async () => undefined,
    admission: async () => null,
    stop: async () => undefined,
  } as unknown as NativeResearchAuthority, () => { throw new Error('unreachable'); });
  const hostileSelector = new Proxy({}, {
    ownKeys() {
      throw revokedProxy();
    },
  });
  await assert.rejects(
    bridge.send(hostileSelector as never),
    /^Error: NATIVE_RESEARCH_SELECTOR_INVALID$/,
  );
  await assert.rejects(
    bridge.send({} as never),
    /^Error: NATIVE_RESEARCH_SELECTOR_INVALID$/,
  );
});

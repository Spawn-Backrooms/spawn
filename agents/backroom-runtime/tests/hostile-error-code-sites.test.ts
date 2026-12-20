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
    // Capture the rejection directly: assert.rejects inspects the rejected
    // value before its validator runs, and inspecting a revoked proxy
    // throws, which would mask the preserved original rejection.
    let thrown: unknown;
    try {
      await existingAdmission(async () => { throw hostile; }, 'NATIVE_ADMISSION_NOT_RECORDED');
    } catch (error) {
      thrown = error;
    }
    assert.ok(thrown === hostile);
  }
  assert.equal(
    await existingAdmission(async () => { throw new Error('NATIVE_ADMISSION_NOT_RECORDED'); }, 'NATIVE_ADMISSION_NOT_RECORDED'),
    null,
  );
  const foreign = new Error('boom');
  let thrownForeign: unknown;
  try {
    await existingAdmission(async () => { throw foreign; }, 'NATIVE_ADMISSION_NOT_RECORDED');
  } catch (error) {
    thrownForeign = error;
  }
  assert.ok(thrownForeign === foreign);
});

test('parseBinding refuses a binding whose prototype inspection throws a hostile value with the typed code', () => {
  const hostile = new Proxy({}, {
    getPrototypeOf() {
      throw revokedProxy();
    },
  });
  assert.throws(() => parseBinding(hostile), /^Error: NATIVE_BINDING_INVALID$/);
  // Control: null exercises the snapshot rejection itself. An empty object
  // passes snapshotting and fails later in schema validation instead.
  assert.throws(() => parseBinding(null), /^Error: NATIVE_BINDING_INVALID$/);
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

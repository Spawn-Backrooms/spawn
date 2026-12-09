import { describe, expect, it } from 'vitest';
import { prepareLaunch, validateLaunchInput, validatePreparedLaunch } from '../src/launch.js';
import { canonicalJson, LaunchError, validatePublicMetadata } from '../src/metadata.js';
import type { Clock, LaunchInput, LaunchRpc, PreparedLaunch } from '../src/types.js';
import { clock, input, rpc } from './fixtures.js';

describe('metadata.ts and launch.ts single-descriptor, own-data, and revoked-proxy guards', () => {
  it('canonicalJson reads each own property descriptor once so a fluctuating Proxy descriptor trap cannot throw TypeError or tamper values', () => {
    let descriptorReads = 0;
    const proxy = new Proxy(
      { a: 1, b: 2 },
      {
        getOwnPropertyDescriptor(target, prop) {
          if (prop === 'a') {
            descriptorReads += 1;
            if (descriptorReads > 1) return undefined;
          }
          return Reflect.getOwnPropertyDescriptor(target, prop);
        },
      },
    );
    expect(canonicalJson(proxy)).toBe('{"a":1,"b":2}');
    expect(descriptorReads).toBe(1);
  });

  it('validatePublicMetadata and canonicalJson fail closed with LaunchError on revoked Proxy inputs', () => {
    const { proxy: revoked, revoke } = Proxy.revocable({ a: 1 }, {});
    revoke();

    let metaErr: unknown;
    try {
      validatePublicMetadata(revoked);
    } catch (err) {
      metaErr = err;
    }
    expect(metaErr).toBeInstanceOf(LaunchError);
    expect((metaErr as LaunchError).code).toBe('INVALID_METADATA');

    let canonErr: unknown;
    try {
      canonicalJson(revoked);
    } catch (err) {
      canonErr = err;
    }
    expect(canonErr).toBeInstanceOf(LaunchError);
    expect((canonErr as LaunchError).code).toBe('NON_CANONICAL_VALUE');
  });

  it('validateLaunchInput rejects prototype-inherited fields, getter accessors, and revoked Proxies with LaunchError', () => {
    const inherited = Object.create(input) as LaunchInput;
    expect(() => validateLaunchInput(inherited)).toThrow(LaunchError);

    let expiryReads = 0;
    const getterInput = Object.defineProperty(
      { ...input },
      'expires_at',
      {
        enumerable: true,
        configurable: true,
        get() {
          expiryReads += 1;
          return input.expires_at;
        },
      },
    ) as LaunchInput;
    expect(() => validateLaunchInput(getterInput)).toThrow(LaunchError);
    expect(expiryReads).toBe(0);

    const { proxy: revokedInput, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(() => validateLaunchInput(revokedInput as unknown as LaunchInput)).toThrow(LaunchError);
  });

  it('prepareLaunch and validatePreparedLaunch reject array-shaped program accounts and revoked Proxy clocks/envelopes with LaunchError', async () => {
    const arrayProgram = Object.assign([], { executable: true }) as unknown as Awaited<
      ReturnType<LaunchRpc['getProgramAccount']>
    >;
    await expect(
      prepareLaunch(input, rpc({ getProgramAccount: async () => arrayProgram }), clock),
    ).rejects.toMatchObject({
      name: 'LaunchError',
      code: 'PUMP_PROGRAM_UNAVAILABLE',
    });

    const { proxy: revokedClock, revoke: revokeClock } = Proxy.revocable({}, {});
    revokeClock();
    await expect(
      prepareLaunch(input, rpc(), revokedClock as unknown as Clock),
    ).rejects.toMatchObject({
      name: 'LaunchError',
      code: 'INVALID_QUOTE_CLOCK',
    });

    const { proxy: revokedPrepared, revoke: revokePrepared } = Proxy.revocable({}, {});
    revokePrepared();
    await expect(
      validatePreparedLaunch(revokedPrepared as unknown as PreparedLaunch),
    ).rejects.toMatchObject({
      name: 'LaunchError',
      code: 'UNKNOWN_LAUNCH_FIELD',
    });
  });
});

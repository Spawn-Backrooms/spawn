import { describe, expect, it } from 'vitest';
import { canonicalJson, LaunchError, sha256 } from '../src/metadata.js';

describe('canonicalJson and sha256 fail closed on unhashable inputs', () => {
  it('refuses nesting past the sibling canonical depth instead of overflowing the stack', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 100_000; i++) deep = [deep];
    let caught: unknown;
    try {
      canonicalJson(deep);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(LaunchError);
    expect((caught as LaunchError).code).toBe('NON_CANONICAL_VALUE');
    expect(caught).not.toBeInstanceOf(RangeError);
  });

  it('still canonicalizes the shallow shapes the launch and economy hashes use', () => {
    expect(canonicalJson({ b: [{ d: 3, c: 2 }], a: 'x' })).toBe('{"a":"x","b":[{"c":2,"d":3}]}');
    let nested: unknown = 1;
    for (let i = 0; i < 16; i++) nested = [nested];
    expect(canonicalJson(nested)).toBe('['.repeat(16) + '1' + ']'.repeat(16));
  });

  it('refuses a lone surrogate string instead of hashing it as U+FFFD', async () => {
    // TextEncoder writes every lone surrogate as U+FFFD, so these three
    // distinct strings would otherwise share one digest.
    for (const bad of ['\ud800', '\udfff', 'bad\ud800text']) {
      await expect(sha256(bad)).rejects.toSatisfy(
        (err: unknown) => err instanceof LaunchError && err.code === 'INVALID_HASH_INPUT',
      );
    }
    await expect(sha256('rocket \u{1f680}')).resolves.toMatch(/^sha256:[0-9a-f]{64}$/);
    await expect(sha256('\ufffd')).resolves.toMatch(/^sha256:[0-9a-f]{64}$/);
  });
});

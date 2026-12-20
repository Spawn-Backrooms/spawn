import { describe, expect, it } from 'vitest';
import { LaunchError, sha256 } from '../src/metadata.js';

describe('sha256 lone-surrogate strings', () => {
  it('rejects a string with no UTF-8 encoding instead of hashing it as U+FFFD', async () => {
    // TextEncoder replaces a lone surrogate with U+FFFD, so without this
    // guard "\uD800" and "\uFFFD" — two different inputs — share a digest.
    for (const invalid of ['\uD800', '\uDC00', 'spawn\uD83D', '\uDE00spawn']) {
      await expect(sha256(invalid)).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof LaunchError && err.code === 'INVALID_HASH_INPUT',
      );
    }
  });

  it('still hashes well-formed text, including astral characters', async () => {
    expect(await sha256('\uFFFD')).toBe(
      await sha256(new TextEncoder().encode('\uFFFD')),
    );
    expect(await sha256('spawn \u{1F680}')).toBe(
      await sha256(new TextEncoder().encode('spawn \u{1F680}')),
    );
  });
});

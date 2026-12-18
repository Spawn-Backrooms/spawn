import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalJson } from '../src/contracts.ts';

test('canonicalJson charges container punctuation against the output budget', () => {
  // Each empty array was charged only its per-node unit, so 400,000 of
  // them passed the 1,000,000-unit budget while encoding to about
  // 1,200,001 characters once brackets and commas are counted.
  assert.throws(
    () => canonicalJson(Array(400_000).fill([])),
    /NATIVE_JSON_TOO_LARGE/,
  );
  assert.equal(
    canonicalJson({ b: [[], {}], a: 1 }),
    '{"a":1,"b":[[],{}]}',
  );
});

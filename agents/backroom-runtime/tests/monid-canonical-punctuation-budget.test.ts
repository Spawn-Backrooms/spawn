import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalJson, MonidAdapterError } from '../src/monid-http-adapter.ts';

test('canonicalJson charges container punctuation against the output budget', () => {
  // 400,000 empty arrays encode to 1,200,001 characters, past the
  // 1,000,000-unit output budget, even though each empty array is a
  // single node. The brackets and commas are output too.
  assert.throws(
    () => canonicalJson(Array.from({ length: 400_000 }, () => [])),
    (error: unknown) =>
      error instanceof MonidAdapterError && error.code === 'MONID_MALFORMED_RESPONSE',
  );
});

test('canonicalJson still encodes ordinary nested values', () => {
  assert.equal(canonicalJson({ b: [[], {}], a: 1 }), '{"a":1,"b":[[],{}]}');
  assert.equal(canonicalJson([]), '[]');
  assert.equal(canonicalJson({}), '{}');
});

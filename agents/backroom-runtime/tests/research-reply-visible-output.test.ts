import assert from 'node:assert/strict';
import test from 'node:test';
import * as v from 'valibot';
import { researchReplySchema } from '../src/research-contracts.ts';

const digest = `sha256:${'a'.repeat(64)}`;
const reply = (output: string) => ({
  version: 'spawn.native-research-model-result.v2',
  binding_hash: digest,
  wire_sha256: digest,
  operation_id: 'original_native_effect',
  provenance: 'synthetic_native',
  output,
  output_hash: digest,
  capture_hash: digest,
  input_tokens: 100,
  output_tokens: 20,
  accounting: 'settled',
});

// The binding's instructions and message must render as text and have a
// UTF-8 encoding, because they are the exact funded call. The reply's
// output is that call's result, delivered as the assistant message: a
// settled reply whose output renders as nothing, or carries a lone
// surrogate with no UTF-8 encoding, cannot be the result it settles for.
test('a settled research reply whose output renders as nothing is refused', () => {
  for (const output of [' ', '\u200b\u2800', '\u0301']) {
    assert.equal(v.safeParse(researchReplySchema, reply(output)).success, false, JSON.stringify(output));
  }
});

test('a research reply whose output has no UTF-8 encoding is refused', () => {
  assert.equal(v.safeParse(researchReplySchema, reply('Ledger \ud800 reports 12.')).success, false);
});

test('a research reply with visible output still parses unchanged', () => {
  const output = 'Ledger A reports 12 of 20 (60%).';
  assert.equal(v.parse(researchReplySchema, reply(output)).output, output);
});

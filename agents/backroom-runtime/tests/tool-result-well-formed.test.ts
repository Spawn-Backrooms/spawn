import assert from 'node:assert/strict';
import test from 'node:test';
import * as v from 'valibot';
import { summaryResultSchema, toolResultSchema } from '../src/contracts.ts';

// Tool evidence and summary text are replayed to the funded model over the
// UTF-8 wire. A lone surrogate has no UTF-8 encoding: TextEncoder replaces
// it with U+FFFD, so distinct evidence texts differing only in
// lone-surrogate code units reach the model as identical bytes, and the
// text the model inspects is not the text the authority returned. The
// binding message and sha256() already refuse such text; the result
// schemas are the same kind of boundary. Empty or blank-rendering evidence
// is still evidence and stays valid.
const toolResult = (text: string) => ({
  version: 'spawn.native-read-result.v1', operation_id: 'op1', evidence_ref: 'ev1', text,
});
const summaryResult = (text: string) => ({
  version: 'spawn.native-summary-result.v1', operation_id: 'op1', text,
});

test('tool and summary results refuse text with a lone surrogate', () => {
  for (const text of ['\ud800', '\udc00', 'evidence \ud800 tail', 'x\udc00y', '\ud800\ud800']) {
    assert.throws(() => v.parse(toolResultSchema, toolResult(text)), Error, JSON.stringify(text));
    assert.throws(() => v.parse(summaryResultSchema, summaryResult(text)), Error, JSON.stringify(text));
  }
});

test('tool and summary results still accept well-formed text', () => {
  for (const text of ['', 'plain evidence', '\ufffd', 'emoji \u{1f600}',
    'family \u{1f468}\u200d\u{1f469}\u200d\u{1f467}', 'e\u0301 combining', '  \n\t ']) {
    assert.equal(v.parse(toolResultSchema, toolResult(text)).text, text);
    assert.equal(v.parse(summaryResultSchema, summaryResult(text)).text, text);
  }
  assert.throws(() => v.parse(toolResultSchema, toolResult('x'.repeat(32_769))));
  assert.throws(() => v.parse(summaryResultSchema, summaryResult('x'.repeat(32_769))));
});

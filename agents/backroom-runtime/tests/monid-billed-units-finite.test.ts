import assert from 'node:assert/strict';
import test from 'node:test';
import * as v from 'valibot';
import { monidRunResultSchema } from '../src/monid-http-adapter.ts';

const RUN_ID = '01JGXYZABCDEFGHJKMNPQRSTVW';
const completed = (billedUnits: number) => ({
  kind: 'completed', runId: RUN_ID, status: 'COMPLETED',
  billedUnits, stoppable: false, rawRun: {},
});

test('a completed run cannot report infinite billed units', () => {
  // A provider body of "billedUnits":1e999 is valid JSON text that
  // JSON.parse turns into Infinity; billing units are finite, and an
  // infinite value would serialize back to null.
  assert.equal(v.safeParse(monidRunResultSchema, completed(Infinity)).success, false);
  assert.equal(v.safeParse(monidRunResultSchema, completed(JSON.parse('1e999'))).success, false);
});

test('finite billed units still parse, including fractional metering', () => {
  assert.equal(v.safeParse(monidRunResultSchema, completed(0)).success, true);
  assert.equal(v.safeParse(monidRunResultSchema, completed(1)).success, true);
  assert.equal(v.safeParse(monidRunResultSchema, completed(0.5)).success, true);
});

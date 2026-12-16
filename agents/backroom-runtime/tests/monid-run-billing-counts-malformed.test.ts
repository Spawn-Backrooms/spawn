import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MonidAdapterError,
  MonidHttpAdapter,
  type MonidTransport,
} from '../src/monid-http-adapter.ts';

const RUN_ID = '01JGXYZABCDEFGHJKMNPQRSTVW';

function adapterFor(extra: Record<string, unknown>): MonidHttpAdapter {
  const transport: MonidTransport = async () => ({
    status: 200,
    headers: {},
    text: JSON.stringify({
      runId: RUN_ID,
      status: 'COMPLETED',
      stoppable: false,
      output: { results: [] },
      cost: { currency: 'USD', value: 0.01 },
      ...extra,
    }),
  });
  return new MonidHttpAdapter(transport);
}

const run = (adapter: MonidHttpAdapter) =>
  adapter.run({ provider: 'exa', endpoint: '/search', input: { body: { query: 'spawn' } } });

test('present-but-malformed billedUnits/resultCount are refused, not silently dropped', async () => {
  // A completed run that reports its billed units or result count in a
  // shape the adapter cannot read is unknown billing/output, not a run
  // with no units billed and no results counted.
  for (const extra of [
    { billedUnits: '2' },
    { billedUnits: null },
    { billedUnits: true },
    { resultCount: '3' },
    { resultCount: null },
    { resultCount: [3] },
  ]) {
    await assert.rejects(
      () => run(adapterFor(extra)),
      (error: unknown) =>
        error instanceof MonidAdapterError && error.code === 'MONID_MALFORMED_RESPONSE',
      JSON.stringify(extra),
    );
  }
});

test('numeric billedUnits/resultCount still normalize, and absent stays absent', async () => {
  const counted = await run(adapterFor({ billedUnits: 0.5, resultCount: 3 }));
  assert.equal(counted.kind, 'completed');
  if (counted.kind !== 'completed') throw new Error('unreachable');
  assert.equal(counted.billedUnits, 0.5);
  assert.equal(counted.resultCount, 3);

  const absent = await run(adapterFor({}));
  assert.equal(absent.kind, 'completed');
  if (absent.kind !== 'completed') throw new Error('unreachable');
  assert.equal(absent.billedUnits, undefined);
  assert.equal(absent.resultCount, undefined);
});

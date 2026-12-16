import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MonidAdapterError,
  MonidHttpAdapter,
  type MonidTransport,
} from '../src/monid-http-adapter.ts';

const RUN_ID = '01JGXYZABCDEFGHJKMNPQRSTVW';

function adapterFor(cost: unknown, includeCost = true): MonidHttpAdapter {
  const transport: MonidTransport = async () => ({
    status: 200,
    headers: {},
    text: JSON.stringify({
      runId: RUN_ID,
      status: 'COMPLETED',
      stoppable: false,
      output: { results: [] },
      ...(includeCost ? { cost } : {}),
    }),
  });
  return new MonidHttpAdapter(transport);
}

const run = (adapter: MonidHttpAdapter) =>
  adapter.run({ provider: 'exa', endpoint: '/search', input: { body: { query: 'spawn' } } });

test('a present-but-malformed run cost is refused instead of reported as no cost', async () => {
  // The provider charged for this run; a cost the adapter cannot read is
  // unknown billing, not a free run. Dropping it would hand accounting a
  // completed result with no costMinor for a paid call.
  for (const cost of [
    { currency: 'USD', value: '0.01' },
    { currency: 'USD' },
    '0.01',
    0.01,
    [],
  ]) {
    await assert.rejects(
      () => run(adapterFor(cost)),
      (error: unknown) =>
        error instanceof MonidAdapterError && error.code === 'MONID_MALFORMED_RESPONSE',
      JSON.stringify(cost),
    );
  }
});

test('a numeric USD cost still normalizes, and an absent or null cost stays no-cost', async () => {
  const paid = await run(adapterFor({ currency: 'USD', value: 0.01 }));
  assert.equal(paid.kind, 'completed');
  if (paid.kind !== 'completed') throw new Error('unreachable');
  assert.equal(paid.costMinor, '10000');
  assert.equal(paid.currency, 'USD');

  for (const adapter of [adapterFor(undefined, false), adapterFor(null)]) {
    const free = await run(adapter);
    assert.equal(free.kind, 'completed');
    if (free.kind !== 'completed') throw new Error('unreachable');
    assert.equal(free.costMinor, undefined);
    assert.equal(free.currency, undefined);
  }
});

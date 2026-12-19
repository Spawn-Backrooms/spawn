import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MonidAdapterError,
  MonidHttpAdapter,
  type MonidTransport,
} from '../src/monid-http-adapter.ts';

const card = (provider: string, endpoint: string, value: number) => ({
  provider,
  endpoint,
  displayName: 'Search',
  displayDescription: 'Search the web.',
  categories: [],
  tags: [],
  price: { amount: { currency: 'USD', value }, type: 'PER_CALL' },
  metrics: { status: 'healthy' },
  score: 1,
});

const adapterFor = (items: unknown[]): MonidHttpAdapter => {
  const transport: MonidTransport = async () => ({
    status: 200,
    headers: {},
    text: JSON.stringify({ items, total: items.length }),
  });
  return new MonidHttpAdapter(transport);
};

test('discover refuses a page that repeats one endpoint card', async () => {
  const adapter = adapterFor([card('exa', '/search', 0.01), card('exa', '/search', 0.02)]);
  await assert.rejects(
    () => adapter.discover({ q: 'search', limit: 5 }),
    (error: unknown) =>
      error instanceof MonidAdapterError && error.code === 'MONID_MALFORMED_RESPONSE',
  );
});

test('discover still returns distinct endpoint cards', async () => {
  const adapter = adapterFor([card('exa', '/search', 0.01), card('exa', '/contents', 0.02)]);
  const result = await adapter.discover({ q: 'search', limit: 5 });
  assert.equal(result.cards.length, 2);
  assert.equal(result.total, 2);
});

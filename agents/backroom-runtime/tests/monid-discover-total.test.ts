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

const adapterFor = (items: unknown[], total: number): MonidHttpAdapter => {
  const transport: MonidTransport = async () => ({
    status: 200,
    headers: {},
    text: JSON.stringify({ items, total }),
  });
  return new MonidHttpAdapter(transport);
};

test('discover refuses a page whose total is smaller than the page itself', async () => {
  const adapter = adapterFor([card('exa', '/search', 0.01), card('exa', '/contents', 0.02)], 1);
  await assert.rejects(
    () => adapter.discover({ q: 'search', limit: 5 }),
    (error: unknown) =>
      error instanceof MonidAdapterError && error.code === 'MONID_MALFORMED_RESPONSE',
  );
});

test('discover refuses cards under a zero total', async () => {
  const adapter = adapterFor([card('exa', '/search', 0.01)], 0);
  await assert.rejects(
    () => adapter.discover({ q: 'search', limit: 5 }),
    (error: unknown) =>
      error instanceof MonidAdapterError && error.code === 'MONID_MALFORMED_RESPONSE',
  );
});

test('discover still returns a page whose total covers it', async () => {
  const adapter = adapterFor([card('exa', '/search', 0.01), card('exa', '/contents', 0.02)], 7);
  const result = await adapter.discover({ q: 'search', limit: 5 });
  assert.equal(result.cards.length, 2);
  assert.equal(result.total, 7);
});

test('discover still returns an empty page with a zero total', async () => {
  const adapter = adapterFor([], 0);
  const result = await adapter.discover({ q: 'search', limit: 5 });
  assert.equal(result.cards.length, 0);
  assert.equal(result.total, 0);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MonidAdapterError,
  MonidHttpAdapter,
  type MonidTransport,
} from '../src/monid-http-adapter.ts';

const card = (index: number) => ({
  provider: 'acme',
  endpoint: '/search',
  displayName: `Search ${index}`,
  displayDescription: 'd',
  categories: ['search'],
  tags: [],
  price: { amount: { currency: 'USD', value: 0.01 }, default: { type: 'PER_CALL' } },
  metrics: { status: 'healthy' },
  score: 0.9,
});

const transportFor = (count: number, total: number): MonidTransport => async () => ({
  status: 200,
  headers: {},
  text: JSON.stringify({ items: Array.from({ length: count }, (_, i) => card(i)), total }),
});

const malformed = (error: unknown) =>
  error instanceof MonidAdapterError && error.code === 'MONID_MALFORMED_RESPONSE';

test('discover refuses a total smaller than the returned page', async () => {
  // total counts every matching endpoint, so it cannot be below the
  // number of cards already in this page: {cards: 2, total: 0} is an
  // impossible pagination state for callers to consume.
  await assert.rejects(
    () => new MonidHttpAdapter(transportFor(2, 0)).discover({ q: 'search', limit: 5 }),
    malformed,
  );
  await assert.rejects(
    () => new MonidHttpAdapter(transportFor(2, 1)).discover({ q: 'search', limit: 5 }),
    malformed,
  );
});

test('discover still accepts a total at or above the page size', async () => {
  const exact = await new MonidHttpAdapter(transportFor(2, 2)).discover({ q: 'search', limit: 5 });
  assert.equal(exact.cards.length, 2);
  assert.equal(exact.total, 2);
  // A total above the page is ordinary pagination.
  const paged = await new MonidHttpAdapter(transportFor(2, 40)).discover({ q: 'search', limit: 5 });
  assert.equal(paged.cards.length, 2);
  assert.equal(paged.total, 40);
  const empty = await new MonidHttpAdapter(transportFor(0, 0)).discover({ q: 'search', limit: 5 });
  assert.equal(empty.cards.length, 0);
  assert.equal(empty.total, 0);
});

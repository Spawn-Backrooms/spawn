import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MonidAdapterError,
  MonidHttpAdapter,
  type MonidHttpRequest,
} from '../src/monid-http-adapter.ts';

function adapter(calls: MonidHttpRequest[]) {
  return new MonidHttpAdapter(async (request) => {
    calls.push(request);
    return { status: 200, headers: {}, text: JSON.stringify({ items: [], total: 0 }) };
  });
}

test('discover refuses non-array effects/tags with the typed validation error', async () => {
  const calls: MonidHttpRequest[] = [];
  const client = adapter(calls);
  for (const query of [
    { q: 'x', effects: 42 },
    { q: 'x', effects: 'creates' },
    { q: 'x', tags: {} },
    { q: 'x', excludeTags: 'free' },
  ]) {
    await assert.rejects(
      () => client.discover(query as never),
      (error: unknown) =>
        error instanceof MonidAdapterError && error.code === 'MONID_VALIDATION_FAILED',
      JSON.stringify(query),
    );
  }
  assert.equal(calls.length, 0);
});

test('discover refuses non-boolean flags instead of sending them to the provider', async () => {
  const calls: MonidHttpRequest[] = [];
  const client = adapter(calls);
  for (const query of [
    { q: 'x', includeUnavailable: 'false' },
    { q: 'x', readonly: 1 },
    { q: 'x', flatten: 'yes' },
  ]) {
    await assert.rejects(
      () => client.discover(query as never),
      (error: unknown) =>
        error instanceof MonidAdapterError && error.code === 'MONID_VALIDATION_FAILED',
      JSON.stringify(query),
    );
  }
  assert.equal(calls.length, 0);
});

test('discover still sends well-typed filters and flags', async () => {
  const calls: MonidHttpRequest[] = [];
  const client = adapter(calls);
  const result = await client.discover({
    q: 'x',
    effects: ['creates'],
    tags: ['free'],
    excludeTags: ['promotion'],
    includeUnavailable: false,
    readonly: true,
    flatten: false,
  });
  assert.equal(result.total, 0);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, {
    q: 'x',
    limit: 5,
    includeUnavailable: false,
    readonly: true,
    effects: ['creates'],
    tags: ['free'],
    excludeTags: ['promotion'],
    flatten: false,
  });
});

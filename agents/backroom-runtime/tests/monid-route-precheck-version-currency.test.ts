import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MonidAdapterError,
  MonidHttpAdapter,
  type MonidHttpRequest,
  type MonidTransport,
} from '../src/monid-http-adapter.ts';
import { MONID_ROUTE_VERSION, type MonidQualifiedRoute } from '../src/monid-contracts.ts';

const D = (ch: string) => `sha256:${ch.repeat(64)}`;

function route(overrides: Record<string, unknown> = {}): MonidQualifiedRoute {
  const now = Date.now();
  return {
    version: MONID_ROUTE_VERSION,
    routeId: 'route-exa-search-01',
    endpointId: '/search',
    providerId: 'exa',
    adapterRevision: D('a'),
    inspectedMetadataDigest: D('b'),
    effectClasses: ['read'],
    outputSemantics: 'Web search results.',
    priceBound: { pricing: 'fixed', maxCostMinor: '10000', currency: 'USD' },
    idempotency: { keyScope: 'route-exa-search-01', windowMs: 604_800_000 },
    cancelBehavior: 'supported',
    artifactRules: ['artifact:findings'],
    qualificationOwner: 'qualifier-01',
    validFrom: new Date(now - 86_400_000).toISOString(),
    validUntil: new Date(now + 86_400_000).toISOString(),
    lifecycle: 'qualified',
    ...overrides,
  } as MonidQualifiedRoute;
}

function adapterWithCalls(): { adapter: MonidHttpAdapter; calls: MonidHttpRequest[] } {
  const calls: MonidHttpRequest[] = [];
  const transport: MonidTransport = async (request) => {
    calls.push(request);
    return {
      status: 200,
      headers: {},
      text: JSON.stringify({
        runId: '01JGXYZABCDEFGHJKMNPQRSTVW',
        status: 'COMPLETED',
        provider: 'exa',
        endpoint: '/search',
        cost: { currency: 'USD', value: 0.01 },
        billedUnits: 1,
        resultCount: 0,
        stoppable: false,
      }),
    };
  };
  return { adapter: new MonidHttpAdapter(transport), calls };
}

const request = {
  provider: 'exa',
  endpoint: '/search',
  input: { body: { query: 'spawn' } },
  maxCost: 0.01,
};

test('run refuses a route with an unknown contract version before spending', async () => {
  const { adapter, calls } = adapterWithCalls();
  await assert.rejects(
    () => adapter.run(request, route({ version: 'spawn.monid-qualified-route.v9' })),
    (error: unknown) =>
      error instanceof MonidAdapterError && error.code === 'MONID_ROUTE_NOT_QUALIFIED',
  );
  assert.equal(calls.length, 0);
});

test('run refuses a non-USD route price bound before spending', async () => {
  const { adapter, calls } = adapterWithCalls();
  await assert.rejects(
    () =>
      adapter.run(
        request,
        route({ priceBound: { pricing: 'fixed', maxCostMinor: '10000', currency: 'EUR' } }),
      ),
    (error: unknown) =>
      error instanceof MonidAdapterError && error.code === 'MONID_ROUTE_NOT_QUALIFIED',
  );
  assert.equal(calls.length, 0);
});

test('run refuses a malformed route price bound with a typed error', async () => {
  const { adapter, calls } = adapterWithCalls();
  await assert.rejects(
    () =>
      adapter.run(
        request,
        route({ priceBound: { pricing: 'fixed', maxCostMinor: 'abc', currency: 'USD' } }),
      ),
    (error: unknown) =>
      error instanceof MonidAdapterError && error.code === 'MONID_VALIDATION_FAILED',
  );
  assert.equal(calls.length, 0);
});

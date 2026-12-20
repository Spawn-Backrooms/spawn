import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { MONID_ROUTE_VERSION, type MonidQualifiedRoute } from '../src/monid-contracts.ts';
import {
  MONID_ADAPTER_REVISION,
  MonidHttpAdapter,
  type MonidInspectedEndpoint,
  type MonidTransport,
} from '../src/monid-http-adapter.ts';
import {
  MONID_QUALIFICATION_VERSION,
  MonidEndpointRegistry,
  type MonidQualifyInput,
} from '../src/monid-endpoint-registry.ts';

const corpus = JSON.parse(
  readFileSync(fileURLToPath(new NodeURL('./fixtures/monid-http-fixtures.json', import.meta.url)), 'utf8'),
) as { fixtures: Array<{ name: string; response: { status: number; headers?: Record<string, string>; body: unknown } }> };

async function inspected(name: string, provider: string, endpoint: string): Promise<MonidInspectedEndpoint> {
  const fx = corpus.fixtures.find((entry) => entry.name === name);
  assert.ok(fx, `fixture ${name} exists`);
  const transport: MonidTransport = async () => ({
    status: fx.response.status,
    headers: fx.response.headers ?? {},
    text: JSON.stringify(fx.response.body),
  });
  return new MonidHttpAdapter(transport).inspect(provider, endpoint);
}

function qualifyInput(
  inspectedEndpoint: MonidInspectedEndpoint,
  route: MonidQualifiedRoute,
  maxCostMinor: string,
): MonidQualifyInput {
  return {
    route,
    effectClass: 'read',
    outputContract: 'spawn.findings.v1',
    billingBounds: { maxCostMinor, currency: 'USD' },
    retryBehavior: { maxAttempts: 2, baseBackoffMs: 500 },
    reviewReceipt: {
      version: MONID_QUALIFICATION_VERSION,
      receiptId: 'q-rec-price-bound-01',
      reviewer: 'reviewer-01',
      reviewedAt: '2026-12-11T00:00:00.000Z',
      adapterRevision: MONID_ADAPTER_REVISION,
      providerId: inspectedEndpoint.providerId,
      endpointId: inspectedEndpoint.endpointId,
      schemaDigest: inspectedEndpoint.schemaDigest,
      inspectedMetadataDigest: inspectedEndpoint.metadataDigest,
      maxCostMinor,
      kind: 'fixture',
    },
  };
}

const route = (overrides: Partial<MonidQualifiedRoute>): MonidQualifiedRoute => ({
  version: MONID_ROUTE_VERSION,
  routeId: 'route-exa-search-01',
  endpointId: '/search',
  providerId: 'exa',
  adapterRevision: `sha256:${'a'.repeat(64)}`,
  inspectedMetadataDigest: `sha256:${'b'.repeat(64)}`,
  effectClasses: ['read'],
  outputSemantics: 'Web search results.',
  priceBound: { pricing: 'fixed', maxCostMinor: '10000', currency: 'USD' },
  idempotency: { keyScope: 'route-exa-search-01', windowMs: 604_800_000 },
  cancelBehavior: 'supported',
  artifactRules: ['artifact:findings'],
  qualificationOwner: 'qualifier-01',
  validFrom: '2026-12-01T00:00:00.000Z',
  validUntil: '2027-06-01T00:00:00.000Z',
  lifecycle: 'qualified',
  ...overrides,
});

test('restore refuses a fixed price above the reviewed billing bound', async () => {
  const exa = await inspected('inspect-exa-search', 'exa', '/search');
  const registry = new MonidEndpointRegistry();
  const record = registry.qualify(exa, qualifyInput(exa, route({}), '10000'));
  assert.equal(record.priceInterpretation.pricing, 'fixed');
  assert.equal(record.priceInterpretation.amountMinor, '10000');

  // The receipt binds the billing bound, not the price: raising only the
  // stored fixed price must not restore a qualified record whose price
  // exceeds the bound qualify() enforced.
  const tampered = JSON.parse(registry.serialize()) as Array<{
    priceInterpretation: { amountMinor: string };
  }>;
  tampered[0].priceInterpretation.amountMinor = '999999999';
  assert.throws(() => MonidEndpointRegistry.parse(JSON.stringify(tampered)));

  // The untampered record still round-trips.
  const parsed = MonidEndpointRegistry.parse(registry.serialize());
  assert.equal(parsed.get('exa', '/search')?.priceInterpretation.amountMinor, '10000');
});

test('restore still accepts a metered rate above the per-run bound', async () => {
  const firecrawl = await inspected('inspect-metered-firecrawl-scrape', 'firecrawl', '/scrape');
  const registry = new MonidEndpointRegistry();
  const meteredRoute = route({
    routeId: 'route-firecrawl-scrape-01',
    endpointId: '/scrape',
    providerId: 'firecrawl',
    priceBound: { pricing: 'metered', maxCostMinor: '50000', currency: 'USD' },
  });
  const record = registry.qualify(firecrawl, qualifyInput(firecrawl, meteredRoute, '50000'));
  assert.equal(record.priceInterpretation.pricing, 'metered');

  // A metered amount is a rate, not a per-call total, so it may exceed
  // the per-run bound (the same exemption qualify() applies).
  const raised = JSON.parse(registry.serialize()) as Array<{
    priceInterpretation: { amountMinor: string };
  }>;
  raised[0].priceInterpretation.amountMinor = '999999999';
  const parsed = MonidEndpointRegistry.parse(JSON.stringify(raised));
  assert.equal(parsed.get('firecrawl', '/scrape')?.priceInterpretation.amountMinor, '999999999');
});

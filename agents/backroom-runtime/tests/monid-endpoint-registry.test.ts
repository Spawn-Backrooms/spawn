import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { MONID_ROUTE_VERSION, type MonidQualifiedRoute } from '../src/monid-contracts.ts';
import {
  MONID_ADAPTER_REVISION,
  MonidAdapterError,
  MonidHttpAdapter,
  canonicalJson,
  sha256Digest,
  type MonidInspectedEndpoint,
  type MonidTransport,
} from '../src/monid-http-adapter.ts';
import {
  MonidEndpointRegistry,
  type MonidQualifyInput,
} from '../src/monid-endpoint-registry.ts';

const fixturesPath = fileURLToPath(new NodeURL('./fixtures/monid-http-fixtures.json', import.meta.url));
const corpus = JSON.parse(readFileSync(fixturesPath, 'utf8')) as {
  fixtures: Array<{ name: string; response: { status: number; headers?: Record<string, string>; body: unknown } }>;
};
const D = (ch: string) => `sha256:${ch.repeat(64)}`;
const NOW = Date.parse('2026-12-11T00:00:00.000Z');

function transportFor(name: string): MonidTransport {
  const fx = corpus.fixtures.find((entry) => entry.name === name);
  assert.ok(fx, `fixture ${name} exists`);
  return async () => ({ status: fx.response.status, headers: fx.response.headers ?? {}, text: JSON.stringify(fx.response.body) });
}

async function inspectedExa(): Promise<MonidInspectedEndpoint> {
  return new MonidHttpAdapter(transportFor('inspect-exa-search')).inspect('exa', '/search');
}

async function inspectedFirecrawl(): Promise<MonidInspectedEndpoint> {
  return new MonidHttpAdapter(transportFor('inspect-metered-firecrawl-scrape')).inspect('firecrawl', '/scrape');
}

function route(overrides: Partial<MonidQualifiedRoute> = {}): MonidQualifiedRoute {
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
    validFrom: '2026-12-01T00:00:00.000Z',
    validUntil: '2027-06-01T00:00:00.000Z',
    lifecycle: 'qualified',
    ...overrides,
  };
}

function qualifyInput(overrides: Partial<MonidQualifyInput> = {}): MonidQualifyInput {
  return {
    route: route(),
    effectClass: 'read',
    outputContract: 'spawn.findings.v1',
    billingBounds: { maxCostMinor: '10000', currency: 'USD' },
    retryBehavior: { maxAttempts: 2, baseBackoffMs: 500 },
    reviewer: 'reviewer-01',
    reviewedAt: '2026-12-11T00:00:00.000Z',
    ...overrides,
  };
}

test('qualify pins the inspected endpoint, price and reviewer', async () => {
  const inspected = await inspectedExa();
  const registry = new MonidEndpointRegistry();
  const record = registry.qualify(inspected, qualifyInput());
  assert.equal(record.recordId, 'rec-exa-search');
  assert.equal(record.providerId, 'exa');
  assert.equal(record.endpointId, '/search');
  assert.equal(record.routeId, 'route-exa-search-01');
  assert.equal(record.method, 'POST');
  assert.equal(record.effectClass, 'read');
  assert.equal(record.adapterRevision, MONID_ADAPTER_REVISION);
  assert.equal(record.priceInterpretation.pricing, 'fixed');
  assert.equal(record.priceInterpretation.amountMinor, '10000');
  assert.equal(record.billingBounds.maxCostMinor, '10000');
  assert.equal(record.lifecycle, 'qualified');
  assert.equal(record.qualificationReceipt.reviewer, 'reviewer-01');
  assert.equal(record.requiresRemoteImmutability, false);
  assert.equal(record.schemaDigest, inspected.schemaDigest);
  assert.equal(record.inspectedMetadataDigest, inspected.metadataDigest);
  assert.equal(registry.get('exa', '/search')?.recordId, record.recordId);
  assert.equal(registry.listQualified().length, 1);
});

test('qualify accepts a metered price; the bound applies per run, not per call', async () => {
  const inspected = await inspectedFirecrawl();
  const registry = new MonidEndpointRegistry();
  const meteredRoute = route({
    routeId: 'route-firecrawl-scrape-01',
    endpointId: '/scrape',
    providerId: 'firecrawl',
    priceBound: { pricing: 'metered', maxCostMinor: '50000', currency: 'USD' },
  });
  const record = registry.qualify(inspected, qualifyInput({ route: meteredRoute, billingBounds: { maxCostMinor: '50000', currency: 'USD' } }));
  assert.equal(record.priceInterpretation.pricing, 'metered');
  assert.equal(record.priceInterpretation.amountMinor, '2000');
  assert.equal(record.billingBounds.maxCostMinor, '50000');
  assert.equal(record.lifecycle, 'qualified');
});

test('qualify refuses bad routes, mismatches, price overruns and self-review', async () => {
  const inspected = await inspectedExa();
  const registry = new MonidEndpointRegistry();
  const expectCode = (code: string) => (error: unknown) => error instanceof MonidAdapterError && error.code === code;
  assert.throws(() => registry.qualify(inspected, qualifyInput({ route: route({ lifecycle: 'discovered' }) })), expectCode('MONID_REGISTRY_NOT_QUALIFIED'));
  assert.throws(() => registry.qualify(inspected, qualifyInput({ route: route({ revocationReason: 'abuse' }) })), expectCode('MONID_REGISTRY_NOT_QUALIFIED'));
  assert.throws(() => registry.qualify(inspected, qualifyInput({ route: route({ providerId: 'other' }) })), expectCode('MONID_REGISTRY_MISMATCH'));
  assert.throws(() => registry.qualify(inspected, qualifyInput({ route: route({ endpointId: '/other' }) })), expectCode('MONID_REGISTRY_MISMATCH'));
  assert.throws(() => registry.qualify(inspected, qualifyInput({ effectClass: 'financial' })), expectCode('MONID_REGISTRY_MISMATCH'));
  assert.throws(() => registry.qualify(inspected, qualifyInput({ billingBounds: { maxCostMinor: '5000', currency: 'USD' } })), expectCode('MONID_REGISTRY_MISMATCH'));
  const pricey = structuredClone(inspected);
  pricey.price = { ...pricey.price, amountMinor: '20000' };
  assert.throws(() => registry.qualify(pricey, qualifyInput()), expectCode('MONID_REGISTRY_PRICE_EXCEEDS_BOUND'));
  assert.throws(() => registry.qualify(inspected, qualifyInput({ reviewer: 'adapter' })), expectCode('MONID_REGISTRY_REVIEWER_INVALID'));
  assert.throws(() => registry.qualify(inspected, qualifyInput({ reviewer: 'system' })), expectCode('MONID_REGISTRY_REVIEWER_INVALID'));
  assert.equal(registry.list().length, 0);
});

test('assess finds no drift on a fresh inspection and is pure', async () => {
  const inspected = await inspectedExa();
  const registry = new MonidEndpointRegistry();
  const record = registry.qualify(inspected, qualifyInput());
  const assessment = registry.assess(record, inspected, NOW);
  assert.equal(assessment.drift, 'none');
  assert.equal(assessment.invalidated, false);
  assert.match(assessment.report, /Drift: none/);
  assert.equal(registry.get('exa', '/search')?.lifecycle, 'qualified');
});

test('assess detects schema, effect, price, metadata and adapter drift in priority order', async () => {
  const inspected = await inspectedExa();
  const registry = new MonidEndpointRegistry();
  const record = registry.qualify(inspected, qualifyInput());

  const schemaChanged = structuredClone(inspected);
  schemaChanged.schemaDigest = D('e');
  assert.equal(registry.assess(record, schemaChanged, NOW).drift, 'schema');

  const methodChanged = structuredClone(inspected);
  methodChanged.method = 'PUT';
  assert.equal(registry.assess(record, methodChanged, NOW).drift, 'effect');

  const priceChanged = structuredClone(inspected);
  priceChanged.price = { ...priceChanged.price, amountMinor: '20000' };
  assert.equal(registry.assess(record, priceChanged, NOW).drift, 'price');

  const metadataChanged = structuredClone(inspected);
  metadataChanged.metadataDigest = D('e');
  const metadataAssessment = registry.assess(record, metadataChanged, NOW);
  assert.equal(metadataAssessment.drift, 'metadata');
  assert.equal(metadataAssessment.invalidated, false);

  const adapterChanged = structuredClone(record);
  adapterChanged.adapterRevision = D('e');
  const adapterAssessment = registry.assess(adapterChanged, inspected, NOW);
  assert.equal(adapterAssessment.drift, 'adapter');
  assert.equal(adapterAssessment.invalidated, true);
});

test('assess retires a record past its sunset', async () => {
  const inspected = await inspectedExa();
  const registry = new MonidEndpointRegistry();
  const record = registry.qualify(inspected, qualifyInput());
  const retired = structuredClone(inspected);
  retired.deprecation = {
    target: 'exa#/search',
    message: 'Replaced by /v2-search.',
    deprecatedAt: '2026-10-01T00:00:00.000Z',
    sunsetAt: '2026-11-01T00:00:00.000Z',
    query: 'search the web',
  };
  const assessment = registry.assess(record, retired, NOW);
  assert.equal(assessment.drift, 'retired');
  assert.equal(assessment.invalidated, true);
  // Before the sunset the same deprecation does not retire.
  assert.equal(registry.assess(record, retired, Date.parse('2026-10-15T00:00:00.000Z')).drift, 'none');
});

test('applyAssessment invalidates on drift, refreshes metadata-only changes, retires on sunset', async () => {
  const inspected = await inspectedExa();
  const registry = new MonidEndpointRegistry();
  const record = registry.qualify(inspected, qualifyInput());

  const schemaChanged = structuredClone(inspected);
  schemaChanged.schemaDigest = D('e');
  const schemaAssessment = registry.assess(record, schemaChanged, NOW);
  const invalidated = registry.applyAssessment(record, schemaChanged, schemaAssessment);
  assert.equal(invalidated.lifecycle, 'invalidated');
  assert.equal(invalidated.invalidationReason, 'MONID_DRIFT_SCHEMA');
  assert.equal(registry.get('exa', '/search')?.lifecycle, 'invalidated');

  // A fresh registry: metadata-only drift keeps the record qualified and refreshes digests.
  const registry2 = new MonidEndpointRegistry();
  const record2 = registry2.qualify(inspected, qualifyInput());
  const metadataChanged = structuredClone(inspected);
  metadataChanged.metadataDigest = D('e');
  const metadataAssessment = registry2.assess(record2, metadataChanged, NOW);
  const refreshed = registry2.applyAssessment(record2, metadataChanged, metadataAssessment);
  assert.equal(refreshed.lifecycle, 'qualified');
  assert.equal(refreshed.inspectedMetadataDigest, D('e'));
});

test('admitProposal is fail closed and retainInFlight keeps the admitted snapshot', async () => {
  const inspected = await inspectedExa();
  const registry = new MonidEndpointRegistry();
  const record = registry.qualify(inspected, qualifyInput());
  assert.deepEqual(registry.admitProposal(record, 'route-exa-search-01'), { admitted: true });
  assert.equal(registry.admitProposal(record, 'route-other').admitted, false);
  assert.equal(registry.admitProposal(record, 'route-other').reason, 'MONID_PROPOSAL_ROUTE_MISMATCH');

  const schemaChanged = structuredClone(inspected);
  schemaChanged.schemaDigest = D('e');
  const invalidated = registry.applyAssessment(record, schemaChanged, registry.assess(record, schemaChanged, NOW));
  assert.equal(registry.admitProposal(invalidated, 'route-exa-search-01').admitted, false);
  // Regression (Slopbot review on PR #1282): the ORIGINAL record object,
  // returned before the invalidation, must not admit afterwards — admission
  // resolves against the registry's stored record, not the caller's copy.
  const staleRetry = registry.admitProposal(record, 'route-exa-search-01');
  assert.equal(staleRetry.admitted, false);
  assert.equal(staleRetry.reason, 'MONID_DRIFT_SCHEMA');
  // A record the registry never stored cannot admit either.
  assert.deepEqual(new MonidEndpointRegistry().admitProposal(record, 'route-exa-search-01'), {
    admitted: false,
    reason: 'MONID_PROPOSAL_NOT_QUALIFIED',
  });

  const original = { runId: '01JGXYZABCDEFGHJKMNPQRSTVW', step: 1 };
  const retained = registry.retainInFlight(record, original);
  assert.equal(retained.original, original);
  assert.equal(retained.metadataSnapshot.schemaDigest, record.schemaDigest);
  assert.equal(retained.unpinnedUpstreamChangeRisk, false);
  const retainedAfterDrift = registry.retainInFlight(invalidated, original);
  assert.equal(retainedAfterDrift.unpinnedUpstreamChangeRisk, true);
  assert.equal(retainedAfterDrift.metadataSnapshot.schemaDigest, record.schemaDigest);

  const immutable = registry.qualify(inspected, qualifyInput({ requiresRemoteImmutability: true }));
  assert.equal(registry.admitProposal(immutable, 'route-exa-search-01').reason, 'MONID_PROPOSAL_REMOTE_IMMUTABILITY_REQUIRED');
});

test('serialize and parse round-trip; tampered record ids are rejected', async () => {
  const inspected = await inspectedExa();
  const registry = new MonidEndpointRegistry();
  const record = registry.qualify(inspected, qualifyInput());
  const parsed = MonidEndpointRegistry.parse(registry.serialize());
  assert.equal(parsed.get('exa', '/search')?.recordId, record.recordId);
  assert.equal(parsed.get('exa', '/search')?.lifecycle, 'qualified');

  const tampered = JSON.parse(registry.serialize()) as Array<Record<string, unknown>>;
  tampered[0]['recordId'] = 'rec-other-endpoint';
  assert.throws(() => MonidEndpointRegistry.parse(JSON.stringify(tampered)), (error: unknown) => error instanceof MonidAdapterError && error.code === 'MONID_REGISTRY_INVALID');
  assert.throws(() => MonidEndpointRegistry.parse('not json'), (error: unknown) => error instanceof MonidAdapterError && error.code === 'MONID_REGISTRY_INVALID');
  assert.throws(() => MonidEndpointRegistry.parse('{}'), (error: unknown) => error instanceof MonidAdapterError && error.code === 'MONID_REGISTRY_INVALID');
});

test('re-qualification supersedes the previous record', async () => {
  const inspected = await inspectedExa();
  const registry = new MonidEndpointRegistry();
  const first = registry.qualify(inspected, qualifyInput());
  const second = registry.qualify(inspected, qualifyInput({ reviewer: 'reviewer-02' }));
  assert.equal(second.supersedes, sha256Digest(canonicalJson(first)));
  assert.equal(second.qualificationReceipt.reviewer, 'reviewer-02');
  assert.equal(registry.list().length, 1);
});

test('drift report states what can and cannot be pinned', async () => {
  const inspected = await inspectedExa();
  const registry = new MonidEndpointRegistry();
  const record = registry.qualify(inspected, qualifyInput());
  const priceChanged = structuredClone(inspected);
  priceChanged.price = { ...priceChanged.price, amountMinor: '20000' };
  const assessment = registry.assess(record, priceChanged, NOW);
  assert.match(assessment.report, /exa\/search/);
  assert.match(assessment.report, /Drift: price/);
  assert.match(assessment.report, /NOT pinned: the remote hosted revision/);
  assert.match(assessment.report, /never instructions/);
});

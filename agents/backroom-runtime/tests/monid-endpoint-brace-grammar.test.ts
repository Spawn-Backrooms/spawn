import assert from 'node:assert/strict';
import test from 'node:test';
import { MONID_ROUTE_VERSION, isValidMonidEndpointPath, parseQualifiedRoute, type MonidQualifiedRoute } from '../src/monid-contracts.ts';

const D = (ch: string) => `sha256:${ch.repeat(64)}`;

function route(overrides: Partial<MonidQualifiedRoute> = {}): MonidQualifiedRoute {
  return {
    version: MONID_ROUTE_VERSION,
    routeId: 'route-read-01',
    endpointId: '/search',
    providerId: 'provider-read-01',
    adapterRevision: D('1'),
    inspectedMetadataDigest: D('2'),
    effectClasses: ['read'],
    outputSemantics: 'Returns supplied-source evidence reads only; no external writes.',
    priceBound: { pricing: 'fixed', maxCostMinor: '0', currency: 'USD' },
    idempotency: { keyScope: 'route-read-01', windowMs: 604_800_000 },
    cancelBehavior: 'supported',
    artifactRules: ['artifact:findings'],
    qualificationOwner: 'qualifier-01',
    validFrom: '2026-12-01T00:00:00.000Z',
    validUntil: '2027-06-01T00:00:00.000Z',
    lifecycle: 'qualified',
    ...overrides,
  };
}

// Braces in an endpoint path are placeholder syntax, not literal segment
// characters: monidPathPlaceholders extracts only {name} with name in
// [A-Za-z0-9_]+, so a malformed brace spelling extracts nothing and a paid
// run ships the literal braces to the provider. Refuse it at parse time.
test('endpoint path refuses malformed placeholder braces', () => {
  for (const endpointId of ['/users/{}', '/users/{id', '/users/id}', '/users/{{id}}', '/users/{user-id}', '/users/{id}}', '/users/{{id}']) {
    assert.equal(isValidMonidEndpointPath(endpointId), false, endpointId);
    assert.throws(() => parseQualifiedRoute(route({ endpointId })), undefined, endpointId);
  }
});

test('endpoint path accepts complete placeholders and plain segments', () => {
  for (const endpointId of ['/search', '/users/{id}', '/users/{id}/posts/{post_id}', '/{id}/{id}', '/v1-legacy/search', '/files/{name}.json']) {
    assert.equal(isValidMonidEndpointPath(endpointId), true, endpointId);
    assert.equal(parseQualifiedRoute(route({ endpointId })).endpointId, endpointId);
  }
});

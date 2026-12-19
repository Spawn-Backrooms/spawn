import assert from 'node:assert/strict';
import test from 'node:test';
import { MONID_ROUTE_VERSION, parseQualifiedRoute } from '../src/monid-contracts.ts';

const D = (digit: string) => `sha256:${digit.repeat(64)}`;

// endpointId grammar differs between bases this branch may be reviewed
// against (identifier form on older bases, endpoint-path form on current
// main); probe once with a valid window and reuse the accepted spelling.
function route(validFrom: string, validUntil: string, endpointId: string) {
  return {
    version: MONID_ROUTE_VERSION,
    routeId: 'route-read-01',
    endpointId,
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
    validFrom,
    validUntil,
    lifecycle: 'qualified',
  };
}
const endpointId = (() => {
  try {
    parseQualifiedRoute(route('2026-12-01T00:00:00.000Z', '2027-06-01T00:00:00.000Z', '/search'));
    return '/search';
  } catch {
    return 'endpoint-read-01';
  }
})();

// The executability gate and the adapter run() boundary both require
// validFrom <= now <= validUntil, so a route whose validUntil precedes
// its validFrom contains no usable instant: it parses as qualified yet
// is permanently unavailable. Refuse the inverted window at parse time;
// equal bounds (one inclusive instant) still parse.
test('a qualified route cannot expire before it becomes valid', () => {
  assert.throws(
    () => parseQualifiedRoute(route('2027-06-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', endpointId)),
    /MONID_ROUTE_WINDOW_INVALID/,
  );
  // Same instant spelled with an offset is still inverted.
  assert.throws(
    () => parseQualifiedRoute(route('2027-06-01T02:00:00.000+02:00', '2026-12-01T00:00:00.000Z', endpointId)),
    /MONID_ROUTE_WINDOW_INVALID/,
  );
});

test('equal and ordered route windows still parse', () => {
  assert.equal(
    parseQualifiedRoute(route('2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', endpointId)).routeId,
    'route-read-01',
  );
  assert.equal(
    parseQualifiedRoute(route('2026-12-01T00:00:00.000Z', '2027-06-01T00:00:00.000Z', endpointId)).routeId,
    'route-read-01',
  );
});

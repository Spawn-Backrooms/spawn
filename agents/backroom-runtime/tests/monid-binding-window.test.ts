import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MONID_BINDING_VERSION,
  parseRoomRouteBinding,
} from '../src/monid-contracts.ts';

function binding(overrides: Record<string, unknown> = {}) {
  return {
    version: MONID_BINDING_VERSION,
    roomId: 'room-01',
    routeId: 'route-read-01',
    state: 'enabled',
    enabledBy: 'owner-01',
    enabledAt: '2026-12-09T00:00:00.000Z',
    ...overrides,
  };
}

test('a room route binding cannot expire before it is enabled', () => {
  // The executability gate requires enabledAt <= now <= expiresAt, so a
  // binding whose expiry precedes its enablement can never enable the
  // route at any instant; it must be refused at parse time instead of
  // being stored as an enabled binding that is permanently unavailable.
  assert.throws(
    () => parseRoomRouteBinding(binding({ expiresAt: '2026-12-08T00:00:00.000Z' })),
    /MONID_BINDING_WINDOW_INVALID/,
  );
  // The same instant spelled with an offset is still before enabledAt.
  assert.throws(
    () => parseRoomRouteBinding(binding({ expiresAt: '2026-12-09T00:30:00+01:00' })),
    /MONID_BINDING_WINDOW_INVALID/,
  );
});

test('a binding expiring at or after enablement still parses', () => {
  // Both gate bounds are inclusive, so expiresAt == enabledAt is a
  // one-instant window, and an absent expiry never expires.
  assert.equal(
    parseRoomRouteBinding(binding({ expiresAt: '2026-12-09T00:00:00.000Z' })).expiresAt,
    '2026-12-09T00:00:00.000Z',
  );
  assert.equal(
    parseRoomRouteBinding(binding({ expiresAt: '2027-01-01T00:00:00.000Z' })).state,
    'enabled',
  );
  assert.equal(parseRoomRouteBinding(binding()).expiresAt, undefined);
});

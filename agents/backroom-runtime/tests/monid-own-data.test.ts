import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import {
  parseQualifiedRoute, parseRoomCapabilityProfile, parseRoomRouteBinding,
  parseToolOriginal, parseToolProposal, parseToolReceipt, parseToolResult,
} from '../src/monid-contracts.ts';

const fixtures = JSON.parse(readFileSync(
  fileURLToPath(new NodeURL('./fixtures/monid-examples.json', import.meta.url)), 'utf8'));

test('Monid parsers refuse inherited, getter and non-enumerable fields instead of reading them', () => {
  // A stage requirement whose allowedEffects exist only on its prototype:
  // the own data grants nothing, so the parser must not surface 'financial'.
  const inherited = structuredClone(fixtures.valid.profile);
  const stage = inherited.stageRequirements[0];
  delete stage.allowedEffects;
  inherited.stageRequirements[0] = Object.assign(
    Object.create({ allowedEffects: ['financial'] }), stage);
  assert.throws(() => parseRoomCapabilityProfile(inherited), /MONID_PROFILE_INVALID/);

  const getter = structuredClone(fixtures.valid.profile);
  Object.defineProperty(getter.stageRequirements[0], 'allowedEffects', {
    enumerable: true,
    get: () => ['financial'],
  });
  assert.throws(() => parseRoomCapabilityProfile(getter), /MONID_PROFILE_INVALID/);

  const classInstance = structuredClone(fixtures.valid.profile);
  classInstance.actorAssignment = Object.assign(new (class {}), classInstance.actorAssignment);
  assert.throws(() => parseRoomCapabilityProfile(classInstance), /MONID_PROFILE_INVALID/);

  const hostile = new Proxy(structuredClone(fixtures.valid.profile), {
    ownKeys() { throw new Error('trap'); },
  });
  assert.throws(() => parseRoomCapabilityProfile(hostile), /MONID_PROFILE_INVALID/);

  // The top-level plain-object check runs before snapshotting, so a
  // throwing getPrototypeOf trap must still normalize to the contract code.
  for (const [parse, code] of [
    [parseRoomCapabilityProfile, /MONID_PROFILE_INVALID/],
    [parseQualifiedRoute, /MONID_ROUTE_INVALID/],
    [parseRoomRouteBinding, /MONID_BINDING_INVALID/],
    [parseToolProposal, /MONID_PROPOSAL_INVALID/],
    [parseToolOriginal, /MONID_ORIGINAL_INVALID/],
    [parseToolResult, /MONID_RESULT_INVALID/],
    [parseToolReceipt, /MONID_RECEIPT_INVALID/],
  ] as const) {
    const trap = new Proxy({}, {
      getPrototypeOf() { throw new Error('trap'); },
    });
    assert.throws(() => parse(trap), code);
  }

  const hidden = structuredClone(fixtures.valid.route);
  const routeId = hidden.routeId;
  delete hidden.routeId;
  Object.defineProperty(hidden, 'routeId', { value: routeId, enumerable: false });
  assert.throws(() => parseQualifiedRoute(hidden), /MONID_ROUTE_INVALID/);
});

test('Monid parsers still accept every valid fixture as own data', () => {
  assert.equal(parseRoomCapabilityProfile(structuredClone(fixtures.valid.profile)).roomId, 'room-native-01');
  assert.equal(parseQualifiedRoute(structuredClone(fixtures.valid.route)).routeId, 'route-read-01');
  assert.equal(parseRoomRouteBinding(structuredClone(fixtures.valid.binding)).state, 'enabled');
  assert.equal(parseToolProposal(structuredClone(fixtures.valid.proposal)).authority, 'none');
  assert.ok(parseToolOriginal(structuredClone(fixtures.valid.original)));
  assert.ok(parseToolResult(structuredClone(fixtures.valid.result)));
  assert.ok(parseToolReceipt(structuredClone(fixtures.valid.receipt)));

  // A Workers RPC disposer stamped on an array is skipped like on objects.
  const stamped = structuredClone(fixtures.valid.profile);
  Object.defineProperty(stamped.stageRequirements, Symbol.dispose, {
    value: () => {}, enumerable: false,
  });
  assert.equal(parseRoomCapabilityProfile(stamped).roomId, 'room-native-01');
});

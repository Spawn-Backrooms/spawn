import assert from 'node:assert/strict';
import test from 'node:test';
import {
  privateAgentConversation,
  privateAgentConversationSelector,
} from '../src/private-agent-contract.ts';

const base = {
  owner_id: 'owner',
  project_id: 'project',
  room_id: 'room',
  run_id: 'run',
  run_epoch: 1,
};

test('privateAgentConversation does not mint one id for two selectors', () => {
  // A '~' shifted between components used to join to the same
  // conversation id for both of these different selectors.
  for (const selector of [
    { ...base, owner_id: 'a~b', project_id: 'c' },
    { ...base, owner_id: 'a', project_id: 'b~c' },
    { ...base, room_id: 'room~run' },
    { ...base, run_id: '' },
    { ...base, run_epoch: 0 },
    { ...base, run_epoch: 1.5 },
    { ...base, run_epoch: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    assert.throws(
      () => privateAgentConversation(selector),
      /^Error: PRIVATE_ROOM_RUNTIME_SCOPE_INVALID$/,
      JSON.stringify(selector),
    );
  }
});

test('privateAgentConversation still round-trips a valid selector', () => {
  assert.deepEqual(
    privateAgentConversationSelector(privateAgentConversation(base)),
    base,
  );
});

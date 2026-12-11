import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MODEL_ID, RUNTIME_VERSION, TOOL_VERSION, WIRE_PROTOCOL, parseBinding,
} from '../src/contracts.ts';

const digest = 'sha256:' + 'a'.repeat(64);
const binding = (message: string) => ({
  version: 'spawn.native-runtime-binding.v1', binding_ref: 'b1', tenant_id: 't1',
  room_id: 'r1', work_id: 'w1', command_id: 'c1', actor_id: 'a1',
  authority_ref: 'auth1', accepted_plan_hash: digest, accepted_quote_hash: digest,
  budget_root_id: 'bud1', runtime_version: RUNTIME_VERSION, tool_version: TOOL_VERSION,
  transport: 'synthetic', gateway_protocol: WIRE_PROTOCOL, model_id: MODEL_ID,
  max_output_tokens: 512, deadline_ms: Date.now() + 60_000, message,
});

// The binding message is the single immutable work command dispatched to the
// funded model. A blank-rendering message dispatches a paid run with no task,
// and a lone surrogate has no UTF-8 encoding, so the text the model receives
// is not the text the binding hash was taken over. The preference path
// already refuses both for its task text.
test('parseBinding refuses a blank-rendering work command', () => {
  for (const message of ['   ', '\n\t ', '​', '⁠﻿', ' ​ ']) {
    assert.throws(() => parseBinding(binding(message)), Error, JSON.stringify(message));
  }
});

test('parseBinding refuses a work command with a lone surrogate', () => {
  for (const message of ['\uD800x', 'x\uDC00']) {
    assert.throws(() => parseBinding(binding(message)), Error, JSON.stringify(message));
  }
});

test('parseBinding still accepts a visible work command', () => {
  assert.equal(parseBinding(binding('Run the bounded check.')).message, 'Run the bounded check.');
  assert.equal(parseBinding(binding('  padded task  ')).message, '  padded task  ');
});

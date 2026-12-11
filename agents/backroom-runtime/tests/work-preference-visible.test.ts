import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import type { AcceptedWorkPreference } from '../src/contracts.ts';
import { preferenceTaskMessage } from '../src/work-preference.ts';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const pinFor = (text: string): AcceptedWorkPreference => ({
  version: 'spawn.accepted-work-preference.v1',
  selectionId: 'preference', releaseId: 'release', operationId: 'delivery',
  source: { ownerId: 'source', projectId: 'project', roomId: hash('room') },
  recipient: { ownerId: 'recipient', projectId: 'other-project', audienceId: 'reviewers' },
  childId: 'child', manifestSha256: hash('manifest'),
  revisionBindingDigest: hash('blinded-record'), objectSha256: hash(text),
  acceptedRevision: hash('verified-local-revision'), reviewReceipt: hash('review'),
  acceptanceReceipt: hash('local-acceptance'), authorityReceipt: hash('authority'),
});

// The serialized message is the dispatched user task plus the quoted
// preference. A blank-rendering task dispatches a funded run with no work
// request, and a blank-rendering preference quotes guidance that renders as
// nothing; both were accepted when the pin hash matched the blank text.
test('preferenceTaskMessage refuses a blank-rendering task', () => {
  const text = 'Prefer concise checklists.';
  for (const task of ['   ', '\n\t ', '​', '⁠﻿']) {
    assert.throws(
      () => preferenceTaskMessage(task, text, pinFor(text)),
      /NATIVE_PREFERENCE_TASK_INVALID/,
      JSON.stringify(task),
    );
  }
});

test('preferenceTaskMessage refuses a blank-rendering preference text', () => {
  for (const text of ['   ', '​', '⁠﻿']) {
    assert.throws(
      () => preferenceTaskMessage('run checks', text, pinFor(text)),
      /NATIVE_PREFERENCE_CONTENT_CHANGED/,
      JSON.stringify(text),
    );
  }
});

test('preferenceTaskMessage still serializes a visible task and preference', () => {
  const text = 'Prefer concise checklists.';
  assert.deepEqual(JSON.parse(preferenceTaskMessage('run checks', text, pinFor(text))), {
    task: 'run checks',
    work_preference: { kind: 'preference', authority: 'context_only', text },
  });
});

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

// Noncharacters and the object-replacement character U+FFFC render as
// nothing, but they are neither Default_Ignorable nor combining marks, so
// they survived the visible-text strip: a preference task or text of only
// noncharacters was accepted as visible when the pin hash matched.
test('preferenceTaskMessage refuses a noncharacter-only task', () => {
  const text = 'Prefer concise checklists.';
  for (const task of ['\uFDD0', '\uFFFE', '\uFFFF', '\u{1FFFE}', '\u{10FFFF}', '\uFFFC', ' \uFDD0\uFFFC ']) {
    assert.throws(
      () => preferenceTaskMessage(task, text, pinFor(text)),
      /NATIVE_PREFERENCE_TASK_INVALID/,
      JSON.stringify(task),
    );
  }
});

test('preferenceTaskMessage refuses a noncharacter-only preference text', () => {
  for (const text of ['\uFDD0', '\uFFFE', '\u{2FFFE}', '\uFFFC']) {
    assert.throws(
      () => preferenceTaskMessage('run checks', text, pinFor(text)),
      /NATIVE_PREFERENCE_CONTENT_CHANGED/,
      JSON.stringify(text),
    );
  }
});

test('preferenceTaskMessage still serializes noncharacters inside visible text', () => {
  const text = 'Prefer \uFDD0concise checklists.';
  assert.deepEqual(JSON.parse(preferenceTaskMessage('run \uFFFCchecks', text, pinFor(text))), {
    task: 'run \uFFFCchecks',
    work_preference: { kind: 'preference', authority: 'context_only', text },
  });
});

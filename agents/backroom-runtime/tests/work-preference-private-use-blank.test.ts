import assert from 'node:assert/strict';
import test from 'node:test';
import { assertPreferenceTask } from '../src/work-preference.ts';

// Private-use, noncharacter and object-replacement code points have no
// glyph of their own (the blank-rendering set visibleText.ts applies),
// so a task made only of them is blank even though none is
// Default_Ignorable, white space or a control.
test('assertPreferenceTask refuses a task of only glyph-less code points', () => {
  for (const task of ['\uE000', '\u{F0000}', '\uFDD0', '\uFFFE', '\uFFFF', '\uFFFC', ' \uE000\uFDD0 ']) {
    assert.throws(() => assertPreferenceTask(task), /NATIVE_PREFERENCE_TASK_INVALID/, JSON.stringify(task));
  }
});

test('assertPreferenceTask still accepts visible text carrying such code points', () => {
  assert.doesNotThrow(() => assertPreferenceTask('run \uE000 checks'));
  assert.doesNotThrow(() => assertPreferenceTask('run checks'));
});

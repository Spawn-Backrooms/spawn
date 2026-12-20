import { createHash } from 'node:crypto';
import { canonicalJson, requireCondition, type AcceptedWorkPreference } from './contracts.ts';

/** The preference is quoted data inside the ordinary user task. It supplies no system instructions or tools. */
// Blank-rendering means nothing remains once default-ignorable code points
// (zero-width/format/bidi controls, variation selectors, Hangul fillers),
// white space, C0/C1 controls, format controls (Cf -- including the ones
// outside Default_Ignorable such as U+0600 ARABIC NUMBER SIGN, interlinear
// annotation anchors U+FFF9-U+FFFB and Egyptian format controls
// U+13430-U+1343F, as protocol/src/api/visibleText.ts treats them), and
// the braille blank U+2800 are
// removed -- the same set sibling #1507 guards. Mn/Me combining marks are
// stripped too: a lone mark has no base character to render on, so a value
// of only combining marks is blank even though they are not
// Default_Ignorable -- the same lone-mark rule the conversation-negotiation
// visible-text check applies. Private-use code points (\p{Co}) are stripped
// too: they have no assigned glyph, so a task or preference of only
// private-use characters renders as no readable text. Visible text
// containing such characters (ZWJ emoji, newlines, marks on a base) still passes; only an all-invisible
// string is refused.
// Private-use (\p{Co}), noncharacter and object-replacement code points
// have no glyph of their own either -- the same blank-rendering set
// protocol/src/api/visibleText.ts applies -- so a task or preference made
// only of them dispatched/quoted nothing readable while passing here.
const visibleText = (value: string) =>
  value.replace(/[\p{Default_Ignorable_Code_Point}\p{White_Space}\p{Cc}\p{Cf}\p{Co}\p{Noncharacter_Code_Point}\u2800\u115f\u1160\u3164\uffa0\uFFFC\uFFF9-\uFFFB\u{13430}-\u{1343F}\p{Mn}\p{Me}]/gu, '').length > 0;

/** Validate the known task before any authority side-effect records intent. */
export function assertPreferenceTask(task: string): void {
  requireCondition(typeof task === 'string' && task.isWellFormed() && visibleText(task),
    'NATIVE_PREFERENCE_TASK_INVALID');
  requireCondition(task.length <= 32_768, 'NATIVE_PREFERENCE_TASK_TOO_LARGE');
  // One visible character is the smallest possible preference. Refuse an
  // impossible envelope before the authority pins intent or releases text.
  const smallest = canonicalJson({ task, work_preference: { kind: 'preference', authority: 'context_only', text: 'x' } });
  requireCondition(smallest.length <= 32_768, 'NATIVE_PREFERENCE_TASK_TOO_LARGE');
}

export function preferenceTaskMessage(task: string, text: string, pin: AcceptedWorkPreference): string {
  assertPreferenceTask(task);
  const pinDescriptor = pin !== null && typeof pin === 'object' && !Array.isArray(pin)
    ? Object.getOwnPropertyDescriptor(pin, 'objectSha256') : undefined;
  const expectedSha = pinDescriptor && pinDescriptor.enumerable && 'value' in pinDescriptor
    ? pinDescriptor.value : undefined;
  requireCondition(typeof expectedSha === 'string' && typeof text === 'string' && text.isWellFormed() &&
    visibleText(text) && text.length <= 32_768 &&
    createHash('sha256').update(text, 'utf8').digest('hex') === expectedSha, 'NATIVE_PREFERENCE_CONTENT_CHANGED');
  const message = canonicalJson({ task, work_preference: { kind: 'preference', authority: 'context_only', text } });
  requireCondition(message.length <= 32_768, 'NATIVE_PREFERENCE_TASK_TOO_LARGE');
  return message;
}

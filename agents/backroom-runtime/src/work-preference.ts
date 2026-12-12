import { createHash } from 'node:crypto';
import { canonicalJson, requireCondition, type AcceptedWorkPreference } from './contracts.ts';

/** The preference is quoted data inside the ordinary user task. It supplies no system instructions or tools. */
/** Refuse a task that can never fit beside the preference text, before the
 * authority is asked to pin the binding and release that text. The smallest
 * possible text is one character, so the serialized form with a one-character
 * text is the exact lower bound for every real preference text. */
export function requirePreferenceTaskFits(task: string): void {
  requireCondition(typeof task === 'string' && task.isWellFormed() && task.length > 0,
    'NATIVE_PREFERENCE_TASK_INVALID');
  requireCondition(task.length <= 32_768, 'NATIVE_PREFERENCE_TASK_TOO_LARGE');
  const smallest = canonicalJson({ task, work_preference: { kind: 'preference', authority: 'context_only', text: 'x' } });
  requireCondition(smallest.length <= 32_768, 'NATIVE_PREFERENCE_TASK_TOO_LARGE');
}

export function preferenceTaskMessage(task: string, text: string, pin: AcceptedWorkPreference): string {
  requirePreferenceTaskFits(task);
  const pinDescriptor = pin !== null && typeof pin === 'object' && !Array.isArray(pin)
    ? Object.getOwnPropertyDescriptor(pin, 'objectSha256') : undefined;
  const expectedSha = pinDescriptor && pinDescriptor.enumerable && 'value' in pinDescriptor
    ? pinDescriptor.value : undefined;
  requireCondition(typeof expectedSha === 'string' && typeof text === 'string' && text.isWellFormed() &&
    text.length > 0 && text.length <= 32_768 &&
    createHash('sha256').update(text, 'utf8').digest('hex') === expectedSha, 'NATIVE_PREFERENCE_CONTENT_CHANGED');
  const message = canonicalJson({ task, work_preference: { kind: 'preference', authority: 'context_only', text } });
  requireCondition(message.length <= 32_768, 'NATIVE_PREFERENCE_TASK_TOO_LARGE');
  return message;
}

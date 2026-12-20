import { expect, test } from 'vitest';
import {
  hasOnlyDataFields,
  snapshotDataFields,
} from '../src/backroom-privacy/knowledge-release-profile.ts';

test('snapshotDataFields refuses a field list that names one field twice', () => {
  // With a repeated name the own-key count still matched, so an unlisted
  // field rode along unread and the snapshot claimed only listed fields.
  expect(snapshotDataFields({ a: 1, b: 2 }, ['a', 'a'])).toBeNull();
  expect(hasOnlyDataFields({ a: 1, b: 2 }, ['a', 'a'])).toBe(false);
  expect(snapshotDataFields({ a: 1 }, ['a', 'a'])).toBeNull();
});

test('snapshotDataFields still snapshots an exact distinct field list', () => {
  expect(snapshotDataFields({ a: 1, b: 2 }, ['a', 'b'])).toEqual({ a: 1, b: 2 });
  expect(hasOnlyDataFields({ a: 1, b: 2 }, ['a', 'b'])).toBe(true);
  expect(snapshotDataFields({ a: 1, b: 2, c: 3 }, ['a', 'b'])).toBeNull();
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { boundedFile, runPinnedVerifier } from './handoff.mjs';

const dir = mkdtempSync(join(tmpdir(), 'spawn-bounded-file-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('boundedFile refuses a FIFO instead of blocking on open', t => {
  if (process.platform === 'win32') return t.skip('no mkfifo on win32');
  const fifo = join(dir, 'pipe');
  execFileSync('mkfifo', [fifo]);
  assert.throws(() => boundedFile(fifo, 4096), /file exceeds profile limits/);
  assert.throws(
    () => runPinnedVerifier(fifo, '0'.repeat(64), [], Buffer.alloc(0), 'test'),
    /unapproved local verifier/,
  );
});

test('boundedFile still reads a regular file within the limit', () => {
  const path = join(dir, 'input');
  writeFileSync(path, 'hello');
  assert.equal(boundedFile(path, 4096).toString(), 'hello');
  assert.throws(() => boundedFile(path, 4), /file exceeds profile limits/);
});

test('boundedFile refuses a limit that is not a non-negative safe integer', () => {
  const path = join(dir, 'input');
  writeFileSync(path, 'hello');
  // A NaN limit used to compare false against the file size, so the whole
  // file was read with no bound at all; Infinity did the same openly.
  for (const limit of [Number.NaN, Number.POSITIVE_INFINITY, -1, 2.5, '4096', undefined]) {
    assert.throws(() => boundedFile(path, limit), /invalid file limit/);
  }
  assert.equal(boundedFile(path, 5).toString(), 'hello');
  assert.throws(() => boundedFile(path, 0), /file exceeds profile limits/);
});

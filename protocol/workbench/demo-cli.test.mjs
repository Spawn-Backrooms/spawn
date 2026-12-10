import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./demo.mjs', import.meta.url));

function runDemo(args) {
  return execFileSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

test('workbench demo CLI rejects unknown or duplicate flags before creating temp dirs', () => {
  for (const bad of [['--unknown'], ['--keep', '--keep'], ['--keep', '--extra']]) {
    assert.throws(
      () => runDemo(bad),
      err => typeof err?.stderr === 'string' && err.stderr.includes('Usage: node protocol/workbench/demo.mjs [--keep]'),
    );
  }
});

test('workbench demo CLI runs default mode cleanly and supports --keep', () => {
  const defaultOut = JSON.parse(runDemo([]));
  assert.equal(defaultOut.profile, 'local-synthetic-only');
  assert.equal(defaultOut.retainedDirectory, null);

  const keptOut = JSON.parse(runDemo(['--keep']));
  assert.equal(typeof keptOut.retainedDirectory, 'string');
  assert.equal(existsSync(keptOut.retainedDirectory), true);
  rmSync(keptOut.retainedDirectory, { recursive: true, force: true });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dirBytes } from './capacity-harness.mjs';

test('dirBytes counts nested regular files and ignores symlinks', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spawn-capacity-storage-'));
  try {
    writeFileSync(join(dir, 'store.sqlite'), '12345');
    writeFileSync(join(dir, 'store.sqlite-wal'), '123');
    mkdirSync(join(dir, 'nested'));
    writeFileSync(join(dir, 'nested', 'extra.sqlite'), '1234567');
    writeFileSync(join(dir, 'nested', 'extra.sqlite-shm'), '12');
    symlinkSync(join(dir, 'store.sqlite'), join(dir, 'alias.sqlite'));
    symlinkSync(join(dir, 'missing.sqlite'), join(dir, 'broken.sqlite'));
    symlinkSync(join(dir, 'nested'), join(dir, 'nested-alias'));
    assert.deepEqual(dirBytes(dir), { db_bytes: 12, wal_shm_bytes: 5 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

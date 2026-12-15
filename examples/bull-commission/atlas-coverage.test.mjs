import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const command = fileURLToPath(new URL('./atlas-coverage.mjs', import.meta.url));
const snapshot = JSON.parse(readFileSync(new URL('../../backrooms/catalogue/bull-atlas.v1.json', import.meta.url), 'utf8'));
const run = (entry, ...args) => spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' });

test('the coverage register prints when the CLI is reached through a symlinked file or directory', t => {
  // Node resolves symlinks for import.meta.url but keeps process.argv[1] as typed, as for a
  // bin-style link or a linked worktree, so a lexical entry check skipped the CLI body.
  const direct = run(command);
  assert.equal(direct.status, 0, direct.stderr);
  const register = JSON.parse(direct.stdout);
  assert.equal(register.rooms.length, snapshot.rooms.length);
  assert.ok(register.rooms.every(room => room.status === 'directory_not_checked'));
  const home = mkdtempSync(join(tmpdir(), 'bull-atlas-coverage-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const linkedFile = join(home, 'atlas-coverage.mjs');
  symlinkSync(command, linkedFile);
  symlinkSync(dirname(command), join(home, 'linked-examples'), 'dir');
  for (const alias of [linkedFile, join(home, 'linked-examples', 'atlas-coverage.mjs')]) {
    assert.equal(realpathSync(alias), realpathSync(command));
    assert.notEqual(alias, command);
    const linked = run(alias);
    assert.equal(linked.status, 0, linked.stderr);
    assert.deepEqual(JSON.parse(linked.stdout), register);
  }
  const usage = run(linkedFile, '--export', 'only-one-argument');
  assert.equal(usage.status, 1);
  assert.match(usage.stderr, /Usage: atlas-coverage\.mjs/);
});

test('the coverage register refuses a snapshot naming rooms twice', t => {
  // JSON.parse keeps only the last duplicate, so a snapshot naming rooms
  // twice would be assessed as the second array while a reader that keeps
  // the first (or the acceptance register, which already refuses duplicate
  // keys in this same atlas) sees a different atlas.
  const home = mkdtempSync(join(tmpdir(), 'bull-atlas-duplicate-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bull = join(home, 'examples', 'bull-commission');
  mkdirSync(join(home, 'backrooms', 'catalogue'), { recursive: true });
  mkdirSync(bull, { recursive: true });
  copyFileSync(command, join(bull, 'atlas-coverage.mjs'));
  copyFileSync(join(dirname(command), 'plan.mjs'), join(bull, 'plan.mjs'));
  copyFileSync(join(dirname(command), 'cli-entry.mjs'), join(bull, 'cli-entry.mjs'));
  mkdirSync(join(home, 'protocol', 'spawn-backend'), { recursive: true });
  cpSync(fileURLToPath(new URL('../../protocol/spawn-backend/src', import.meta.url)),
    join(home, 'protocol', 'spawn-backend', 'src'), { recursive: true });
  symlinkSync(fileURLToPath(new URL('../../protocol/node_modules', import.meta.url)),
    join(home, 'protocol', 'node_modules'), 'dir');
  symlinkSync(fileURLToPath(new URL('../../connectors', import.meta.url)), join(home, 'connectors'), 'dir');
  for (const [snapshotText, key] of [
    ['{"version":1,"rooms":[],"rooms":[],"native_targets":[]}\n', 'rooms'],
    // A duplicated key nested inside a room object is refused too: the
    // any-depth claim in atlas-coverage.mjs is pinned here, not just the
    // top-level rooms key.
    ['{"version":1,"rooms":[{"id":"room-1","id":"room-2"}],"native_targets":[]}\n', 'id'],
  ]) {
    writeFileSync(join(home, 'backrooms', 'catalogue', 'bull-atlas.v1.json'), snapshotText);
    const result = run(join(bull, 'atlas-coverage.mjs'));
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, new RegExp(`duplicate key "${key}"`));
  }
});

test('projection rejects duplicate residents and unknown stage roles', t => {
  const home = mkdtempSync(join(tmpdir(), 'bull-atlas-roles-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const importer = join(home, 'importer.mjs');
  const room = residents => ({
    id: 'room-1', residents, brief: 'brief', output: 'output',
    acceptance: 'acceptance',
    workflow: [{ id: 'stage-1', roleId: 'resident-1' }], exchanges: [],
  });
  for (const [residents, pattern] of [
    [[{ id: 'resident-1', kind: 'agent' }, { id: 'resident-1', kind: 'human' }],
      /Duplicate resident resident-1/],
    [[{ id: 'other', kind: 'agent' }], /Unknown resident resident-1/],
  ]) {
    writeFileSync(importer,
      `const { projectBullCatalogue } = await import(${JSON.stringify(new URL('./atlas-coverage.mjs', import.meta.url).href)});\n` +
      `projectBullCatalogue([${JSON.stringify(room(residents))}], []);\n`);
    const result = run(importer);
    assert.equal(result.status, 1);
    assert.match(result.stderr, pattern);
  }
});

test('importing the module for its projection does not run the CLI', t => {
  const home = mkdtempSync(join(tmpdir(), 'bull-atlas-import-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const importer = join(home, 'importer.mjs');
  writeFileSync(importer, `const { projectBullCatalogue } = await import(${JSON.stringify(new URL('./atlas-coverage.mjs', import.meta.url).href)});\nprocess.stdout.write(typeof projectBullCatalogue);\n`);
  const imported = run(importer);
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(imported.stdout, 'function');
});

test('projection rejects duplicate room, stage and native-target ids and unknown exchange targets', t => {
  const home = mkdtempSync(join(tmpdir(), 'bull-atlas-ids-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const importer = join(home, 'importer.mjs');
  const room = (overrides = {}) => ({
    id: 'room-1', residents: [{ id: 'resident-1', kind: 'agent' }],
    brief: 'brief', output: 'output', acceptance: 'acceptance',
    workflow: [{ id: 'stage-1', roleId: 'resident-1' }], exchanges: [],
    ...overrides,
  });
  const cases = [
    [[room(), room()], [], /Duplicate room room-1/],
    [[room({ workflow: [{ id: 'stage-1', roleId: 'resident-1' }, { id: 'stage-1', roleId: 'resident-1' }] })], [], /Duplicate stage stage-1/],
    [[room()], [['target-1', 'room-1'], ['target-1', 'room-1']], /Duplicate native target target-1/],
    [[room()], [['room-1', 'room-1']], /Duplicate native target room-1/],
    [[room({ exchanges: [{ target: 'nowhere', description: 'hi' }] })], [], /Unknown exchange target nowhere/],
  ];
  for (const [rooms, targets, pattern] of cases) {
    writeFileSync(importer,
      `const { projectBullCatalogue } = await import(${JSON.stringify(new URL('./atlas-coverage.mjs', import.meta.url).href)});\n` +
      `projectBullCatalogue(${JSON.stringify(rooms)}, ${JSON.stringify(targets)});\n`);
    const result = run(importer);
    assert.equal(result.status, 1, pattern.source);
    assert.match(result.stderr, pattern);
  }
});

test('projection keeps native targets from a one-shot iterable', t => {
  const home = mkdtempSync(join(tmpdir(), 'bull-atlas-oneshot-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const importer = join(home, 'importer.mjs');
  const room = {
    id: 'room-1', residents: [{ id: 'resident-1', kind: 'agent' }],
    brief: 'brief', output: 'output', acceptance: 'acceptance',
    workflow: [{ id: 'stage-1', roleId: 'resident-1' }],
    exchanges: [{ target: 'target-1', description: 'hi' }],
  };
  writeFileSync(importer,
    `const { projectBullCatalogue } = await import(${JSON.stringify(new URL('./atlas-coverage.mjs', import.meta.url).href)});\n` +
    `function* targets() { yield ['target-1', 'room-1']; yield ['target-2', 'room-1']; }\n` +
    `process.stdout.write(JSON.stringify(projectBullCatalogue([${JSON.stringify(room)}], targets()).native_targets));\n`);
  const result = run(importer);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [
    { id: 'target-1', room_id: 'room-1' },
    { id: 'target-2', room_id: 'room-1' },
  ]);
});

test('export refuses to overwrite its input catalogue', t => {
  const home = mkdtempSync(join(tmpdir(), 'bull-atlas-overwrite-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const input = join(home, 'catalog.ts');
  const source = 'export const discoveryRooms = [];\nexport const nativeExchangeTargets = [];\n';
  writeFileSync(input, source);
  const alias = join(home, 'alias.ts');
  symlinkSync(input, alias);
  const hardLink = join(home, 'hard-link.ts');
  linkSync(input, hardLink);
  for (const output of [input, alias, hardLink]) {
    const result = run(command, '--export', input, output);
    assert.equal(result.status, 1, output);
    assert.match(result.stderr, /must not overwrite the input catalogue/);
    assert.equal(readFileSync(input, 'utf8'), source);
  }
});

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstat, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPOSITORY_ROOT = path.resolve(packageRoot, '../..');
export const PACKAGE_PATH = 'examples/observatory';
export const WORKFLOW_PATH = '.github/workflows/observatory.yml';
const classes = new Set(['private-managed-export', 'reviewed-public-overlay']);
const decisionStates = new Set(['implemented', 'approved-direction', 'proposed', 'unresolved', 'superseded']);
const revisionPattern = /^[0-9a-f]{40}$/;
const scopes = [PACKAGE_PATH, WORKFLOW_PATH];
const git = (root, args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

export class OwnershipError extends Error {
  constructor(code, details = []) {
    super(code);
    this.name = 'OwnershipError';
    this.code = code;
    this.details = details.slice(0, 20);
  }
}

function requireCondition(condition, code, details = []) {
  if (!condition) throw new OwnershipError(code, details);
}

function safePath(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 1024
    && !/[\\\u0000-\u001f\u007f]/.test(value) && !value.startsWith('/')
    && !value.includes(':') && value.split('/').every(part => part && part !== '.' && part !== '..');
}

function scoped(value) {
  return value === WORKFLOW_PATH || value.startsWith(`${PACKAGE_PATH}/`);
}

export function validateOwnershipRegistry(registry) {
  requireCondition(registry?.schema_version === 'observatory-ownership/v1', 'OWNERSHIP_SCHEMA');
  requireCondition(registry.repository === 'Spawn-Backrooms/spawn' && registry.package_path === PACKAGE_PATH, 'OWNERSHIP_SCOPE');
  requireCondition(registry.canonical_proposal?.status === 'pending-coordinator-acceptance'
    && registry.canonical_proposal?.approval_receipt === null, 'OWNERSHIP_APPROVAL_STATE');
  requireCondition(Array.isArray(registry.rules) && registry.rules.length > 0 && registry.rules.length <= 100, 'OWNERSHIP_RULES');
  const selectors = new Set();
  for (const rule of registry.rules) {
    requireCondition(rule && ['file', 'directory'].includes(rule.match) && safePath(rule.path) && scoped(rule.path)
      && (rule.match !== 'directory' || rule.path.startsWith(`${PACKAGE_PATH}/`)), 'OWNERSHIP_RULE_PATH');
    requireCondition(classes.has(rule.current_class) && typeof rule.owner_role === 'string' && rule.owner_role.length > 0
      && typeof rule.change_direction === 'string' && rule.change_direction.length > 0 && typeof rule.purpose === 'string' && rule.purpose.length > 0, 'OWNERSHIP_RULE_METADATA');
    requireCondition(!selectors.has(rule.path), 'OWNERSHIP_DUPLICATE_RULE', [rule.path]);
    selectors.add(rule.path);
  }
  for (const rule of registry.rules) {
    requireCondition(!registry.rules.some(other => other !== rule && other.match === 'directory' && rule.path.startsWith(`${other.path}/`)), 'OWNERSHIP_OVERLAPPING_RULE', [rule.path]);
  }
  return registry;
}

export function classifyPaths(paths, registry) {
  validateOwnershipRegistry(registry);
  requireCondition(Array.isArray(paths) && new Set(paths).size === paths.length, 'OWNERSHIP_DUPLICATE_PATH');
  const unclassified = [];
  for (const value of paths) {
    requireCondition(safePath(value) && scoped(value), 'OWNERSHIP_UNSAFE_PATH');
    const matches = registry.rules.filter(rule => rule.match === 'file' ? value === rule.path : value.startsWith(`${rule.path}/`));
    if (matches.length !== 1) unclassified.push(value);
  }
  requireCondition(unclassified.length === 0, 'OWNERSHIP_UNCLASSIFIED_PATH', unclassified);
  return { classified_files: paths.length, path_rules: registry.rules.length };
}

// Git includes tracked files even when a later ignore rule would hide them.
// Untracked ignored build caches are outside the publication candidate.
export function publicationPaths(root = REPOSITORY_ROOT) {
  return [...new Set(git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', ...scopes]).split('\0').filter(Boolean))].sort();
}

export function validateInventory(inventory) {
  requireCondition(inventory?.schema_version === 'observatory-retention/v1' && revisionPattern.test(inventory.source_commit)
    && revisionPattern.test(inventory.source_tree) && inventory.repository === 'Spawn-Backrooms/spawn', 'RETENTION_SCHEMA');
  requireCondition(Array.isArray(inventory.files) && inventory.files.length > 0, 'RETENTION_FILES');
  const paths = new Set();
  for (const file of inventory.files) {
    requireCondition(safePath(file?.path) && scoped(file.path) && revisionPattern.test(file.git_blob)
      && ['100644', '100755'].includes(file.mode), 'RETENTION_ENTRY');
    requireCondition(!paths.has(file.path), 'RETENTION_DUPLICATE_PATH');
    paths.add(file.path);
  }
  return inventory;
}

export function createRevisionInventory(root, revision) {
  requireCondition(revisionPattern.test(revision), 'RETENTION_EXACT_REVISION_REQUIRED');
  const actual = git(root, ['rev-parse', `${revision}^{commit}`]).trim();
  requireCondition(actual === revision, 'RETENTION_EXACT_REVISION_REQUIRED');
  const files = git(root, ['ls-tree', '-rz', revision, '--', ...scopes]).split('\0').filter(Boolean).map(line => {
    const match = /^(\d{6}) blob ([0-9a-f]{40})\t(.+)$/.exec(line);
    requireCondition(match, 'RETENTION_UNSUPPORTED_GIT_ENTRY');
    return { path: match[3], mode: match[1], git_blob: match[2] };
  });
  return validateInventory({ schema_version: 'observatory-retention/v1', repository: 'Spawn-Backrooms/spawn', source_commit: revision,
    source_tree: git(root, ['rev-parse', `${revision}^{tree}`]).trim(), files });
}

async function assertRegularWithin(root, relative) {
  const segments = relative.split('/');
  let current = path.resolve(root);
  for (let index = 0; index < segments.length; index++) {
    current = path.join(current, segments[index]);
    let stat;
    try { stat = await lstat(current); } catch (error) {
      if (error.code === 'ENOENT') throw new OwnershipError('RETENTION_MISSING', [relative]);
      throw error;
    }
    requireCondition(!stat.isSymbolicLink(), 'RETENTION_SYMLINK', [relative]);
    requireCondition(index === segments.length - 1 ? stat.isFile() : stat.isDirectory(), 'RETENTION_FILE_TYPE', [relative]);
    if (index === segments.length - 1) return { stat, absolute: current };
  }
}

export async function auditRetention(inventory, candidateRoot) {
  validateInventory(inventory);
  const failures = [];
  for (const entry of inventory.files) {
    try {
      const { stat, absolute } = await assertRegularWithin(candidateRoot, entry.path);
      const mode = (stat.mode & 0o111) ? '100755' : '100644';
      requireCondition(mode === entry.mode, 'RETENTION_MODE', [entry.path]);
      const bytes = await readFile(absolute);
      const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
      requireCondition(blob === entry.git_blob, 'RETENTION_CONTENT', [entry.path]);
    } catch (error) {
      if (!(error instanceof OwnershipError)) throw error;
      failures.push({ code: error.code, path: entry.path });
    }
  }
  requireCondition(failures.length === 0, 'RETENTION_FAILED', failures);
  return { source_commit: inventory.source_commit, retained_files: inventory.files.length, exact_modes_and_bytes: true,
    native_exporter_executed: false, native_adoption_qualified: false };
}

export function validateDecisions(register) {
  requireCondition(register?.schema_version === 'observatory-decisions/v1' && Array.isArray(register.decisions) && register.decisions.length > 0, 'DECISIONS_SCHEMA');
  const ids = new Set();
  for (const item of register.decisions) {
    requireCondition(typeof item.id === 'string' && item.id.length > 0 && !ids.has(item.id), 'DECISIONS_ID');
    ids.add(item.id);
    requireCondition(decisionStates.has(item.state) && Number.isSafeInteger(item.owner_issue) && item.owner_issue > 0
      && typeof item.consequence === 'string' && item.consequence.length > 0 && typeof item.demonstration === 'string' && item.demonstration.length > 0
      && Array.isArray(item.sources) && item.sources.length > 0 && item.sources.every(source => typeof source === 'string' && source.length > 0)
      && Array.isArray(item.affected_paths) && item.affected_paths.every(safePath), 'DECISIONS_METADATA');
  }
  return { decisions: register.decisions.length, unresolved: register.decisions.filter(item => item.state === 'unresolved').length };
}

export async function checkOwnership(root = REPOSITORY_ROOT) {
  const registry = JSON.parse(await readFile(path.join(root, PACKAGE_PATH, 'ownership/paths.v1.json'), 'utf8'));
  const decisions = JSON.parse(await readFile(path.join(root, PACKAGE_PATH, 'ownership/decisions.v1.json'), 'utf8'));
  const baseline = JSON.parse(await readFile(path.join(root, PACKAGE_PATH, 'ownership/baseline.edb8cf2.json'), 'utf8'));
  validateInventory(baseline);
  classifyPaths(baseline.files.map(file => file.path), registry);
  const paths = publicationPaths(root);
  const result = classifyPaths(paths, registry);
  // A tracked deletion is still returned by git ls-files, so reject it here.
  for (const relative of paths) await assertRegularWithin(root, relative);
  return { ...result, ...validateDecisions(decisions), baseline_files: baseline.files.length,
    baseline_commit: baseline.source_commit, canonical_proposal: registry.canonical_proposal.status };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) return checkOwnership();
  if (args.length === 4 && args[0] === '--inventory-ref' && args[2] === '--write-inventory') {
    const inventory = createRevisionInventory(REPOSITORY_ROOT, args[1]);
    await writeFile(args[3], `${JSON.stringify(inventory, null, 2)}\n`);
    return { written: args[3], source_commit: inventory.source_commit, files: inventory.files.length };
  }
  if (args.length === 4 && args[0] === '--retention' && args[2] === '--candidate-root') {
    return auditRetention(JSON.parse(await readFile(args[1], 'utf8')), args[3]);
  }
  throw new OwnershipError('OWNERSHIP_USAGE');
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try { console.log(JSON.stringify({ status: 'pass', ...await main() }, null, 2)); }
  catch (error) { console.error(JSON.stringify({ status: 'fail', code: error.code || 'OWNERSHIP_IO', details: error.details || [] })); process.exitCode = 1; }
}

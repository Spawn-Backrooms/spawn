// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateAtlasCatalog } from '../web/atlas/catalog.js';

const fail = message => { throw new Error(`public-catalog: ${message}`); };
const hash = value => createHash('sha256').update(value).digest('hex');
const canonical = value => JSON.stringify(value, (_key, item) => item && !Array.isArray(item) && typeof item === 'object' ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
const same = (left, right) => canonical(left) === canonical(right);
const groupNames = ['s', 'c', 'l', 'u', 'd', 'f', 'p', 'm', 'h', 'g'];
const expansion = 'y=[...s,...c,...l,...u,...d,...f,...p,...m,...h,...g].map(e=>({...e,residents:e.residents.map(t=>({...t,instruction:e.workflow.filter(e=>e.roleId===t.id).map(e=>e.action).join(` `)}))}))';

// Parse data, never JavaScript. Calls, spreads, computed keys and interpolation
// inside a selected literal all fail. The complete bundle remains source-pinned.
export class CatalogLiteralParser {
  constructor(text, position = 0) { this.text = text; this.position = position; }
  whitespace() { while (/\s/.test(this.text[this.position] ?? '') && this.position < this.text.length) this.position++; }
  token(token) { this.whitespace(); if (!this.text.startsWith(token, this.position)) fail(`expected ${token} at ${this.position}`); this.position += token.length; }
  string() {
    const delimiter = this.text[this.position++]; let result = '';
    const escapes = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0', '\\': '\\', '`': '`', "'": "'", '"': '"', '$': '$' };
    while (this.position < this.text.length) {
      const char = this.text[this.position++];
      if (char === delimiter) return result;
      if (delimiter === '`' && char === '$' && this.text[this.position] === '{') fail('template interpolation forbidden');
      if (char !== '\\') { result += char; continue; }
      const escape = this.text[this.position++];
      if (Object.hasOwn(escapes, escape)) { result += escapes[escape]; continue; }
      if (escape === 'u' || escape === 'x') {
        const length = escape === 'u' ? 4 : 2; const digits = this.text.slice(this.position, this.position + length);
        if (!(new RegExp(`^[0-9a-fA-F]{${length}}$`)).test(digits)) fail('invalid string escape');
        result += String.fromCharCode(Number.parseInt(digits, 16)); this.position += length; continue;
      }
      fail(`unsupported string escape ${escape}`);
    }
    fail('unterminated string');
  }
  value(depth = 0) {
    if (depth > 20) fail('literal nesting exceeds bound');
    this.whitespace(); const char = this.text[this.position];
    if (['`', '"', "'"].includes(char)) return this.string();
    if (char === '[') {
      this.position++; const result = []; this.whitespace();
      if (this.text[this.position] === ']') { this.position++; return result; }
      while (this.position < this.text.length) {
        result.push(this.value(depth + 1)); this.whitespace(); const next = this.text[this.position++];
        if (next === ']') return result;
        if (next !== ',') fail(`expected array separator at ${this.position}`);
      }
      fail('unterminated array');
    }
    if (char === '{') {
      this.position++; const result = Object.create(null); this.whitespace();
      if (this.text[this.position] === '}') { this.position++; return result; }
      while (this.position < this.text.length) {
        this.whitespace(); let key;
        if (['`', '"', "'"].includes(this.text[this.position])) key = this.string();
        else { const match = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(this.text.slice(this.position)); if (!match) fail(`invalid object key at ${this.position}`); key = match[0]; this.position += key.length; }
        if (Object.hasOwn(result, key) || ['__proto__', 'constructor', 'prototype'].includes(key)) fail(`duplicate or unsafe key ${key}`);
        this.token(':'); result[key] = this.value(depth + 1); this.whitespace(); const next = this.text[this.position++];
        if (next === '}') return result;
        if (next !== ',') fail(`expected object separator at ${this.position}`);
      }
      fail('unterminated object');
    }
    for (const [token, value] of [['true', true], ['false', false], ['null', null]]) if (this.text.startsWith(token, this.position)) { this.position += token.length; return value; }
    const number = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(this.text.slice(this.position));
    if (number) { this.position += number[0].length; const value = Number(number[0]); if (!Number.isFinite(value)) fail('nonfinite number'); return value; }
    fail(`nonliteral expression at ${this.position}`);
  }
}

export function parsePublicCatalog(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 200_000 || text.startsWith('\ufeff')) fail('invalid bundle size or BOM');
  const arrays = new Map();
  for (const match of text.matchAll(/(?:var |,)([A-Za-z_$][\w$]*)=\[\{id:/g)) {
    if (arrays.has(match[1])) fail(`duplicate declaration ${match[1]}`);
    arrays.set(match[1], new CatalogLiteralParser(text, match.index + match[0].length - '[{id:'.length).value());
  }
  if (!same([...arrays.keys()].sort(), [...groupNames, '_'].sort()) || text.split(expansion).length !== 2) fail('reviewed declarations or instruction expansion changed');
  const rooms = groupNames.flatMap(name => arrays.get(name));
  for (const room of rooms) {
    if (!Array.isArray(room.residents) || !Array.isArray(room.workflow)) fail(`missing role/workflow records ${room.id}`);
    room.residents = room.residents.map(role => ({ ...role, instruction: room.workflow.filter(step => step.roleId === role.id).map(step => step.action).join(' ') }));
  }
  const native = [...text.matchAll(/,v=new Map\(/g)]; if (native.length !== 1) fail('native declaration changed');
  const pairs = new CatalogLiteralParser(text, native[0].index + native[0][0].length).value();
  if (!Array.isArray(pairs) || pairs.some(pair => !Array.isArray(pair) || pair.length !== 2 || pair.some(value => typeof value !== 'string'))) fail('invalid native pairs');
  return { districts: arrays.get('_'), rooms, native_targets: pairs.map(([id, room_id]) => ({ id, room_id })) };
}

function ids(rows, label) {
  if (!Array.isArray(rows) || rows.some(row => typeof row?.id !== 'string' || !row.id)) fail(`missing ${label}`);
  const values = rows.map(row => row.id); if (new Set(values).size !== values.length) fail(`duplicate ${label}`); return new Set(values);
}

export function validatePublicCatalog(catalog, metadata, atlas, receipt) {
  const roomIds = ids(catalog.rooms, 'blueprints'); const districtIds = ids(catalog.districts, 'districts');
  const topics = catalog.districts.flatMap(district => district.topics.map(topic => ({ id: topic.id, label: topic.name, districtId: district.id })));
  const topicIds = ids(topics, 'topics'); ids(catalog.native_targets, 'native labels');
  if (roomIds.size !== 100 || districtIds.size !== 10 || topicIds.size !== 31 || atlas.rooms.length !== 100 || atlas.rooms.some(room => !roomIds.has(room.id))) fail('source roster mismatch');
  const projected = catalog.rooms.map(room => {
    if (!districtIds.has(room.district) || !topics.some(topic => topic.id === room.topic && topic.districtId === room.district)) fail(`district/topic mismatch ${room.id}`);
    const roleIds = ids(room.residents, `roles ${room.id}`); ids(room.workflow, `stages ${room.id}`);
    if (room.residents.some(role => !['human', 'agent'].includes(role.kind)) || room.workflow.some(step => !roleIds.has(step.roleId))) fail(`role binding mismatch ${room.id}`);
    return { id: room.id, definition_hash: `sha256:${hash(canonical(room))}`, input: room.brief, deliverable: room.output, acceptance: room.acceptance,
      stages: room.workflow.map(step => ({ id: step.id, contributor: room.residents.find(role => role.id === step.roleId).kind, evidence: step.manualEvidence ?? 'text' })),
      exchanges: room.exchanges.map(edge => ({ target: edge.target, request: edge.description })) };
  }).sort((a, b) => a.id.localeCompare(b.id, 'en'));
  if (!same(projected, atlas.rooms)) fail('full definition hash or atlas projection mismatch');
  if (!same([...catalog.native_targets].sort((a,b) => a.id.localeCompare(b.id, 'en')), atlas.native_targets)) fail('native identity mismatch');
  if (receipt?.format !== 'spawn-observatory.public-catalog-source/v1' || receipt.source?.assetUrl !== 'https://spawnbackrooms.com/assets/catalog-BMntsbsg.js') fail('invalid admission receipt');
  const expected = {
    format: 'spawn-observatory.atlas-metadata/v1', source: receipt.source,
    districts: catalog.districts.map(district => ({ id: district.id, label: district.name, description: district.description })), topics,
    blueprints: [...catalog.rooms].sort((a,b) => a.id.localeCompare(b.id, 'en')).map(room => ({ id: room.id, districtId: room.district, topicId: room.topic, capability: room.capability, method: room.method, workspaceKind: room.workspaceKind, nativeCapabilities: room.nativeCapabilities, requirements: room.requirements, tags: room.tags, residents: room.residents, workflow: room.workflow })),
  };
  if (!same(expected, metadata)) fail('metadata derivation mismatch');
  const roles = catalog.rooms.flatMap(room => room.residents);
  if (roles.filter(role => role.kind === 'agent').length !== 184 || roles.filter(role => role.kind === 'human').length !== 97) fail('proposed role denominator mismatch');
  return { blueprints: 100, definitionHashMatches: 100, districts: 10, topics: 31, proposedAgentRoles: 184, proposedHumanRoles: 97, stageRoleBindings: projected.reduce((sum,room) => sum + room.stages.length,0), directedRequests: projected.reduce((sum,room) => sum + room.exchanges.length,0), nativeTargets: catalog.native_targets.length, bundleExecuted: false };
}

export const publicCatalogEvidencePaths = Object.freeze([
  'coverage/sources/public-catalog/backrooms-http.html',
  'coverage/sources/public-catalog/backrooms-rendered.html',
  'coverage/sources/public-catalog/backrooms-rendered-raw.html',
  'coverage/sources/public-catalog/audit-extractor.py',
]);

export async function validatePublicCatalogEvidence(receipt, packageRoot) {
  if (!same(receipt?.files?.map(file => file.path), publicCatalogEvidencePaths)) fail('admission evidence inventory changed');
  for (const pin of receipt.files) {
    const bytes = await readFile(resolve(packageRoot, pin.path));
    if (bytes.length !== pin.byteLength || hash(bytes) !== pin.sha256) fail(`admission evidence is stale ${pin.path}`);
  }
  if (receipt.source.sha256 !== receipt.files[0].sha256) fail('landing-page source hash mismatch');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 2) fail('read-only validation accepts no arguments');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const [bundle, metadata, atlas, receipt] = await Promise.all([
    readFile(resolve(root, 'coverage/sources/public-catalog/catalog-BMntsbsg.js'), 'utf8'),
    readFile(resolve(root, 'web/fixtures/atlas-metadata.v1.json')).then(validateAtlasCatalog),
    readFile(resolve(root, '../../backrooms/catalogue/bull-atlas.v1.json'), 'utf8').then(JSON.parse),
    readFile(resolve(root, 'coverage/sources/public-catalog/source-receipt.json'), 'utf8').then(JSON.parse),
  ]);
  if (hash(bundle) !== receipt.source.assetSha256 || Buffer.byteLength(bundle) !== receipt.source.assetBytes) fail('raw bundle digest mismatch');
  await validatePublicCatalogEvidence(receipt, root);
  console.log(JSON.stringify(validatePublicCatalog(parsePublicCatalog(bundle), metadata, atlas, receipt), null, 2));
}

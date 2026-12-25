// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { validateAtlas } from '../web/journey/atlas.js';

export async function checkAtlasDelivery({ write = false } = {}) {
  const source = await readFile(new URL('../../../backrooms/catalogue/bull-atlas.v1.json', import.meta.url));
  const atlas = validateAtlas(source);
  const target = new URL('../web/fixtures/bull-atlas.v1.json', import.meta.url);
  if (write) { await mkdir(new URL('../web/fixtures/', import.meta.url), { recursive: true }); await writeFile(target, source); }
  const delivered = await readFile(target);
  if (!source.equals(delivered)) throw new Error('ATLAS_DELIVERY_DRIFT');
  return { blueprints: atlas.rooms.length, stages: atlas.rooms.reduce((n, r) => n + r.stages.length, 0), requests: atlas.rooms.reduce((n, r) => n + r.exchanges.length, 0), bytes: source.length };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(await checkAtlasDelivery({ write: process.argv.includes('--write') })));

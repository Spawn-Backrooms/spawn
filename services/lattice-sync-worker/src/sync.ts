import { createHash } from "node:crypto";
import {
  buildCommit,
  buildPackfile,
  buildTree,
  discoverMainRef,
  fetchShallowObjects,
  gitObjectSha,
  parseCommitTree,
  parseTree,
  pushMainPack,
  type GitObject,
  type TreeEntry,
} from "./git-http";
import { formatYardIndex, parseYardIndex, prepareGlbForYard, renderYardJs } from "./glb";
import { publishSpawnWorld, uploadSpawnAsset } from "./spawn-api";

export interface CatalogAsset {
  id: string;
  role: "part" | "shell" | "exterior";
  sha256: string;
  bytes: number;
  url?: string;
}

export interface SyncReport {
  ok: boolean;
  dry_run: boolean;
  catalog_count: number;
  indexed_count: number;
  missing_count: number;
  imported: Array<{ id: string; sha256: string; cdn: string; mats_patched: number }>;
  skipped: Array<{ id: string; sha256: string; reason: string }>;
  published: boolean;
  commit_sha: string | null;
}

export interface SyncConfig {
  CATALOG_URL: string;
  ASSET_BASE_URL: string;
  SPAWN_ORIGIN: string;
  SPAWN_WORLD: string;
  SPAWN_GIT_URL: string;
  AUTO_PUBLISH: string;
  MAX_ASSETS_PER_RUN: string;
  SPAWN_TOKEN?: string;
  SPAWN_GIT_AUTH?: string;
}

const decoder = new TextDecoder();
const encoder = new TextEncoder();

export async function syncCatalogToWorld(env: SyncConfig, opts: { dryRun?: boolean } = {}): Promise<SyncReport> {
  const dryRun = !!opts.dryRun;
  const maxPerRun = Math.max(1, Math.min(25, Number.parseInt(env.MAX_ASSETS_PER_RUN, 10) || 5));

  const catRes = await fetch(env.CATALOG_URL);
  if (!catRes.ok) throw new Error(`Catalog fetch failed: HTTP ${catRes.status}`);
  const catalog = (await catRes.json()) as { assets?: CatalogAsset[] };
  const assets = Array.isArray(catalog.assets) ? catalog.assets : [];

  const mainSha = await discoverMainRef(env.SPAWN_GIT_URL, "git-upload-pack", env.SPAWN_GIT_AUTH);
  if (!mainSha) throw new Error("Could not resolve refs/heads/main on Spawn git remote");
  const objects = await fetchShallowObjects(env.SPAWN_GIT_URL, mainSha, env.SPAWN_GIT_AUTH);

  const commitObj = objects.get(mainSha);
  if (!commitObj) throw new Error("Shallow pack missing main commit object");
  const rootTreeSha = parseCommitTree(commitObj.data);
  const rootTreeObj = objects.get(rootTreeSha);
  if (!rootTreeObj) throw new Error("Shallow pack missing root tree object");

  const rootEntries = parseTree(rootTreeObj.data);
  const yardIndexEntry = rootEntries.find((e) => e.name === "yardIndex.js");
  if (!yardIndexEntry) throw new Error("yardIndex.js not found in root tree");
  const yardIndexBlob = objects.get(yardIndexEntry.sha);
  if (!yardIndexBlob) throw new Error("yardIndex.js blob missing from shallow pack");

  const yardIndex = parseYardIndex(decoder.decode(yardIndexBlob.data));
  const missing = assets.filter((a) => !Object.hasOwn(yardIndex, a.sha256));

  const report: SyncReport = {
    ok: true,
    dry_run: dryRun,
    catalog_count: assets.length,
    indexed_count: Object.keys(yardIndex).length,
    missing_count: missing.length,
    imported: [],
    skipped: [],
    published: false,
    commit_sha: null,
  };

  if (missing.length === 0 || dryRun) {
    return report;
  }

  if (!env.SPAWN_TOKEN) throw new Error("SPAWN_TOKEN secret is not configured");

  const yardDirEntry = rootEntries.find((e) => e.name === "yard" && e.mode === "40000");
  const yardDirObj = yardDirEntry ? objects.get(yardDirEntry.sha) : undefined;
  const yardEntries: TreeEntry[] = yardDirObj ? parseTree(yardDirObj.data) : [];
  const newObjects: GitObject[] = [];

  for (const asset of missing.slice(0, maxPerRun)) {
    const glbUrl = `${env.ASSET_BASE_URL.replace(/\/$/, "")}/${asset.sha256}.glb`;
    const res = await fetch(glbUrl);
    if (!res.ok) {
      report.skipped.push({ id: asset.id, sha256: asset.sha256, reason: `download_http_${res.status}` });
      continue;
    }
    const raw = new Uint8Array(await res.arrayBuffer());
    const actualSha = createHash("sha256").update(raw).digest("hex");
    if (raw.byteLength !== asset.bytes || actualSha !== asset.sha256) {
      report.skipped.push({ id: asset.id, sha256: asset.sha256, reason: "integrity_mismatch" });
      continue;
    }

    const prep = prepareGlbForYard(raw);
    if (!prep.ok) {
      report.skipped.push({ id: asset.id, sha256: asset.sha256, reason: prep.reason });
      continue;
    }

    const safeId = asset.id.replace(/[^a-zA-Z0-9_]/g, "_");
    const uploadSha = createHash("sha256").update(prep.bytes).digest("hex");
    const cdnPath = await uploadSpawnAsset(
      env.SPAWN_ORIGIN,
      env.SPAWN_WORLD,
      env.SPAWN_TOKEN,
      `value.${uploadSha}.glb`,
      prep.bytes,
      uploadSha,
      "model/gltf-binary",
      `${safeId}.glb`,
    );

    const yardJsText = renderYardJs(safeId, cdnPath, prep);
    const yardJsBytes = encoder.encode(yardJsText);
    const yardJsSha = gitObjectSha("blob", yardJsBytes);
    newObjects.push({ type: "blob", data: yardJsBytes });

    const filename = `${safeId}.js`;
    const existingIdx = yardEntries.findIndex((e) => e.name === filename);
    const nextEntry: TreeEntry = { mode: "100644", name: filename, sha: yardJsSha };
    if (existingIdx >= 0) yardEntries[existingIdx] = nextEntry;
    else yardEntries.push(nextEntry);

    yardIndex[asset.sha256] = {
      bytes: asset.bytes,
      role: asset.role,
      models: [
        {
          prop: `yard/${safeId}`,
          path: cdnPath,
          x: prep.x,
          y: prep.y,
          z: prep.z,
          h: prep.h,
          tris: prep.tris,
        },
      ],
    };

    report.imported.push({ id: asset.id, sha256: asset.sha256, cdn: cdnPath, mats_patched: prep.matsPatched });
  }

  if (report.imported.length === 0) return report;

  const newYardTreeBytes = buildTree(yardEntries);
  const newYardTreeSha = gitObjectSha("tree", newYardTreeBytes);
  newObjects.push({ type: "tree", data: newYardTreeBytes });

  const newIndexBytes = encoder.encode(formatYardIndex(yardIndex));
  const newIndexSha = gitObjectSha("blob", newIndexBytes);
  newObjects.push({ type: "blob", data: newIndexBytes });

  const nextRootEntries = rootEntries
    .filter((e) => e.name !== "yardIndex.js" && e.name !== "yard")
    .concat([
      { mode: "100644", name: "yardIndex.js", sha: newIndexSha },
      { mode: "40000", name: "yard", sha: newYardTreeSha },
    ]);
  const newRootTreeBytes = buildTree(nextRootEntries);
  const newRootTreeSha = gitObjectSha("tree", newRootTreeBytes);
  newObjects.push({ type: "tree", data: newRootTreeBytes });

  const names = report.imported.map((i) => i.id).join(", ");
  const commitBytes = buildCommit(newRootTreeSha, mainSha, `sync: import ${report.imported.length} Lattice asset(s) (${names})`);
  const newCommitSha = gitObjectSha("commit", commitBytes);
  newObjects.push({ type: "commit", data: commitBytes });

  const pack = buildPackfile(newObjects);
  await pushMainPack(env.SPAWN_GIT_URL, mainSha, newCommitSha, pack, env.SPAWN_GIT_AUTH);
  report.commit_sha = newCommitSha;

  if (env.AUTO_PUBLISH === "true") {
    const pub = await publishSpawnWorld(env.SPAWN_ORIGIN, env.SPAWN_WORLD, env.SPAWN_TOKEN);
    report.published = pub.ok;
  }

  return report;
}

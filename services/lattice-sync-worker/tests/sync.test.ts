import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildCommit,
  buildPackfile,
  buildTree,
  gitObjectSha,
  pktLine,
  FLUSH_PKT,
} from "../src/git-http";
import { encodeGlb, formatYardIndex } from "../src/glb";
import worker from "../src/index";
import { syncCatalogToWorld } from "../src/sync";

const enc = new TextEncoder();

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.byteLength, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

function makeFakeRepo() {
  const indexBlob = enc.encode(formatYardIndex({}));
  const indexSha = gitObjectSha("blob", indexBlob);
  const yardTree = buildTree([]);
  const yardSha = gitObjectSha("tree", yardTree);
  const rootTree = buildTree([
    { mode: "40000", name: "yard", sha: yardSha },
    { mode: "100644", name: "yardIndex.js", sha: indexSha },
  ]);
  const rootSha = gitObjectSha("tree", rootTree);
  const commit = buildCommit(rootSha, "0".repeat(40), "init", 1700000000);
  const commitSha = gitObjectSha("commit", commit);
  const pack = buildPackfile([
    { type: "blob", data: indexBlob },
    { type: "tree", data: yardTree },
    { type: "tree", data: rootTree },
    { type: "commit", data: commit },
  ]);
  return { commitSha, pack };
}

function makeSampleGlb() {
  const pos = new Float32Array([-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 1, -0.5, -0.5, 1, -0.5]);
  const idx = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const bin = new Uint8Array(pos.byteLength + idx.byteLength);
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(new Uint8Array(idx.buffer), pos.byteLength);
  return encodeGlb(
    {
      asset: { version: "2.0" },
      buffers: [{ byteLength: bin.byteLength }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: pos.byteLength },
        { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength },
      ],
      accessors: [
        { count: 4, min: [-0.5, 0, -0.5], max: [0.5, 1, -0.5] },
        { count: 6 },
      ],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] }],
      materials: [
        {
          name: "screen",
          emissiveFactor: [1, 1, 1],
          emissiveTexture: { index: 0 },
          pbrMetallicRoughness: { baseColorFactor: [0, 0, 0, 1], roughnessFactor: 0.3 },
        },
      ],
      images: [{ bufferView: 0, mimeType: "image/png" }],
      textures: [{ source: 0 }],
    },
    bin,
  );
}

afterEach(() => vi.restoreAllMocks());

const toBody = (u: Uint8Array): ArrayBuffer => u.slice().buffer as ArrayBuffer;

describe("lattice-sync-worker", () => {
  it("protects POST /sync with constant-time bearer auth and serves /health", async () => {
    const env = { SYNC_SECRET: "top-secret-value" } as unknown as Parameters<typeof worker.fetch>[1];
    const health = await worker.fetch(new Request("https://worker.test/health"), env);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, service: "spawn-lattice-sync" });

    const unauth = await worker.fetch(new Request("https://worker.test/sync", { method: "POST" }), env);
    expect(unauth.status).toBe(401);

    const wrong = await worker.fetch(
      new Request("https://worker.test/sync", { method: "POST", headers: { authorization: "Bearer wrong" } }),
      env,
    );
    expect(wrong.status).toBe(401);
  });

  it("imports missing PNG screen GLB, patches emissive->baseColor, pushes pack, and publishes", async () => {
    const repo = makeFakeRepo();
    const glb = makeSampleGlb();
    const sha = createHash("sha256").update(glb).digest("hex");
    let uploaded = false;
    let pushed = false;
    let published = false;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/catalog.json")) {
        return Response.json({ assets: [{ id: "new_screen", role: "part", sha256: sha, bytes: glb.byteLength }] });
      }
      if (url.includes("/info/refs?service=git-upload-pack")) {
        return new Response(toBody(concat([pktLine(`${repo.commitSha} refs/heads/main\0ofs-delta\n`), FLUSH_PKT])));
      }
      if (url.endsWith("/git-upload-pack")) {
        const sideband = new Uint8Array(repo.pack.byteLength + 1);
        sideband[0] = 1;
        sideband.set(repo.pack, 1);
        const len = (sideband.byteLength + 4).toString(16).padStart(4, "0");
        return new Response(toBody(concat([enc.encode(len), sideband, FLUSH_PKT])));
      }
      if (url.endsWith(`.glb`) && url.includes("spawnbackrooms.com")) {
        return new Response(toBody(glb), { status: 200 });
      }
      if (url.includes("/api/sdk/v1/@backroom/lattice/assets/")) {
        uploaded = true;
        return Response.json({ path: "cdn/value.patched.glb" });
      }
      if (url.endsWith("/git-receive-pack")) {
        pushed = true;
        return new Response(toBody(concat([pktLine("unpack ok\n"), pktLine("ok refs/heads/main\n"), FLUSH_PKT])));
      }
      if (url.endsWith("/agent/verb/publish")) {
        published = true;
        return Response.json({ ok: true });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const report = await syncCatalogToWorld({
      CATALOG_URL: "https://spawnbackrooms.com/api/v1/spawn-bridge/assets/catalog.json",
      ASSET_BASE_URL: "https://spawnbackrooms.com/api/v1/spawn-bridge/assets/",
      SPAWN_ORIGIN: "https://www.spawn.co",
      SPAWN_WORLD: "@backroom/lattice",
      SPAWN_GIT_URL: "https://git.spawn.co/@backroom/lattice.git",
      AUTO_PUBLISH: "true",
      MAX_ASSETS_PER_RUN: "5",
      SPAWN_TOKEN: "tok_test",
    });

    expect(report.ok).toBe(true);
    expect(report.missing_count).toBe(1);
    expect(report.imported).toEqual([{ id: "new_screen", sha256: sha, cdn: "cdn/value.patched.glb", mats_patched: 1 }]);
    expect(report.published).toBe(true);
    expect(report.commit_sha).toMatch(/^[0-9a-f]{40}$/);
    expect(uploaded && pushed && published).toBe(true);
  });
});

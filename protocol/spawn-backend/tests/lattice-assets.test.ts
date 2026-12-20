import { describe, expect, it } from "vitest";
import { LATTICE_ASSET_CATALOG } from "../src/lattice-asset-catalog";
import {
  checkLatticeAssetCatalog,
  findLatticeAsset,
  LATTICE_ASSET_R2_PREFIX,
  latticeAssetCatalog,
  latticeRoomAssets,
  serveLatticeAsset,
  validateLatticeAssets,
  validateLatticeRoomAssets,
  type LatticeAsset,
} from "../src/lattice-assets";
import { LATTICE_ENVELOPE, LATTICE_SHAPES, LatticeBridgeStore, validateLatticeParts } from "../src/lattice-bridge";
import { TestSql } from "./sql";

const MAKER = "room_switchyard_demo";
const owner = { owner_key: "owner_a:project_a", owner_agent: "agent_a" };
const ring = findLatticeAsset("demo_amber_ring")!;
const exterior = findLatticeAsset("demo_exterior")!;
const shell = findLatticeAsset("demo_room_shell")!;
const sharedBench = findLatticeAsset("shared_bench_demo")!;

function shown(roomId = MAKER) {
  const s = new LatticeBridgeStore(new TestSql());
  s.showRoom({ room_id: roomId, slug: "switchyard-demo", model: "R02", ...owner });
  return s;
}
const ringPart = ["ring", 0, 0, 0, 2.6, 1.7, 2.6, 0, "#f5a623", 0];
const benchPart = ["bench", -2, 0, -1, 2.2, 0.55, 0.7, 0, "#5c4033", 0];
const put = (s: LatticeBridgeStore, rev: number, extra: object, parts: unknown[] = [ringPart], roomId = MAKER) =>
  s.putInterior({ room_id: roomId, owner_key: owner.owner_key, expected_rev: rev, parts, ...extra });
const code = (fn: () => unknown) => {
  try { fn(); } catch (error) { return (error as { code?: string }).code; }
  return "no error";
};

describe("Lattice public reference asset catalog", () => {
  it("validates maker_room and shared_catalog entries with unique ids, hashes and budgets", () => {
    expect(() => checkLatticeAssetCatalog(LATTICE_ASSET_CATALOG, LATTICE_SHAPES, LATTICE_ENVELOPE.max_dimension)).not.toThrow();
    expect(ring).toMatchObject({ role: "part", fallback_shape: "ring", room_id: MAKER, use: "maker_room" });
    expect(sharedBench).toMatchObject({ role: "part", fallback_shape: "bench", room_id: "shared", use: "shared_catalog" });
    const feed = latticeAssetCatalog();
    expect(feed.count).toBe(LATTICE_ASSET_CATALOG.length);
    expect(feed.assets.find((a) => a.id === "demo_amber_ring")!.url).toBe(`/api/v1/spawn-bridge/assets/${ring.sha256}.glb`);
    expect(latticeRoomAssets(MAKER).count).toBe(LATTICE_ASSET_CATALOG.length);
    expect(latticeRoomAssets("room_other").assets.map((a) => a.id)).toEqual(["shared_bench_demo"]);
  });

  it("refuses broken catalog entries before they reach a feed", () => {
    const base = { ...ring } as LatticeAsset;
    const check = (list: LatticeAsset[]) => () => checkLatticeAssetCatalog(list, LATTICE_SHAPES, LATTICE_ENVELOPE.max_dimension);
    expect(check([base, { ...base }])).toThrow(/id must be unique/);
    expect(check([{ ...base, sha256: "ABC" }])).toThrow(/sha256/);
    expect(check([{ ...base, fallback_shape: "spaceship" }])).toThrow(/fallback/);
    expect(check([{ ...base, tris: 50_000 }])).toThrow(/budget/);
    expect(check([{ ...base, role: "exterior" }])).toThrow(/no fallback/);
    expect(check([{ ...base, bytes: 64 * 1024 * 1024 }])).toThrow(/bytes/);
    expect(check([{ ...base, use: "public_free" as LatticeAsset["use"] }])).toThrow(/use must be/);
  });
});

describe("interior assets", () => {
  it("points parts at models, preserves stock fallbacks and serves hashes in interior.json", () => {
    const s = shown();
    const out = put(s, 1, {
      assets: [[0, "demo_amber_ring"], [1, "shared_bench_demo"]],
      room_assets: [["shell", "demo_room_shell"], ["exterior", "demo_exterior"]],
    }, [ringPart, benchPart]);
    expect(JSON.parse(out.assets_json)).toEqual([
      [0, "demo_amber_ring", ring.sha256, ring.bytes, 1],
      [1, "shared_bench_demo", sharedBench.sha256, sharedBench.bytes, 1],
    ]);
    expect(JSON.parse(out.room_assets_json)).toEqual([
      ["shell", "demo_room_shell", shell.sha256, shell.bytes, 1],
      ["exterior", "demo_exterior", exterior.sha256, exterior.bytes, 1],
    ]);
    expect(s.community().exteriors_csv).toBe(`1:demo_exterior:${exterior.sha256}:${exterior.bytes}`);
  });

  it("allows shared_catalog assets in any room while isolating maker_room assets", () => {
    const s = shown("room_other");
    const ok = put(s, 1, { assets: [[0, "shared_bench_demo"]] }, [benchPart], "room_other");
    expect(JSON.parse(ok.assets_json)).toEqual([[0, "shared_bench_demo", sharedBench.sha256, sharedBench.bytes, 1]]);
    expect(code(() => put(s, 2, { assets: [[0, "demo_amber_ring"]] }, [ringPart], "room_other"))).toBe("INVALID_LATTICE_ASSETS");
    expect(code(() => put(s, 2, { room_assets: [["exterior", "demo_exterior"]] }, [ringPart], "room_other"))).toBe("INVALID_LATTICE_ASSETS");
    const byId = new Map(LATTICE_ASSET_CATALOG.map((a) => [a.id, a]));
    expect(
      validateLatticeAssets([[0, "shared_bench_demo"]], validateLatticeParts([benchPart]), "room_other", (r) => validateLatticeParts([r]), (id) => byId.get(id)),
    ).toEqual([[0, "shared_bench_demo"]]);
    expect(validateLatticeRoomAssets([], "room_other", (id) => byId.get(id))).toEqual([]);
  });

  it("enforces model footprint against the C12 envelope and entrance lane", () => {
    const s = shown();
    expect(
      code(() => put(s, 1, { assets: [[0, "demo_amber_ring"]] }, [["ring", 7.5, 0, 0, 1, 1, 1, 0, "#f5a623", 0]])),
    ).toBe("INVALID_LATTICE_ASSETS");
  });
});

describe("asset files", () => {
  const glb = new Uint8Array(64);
  glb.set([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
  const hex = async (b: Uint8Array) =>
    Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b.slice().buffer as ArrayBuffer)), (x) => x.toString(16).padStart(2, "0")).join("");
  const bucket = (stored: Record<string, Uint8Array>) => ({
    get: async (key: string) => {
      const b = stored[key];
      return b ? { size: b.byteLength, arrayBuffer: async () => b.slice().buffer } : null;
    },
  });
  const req = (method = "GET") => new Request("https://spawn.test/x", { method });

  it("serves verified GLB bytes by hash and rejects tampered or missing objects", async () => {
    const sha = await hex(glb);
    const lookup = (s: string) => (s === sha ? { bytes: glb.byteLength } : undefined);
    const ok = await serveLatticeAsset(req(), sha, bucket({ [LATTICE_ASSET_R2_PREFIX + sha + ".glb"]: glb }), lookup);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("model/gltf-binary");
    expect(ok.headers.get("access-control-allow-origin")).toBe("*");
    const tampered = glb.slice();
    tampered[40] = 1;
    const bad = await serveLatticeAsset(req(), sha, bucket({ [LATTICE_ASSET_R2_PREFIX + sha + ".glb"]: tampered }), lookup);
    expect(bad.status).toBe(404);
  });
});

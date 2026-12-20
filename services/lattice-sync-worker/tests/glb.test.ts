import { describe, expect, it } from "vitest";
import { encodeGlb, formatYardIndex, parseGlb, parseYardIndex, prepareGlbForYard, renderYardJs, type GltfJson } from "../src/glb";

function makeGlb(overrides: Partial<GltfJson> = {}) {
  const pos = new Float32Array([-1, 0, -0.5, 1, 0, -0.5, 1, 2, -0.5, -1, 2, -0.5]);
  const idx = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const bin = new Uint8Array(pos.byteLength + idx.byteLength);
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(new Uint8Array(idx.buffer), pos.byteLength);
  const gltf: GltfJson = {
    asset: { version: "2.0" },
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.byteLength },
      { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength },
    ],
    accessors: [
      { count: 4, min: [-1, 0, -0.5], max: [1, 2, -0.5] },
      { count: 6 },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] }],
    materials: [
      {
        name: "screen_dispatch",
        emissiveFactor: [1, 1, 1],
        emissiveTexture: { index: 0 },
        extensions: { KHR_materials_emissive_strength: { emissiveStrength: 2.4 } },
        pbrMetallicRoughness: {
          baseColorFactor: [0.001, 0.002, 0.004, 1],
          metallicFactor: 0,
          roughnessFactor: 0.25,
        },
      },
    ],
    images: [{ bufferView: 0, mimeType: "image/png" }],
    textures: [{ source: 0 }],
    ...overrides,
  };
  return encodeGlb(gltf, bin);
}

describe("GLB preparation for @backroom/lattice", () => {
  it("promotes emissiveTexture to baseColorTexture with white baseColorFactor and generates yardGlow JS", () => {
    const raw = makeGlb();
    const res = prepareGlbForYard(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.matsPatched).toBe(1);
    expect(res.tris).toBe(2);
    expect(res.h).toBe(2);
    expect(res.bounds).toBe(2);
    expect(res.yardMat).toEqual([[2.4, 2.4, 2.4, -0.25]]);
    expect(res.yardMetal).toEqual([0]);

    const reparsed = parseGlb(res.bytes);
    const pbr = reparsed.gltf.materials![0].pbrMetallicRoughness!;
    expect(pbr.baseColorTexture).toEqual({ index: 0 });
    expect(pbr.baseColorFactor).toEqual([1, 1, 1, 1]);

    const js = renderYardJs("sw_dispatch_screen_wall", "cdn/value.abc.glb", res);
    expect(js).toContain("export const model='cdn/value.abc.glb'");
    expect(js).toContain("import {finish} from '../yardGlow.js'");
    expect(js).toContain("vec4f(2.400000,2.400000,2.400000,-0.250000)");
  });

  it("skips WebP, compressed, and external URI GLBs with explicit reasons", () => {
    expect(prepareGlbForYard(makeGlb({ extensionsRequired: ["EXT_texture_webp"] }))).toEqual({
      ok: false,
      reason: "webp_requires_png_or_jpeg",
    });
    expect(prepareGlbForYard(makeGlb({ extensionsRequired: ["KHR_draco_mesh_compression"] }))).toEqual({
      ok: false,
      reason: "compressed_mesh_unsupported",
    });
    expect(prepareGlbForYard(makeGlb({ buffers: [{ byteLength: 16, uri: "ext.bin" }] }))).toEqual({
      ok: false,
      reason: "external_buffer_uri",
    });
  });

  it("round-trips yardIndex.js formatting and parsing", () => {
    const sample = {
      ["a".repeat(64)]: {
        bytes: 1234,
        role: "part" as const,
        models: [{ prop: "yard/demo", path: "cdn/value.b.glb", x: 0, y: 0.5, z: 0, h: 1, tris: 12 }],
      },
    };
    const formatted = formatYardIndex(sample);
    expect(parseYardIndex(formatted)).toEqual(sample);
  });
});

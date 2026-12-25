#!/usr/bin/env bash
set -euo pipefail

IN_GLB="${1:?Usage: ./optimize-ktx2.sh input.glb output.glb}"
OUT_GLB="${2:?Usage: ./optimize-ktx2.sh input.glb output.glb}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

# 1. Enforce power-of-two textures, weld vertices, dedup materials, prune unused data
npx @gltf-transform/cli resize "$IN_GLB" "$TMP_DIR/01_pot.glb" --power-of-two --width 2048 --height 2048
npx @gltf-transform/cli weld   "$TMP_DIR/01_pot.glb" "$TMP_DIR/02_weld.glb"
npx @gltf-transform/cli dedup  "$TMP_DIR/02_weld.glb" "$TMP_DIR/03_dedup.glb"
npx @gltf-transform/cli prune  "$TMP_DIR/03_dedup.glb" "$TMP_DIR/04_prune.glb"

# 2. UASTC + Zstd for linear/high-precision slots (Normals, ORM, Emissive SDF Stencils)
npx @gltf-transform/cli uastc "$TMP_DIR/04_prune.glb" "$TMP_DIR/05_uastc.glb" \
  --slots "normalTexture,metallicRoughnessTexture,occlusionTexture,emissiveTexture" \
  --level 2 --rdo --zstd 18

# 3. ETC1S for sRGB BaseColor concrete/titanium albedo maps (massive VRAM savings)
npx @gltf-transform/cli etc1s "$TMP_DIR/05_uastc.glb" "$TMP_DIR/06_ktx2.glb" \
  --slots "baseColorTexture" --quality 192

# 4. Draco geometry compression (quantization calibrated for 0.01m port alignment)
npx @gltf-transform/cli draco "$TMP_DIR/06_ktx2.glb" "$OUT_GLB" \
  --method edgebreaker --quantize-position 14 --quantize-normal 10 --quantize-texcoord 12

echo "[OK] Optimized KTX2 + Draco GLB written to: $OUT_GLB"

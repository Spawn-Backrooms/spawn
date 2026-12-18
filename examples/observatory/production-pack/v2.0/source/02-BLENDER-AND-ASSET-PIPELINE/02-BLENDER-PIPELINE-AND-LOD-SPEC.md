# Team 02 Handoff: Blender Assembly, Trim Sheets, KTX2 & CI Validation

**Audience:** Technical Artists, Blender Pipeline Engineers, Build/CI Maintainers

---

## 1. Strict Metric Coordinate & Scene-Graph Contract

Every `.glb` exported to the Three.js WebGPU runtime **must** pass `validate_glb_ci.py` with zero warnings:

- **Units & Axes:** glTF 2.0 right-handed (`+Y` up, `+Z` front cutaway facing camera, `+X` right, `-X` left, `1 unit = 1.0 meter`).
- **Pivot Origin:** Bottom center of each Backroom base slab at `(0.0, 0.0, 0.0)`.
- **Required Scene Nodes:**
  ```text
  Root_<room_id>
  ├── Shell_Exterior              # Main obsidian basalt & titanium architecture
  ├── Interior_Static             # Racks, floor inlays, holotable, stage track
  ├── BlastShutter_Front          # Movable/retractable louver mesh (Y-translate open/closed)
  ├── Core_Animated               # Optional: rotating core, NLE playhead, or terrain mesh
  ├── Anchor_IN                   # Empty socket within ±0.01m of manifest Anchor_IN
  ├── Anchor_OUT                  # Empty socket within ±0.01m of manifest Anchor_OUT
  ├── Anchor_ECON                 # Empty socket within ±0.01m of manifest Anchor_ECON
  ├── Anchor_GOV                  # Empty socket within ±0.01m of manifest Anchor_GOV
  └── Colliders_Raycast           # Low-poly convex hull (<256 tris) for fast ray picking
  ```

## 2. Shared 4-Trim-Sheet Budget & KTX2 Compression Rules

See `trim-sheet-layout-guide.png` for exact UV strip coordinates. Total VRAM across all 4 shared Trim Sheets must stay **under 36 MB**.

| Trim Sheet | Size | Albedo Compression | Normal / ORM / Emissive Compression | Why |
| :--- | :---: | :--- | :--- | :--- |
| `TRIM_01_Basalt` | `2048×2048` | `ETC1S` (sRGB) | `UASTC + Zstd` (Linear) | ETC1S destroys tangent-space normal precision |
| `TRIM_02_Titanium` | `2048×2048` | `ETC1S` (sRGB) | `UASTC + Zstd` (Linear) | Preserves brushed metallic streaks & rivets |
| `TRIM_03_Copper` | `1024×1024` | `UASTC + Zstd` | `UASTC + Zstd` | High-frequency copper braid aliases under ETC1S |
| `ATLAS_04_Emissive_SDF` | `2048×2048` | N/A | `UASTC + Zstd` (Lossless-grade) | Keeps `IN`/`OUT`/`ECON`/`GOV` SDF stencils razor sharp |

## 3. Running the Automated Pipeline

```bash
# Step 1: Assemble, snap sockets & generate LOD0/LOD1/LOD2 in headless Blender 4.x
blender --background raw_shell.blend --python assemble_and_validate_glb.py -- \
  ../04-RUST-WASM-AND-PROTOCOL/schemas/vertical-slice-gate3-manifests.json SPLICE-01 ./out_raw

# Step 2: Compress to GPU-native KTX2 (UASTC/ETC1S) + Draco
chmod +x optimize-ktx2.sh
./optimize-ktx2.sh ./out_raw/SPLICE-01_lod0.glb ./out_prod/SPLICE-01_lod0.glb

# Step 3: Gate CI check (zero Blender dependency — runs in GitHub Actions)
python3 validate_glb_ci.py ./out_prod/SPLICE-01_lod0.glb \
  ../04-RUST-WASM-AND-PROTOCOL/schemas/vertical-slice-gate3-manifests.json SPLICE-01 --lod 0
```

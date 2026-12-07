# GRAIN reference reconstruction — authoring and proof source

This directory contains the authoring and rendering source for a **new review candidate** reconstructed after the earlier unpublished checkpoint was unavailable. It is not a recovery of that checkpoint's bytes. Owner visual acceptance remains **pending**; `productionApproved` and `installed` remain false.

The existing architectural viewer, model workshop, atlas and creative journey retain their original identities and their own verification. This package adds a shared scene and a reference comparison without replacing those experiences.

## Immutable references and architectural masters

The two supplied images remain the visual baseline. The comparison retains their exact file bytes, and the integrity verifier pins their sizes and hashes independently of the mutable review record.

| Input | Bytes | SHA-256 |
| --- | ---: | --- |
| `web/reference/approved-room.webp` | 157,242 | `c0d0ed0a2322126fa99104f33989c542c5d4ba945687f7c781694d12bb766c79` |
| `web/reference/approved-world.jpg` | 509,261 | `b0f434b8804c4967f6d27c76ac888911f00e4cbe42cfbd4d03c451b4480ec78b` |
| Reassembled original `cluster-02-web` master GLB | 21,328,124 | `e1257bc0e571653500bdd73780999f016aea67b9ac9d79499137be7c64f6d0b0` |

The original master file contains **SPLICE-01, DOME-01, PYRAMID-01 and TOWER-01**. Its web delivery remains the unchanged ordered parts `web/assets/cluster-02-web.part01.bin`, `part02.bin` and `part03.bin`. The scene selects the existing `INSTANCE_splice-01`, `INSTANCE_dome-01`, `INSTANCE_pyramid-01` and `INSTANCE_tower-01` subtrees and adds explicit placement wrappers. Their authored parent transforms, geometry, materials and attachment nodes remain intact. Placing another instance does not create a new approved or installed room.

## Newly authored geometry

`build_assets.py` authors the GRAIN room, six reusable kit roots and deterministic concrete textures. The included `.blend` packs those textures. The texture PNGs, asset metadata and fresh-process reproducibility receipt are supplied alongside the source.

All new exported roots use **meters, +Y up, +X right and +Z front**, with identity root transforms. Their floor datum is Y=0; slabs and hanging service masses can extend below it. The kit roots overlap at their own local origins in `cluster-kit-r3.glb`; the scene composer selects and places each subtree individually.

| Root | Width × height × depth, meters | Triangles | Mesh/material batches |
| --- | --- | ---: | ---: |
| `GRAIN_R3_restoration_room` | 12.832 × 6.710 × 8.250 | 24,076 | 14 |
| `CLUSTER_R3_cantilever_archive` | 8.400 × 6.075 × 6.900 | 4,648 | 11 |
| `CLUSTER_R3_service_spine` | 5.775 × 9.028 × 4.790 | 5,796 | 7 |
| `CLUSTER_R3_offset_duplex` | 7.265 × 7.245 × 6.470 | 4,068 | 10 |
| `CLUSTER_R3_review_lantern` | 6.575 × 6.380 × 6.000 | 3,892 | 9 |
| `CLUSTER_R3_split_transfer_hall` | 9.580 × 6.875 × 5.745 | 3,192 | 9 |
| `CLUSTER_R3_solid_utility_stack` | 6.515 × 6.705 × 5.450 | 1,248 | 6 |

GRAIN includes thick floor/roof slabs and window reveals, partly glazed frontage, archive shelves, a source/restoration bench, a separate review station, side-entry circulation and service hardware. The upper duplex bay also has a real hollow interior. There is no opaque backing card immediately behind these glazed rooms. Glass exports as glTF `BLEND` with alpha 0.115 and roughness 0.18. Concrete is neutral; copper is non-emissive; the practical green is `#4CFFA9`. Warm light is confined to occupied work areas.

Four GRAIN attachment nodes are located on modeled socket hardware:

| Node | Local [X, Y, Z] |
| --- | --- |
| `GRAIN_R3_IN` | `[-6.045, 3.20, -2.55]` |
| `GRAIN_R3_OUT` | `[6.045, 4.40, -2.85]` |
| `GRAIN_R3_ECON` | `[5.15, -0.535, -1.60]` |
| `GRAIN_R3_GOV` | `[4.85, 6.055, -2.55]` |

## Reproduce the new assets

Run the following commands from `examples/observatory`. Use Blender **4.3.2** and its bundled Python/NumPy. The builder uses deterministic seed `72634` and performs no network downloads.

```bash
mkdir -p .reference-build/assets .reference-build/proofs
blender --background --threads 4 --python source/reference-r3/build_assets.py -- \
  --output .reference-build/assets
```

The output includes `grain-room-r3.glb`, `cluster-kit-r3.glb`, three texture PNGs and `asset-metadata-r3.json`. The two GLBs and all three textures have been reproduced byte-for-byte in a separate fresh Blender process; see the supplied `reproducibility-r3.json`.

Add `--proof` to the builder to save the source `.blend` and quick single-room views. Those low-sample asset inspections are separate from the four final shared-scene proofs. The `.blend` hides the kit roots while rendering GRAIN alone; a composer appending from it must restore their render visibility. The exported GLBs contain the reusable roots normally. Importing the Python file does not run the build; call `build_assets()` explicitly.

## Reproduce the shared scene

`compose-scene.py` serializes explicit instance transforms, original-master wrappers, sampled straight work links and sagging copper bundles, practical lights, event planes and four fixed cameras. It also records the exact renderer and compatibility-adapter source hashes.

The composer writes **`scene-r3.json` beside the composer script**, not directly into the web root:

```bash
python3 source/reference-r3/compose-scene.py
cp source/reference-r3/scene-r3.json web/reference/scene-r3.json
```

Copy only after checking the newly generated scene against the intended candidate. A composition or renderer change produces new render inputs and requires fresh bindings and evidence; do not relabel earlier proof images as current. The browser and CPU renderer consume the same committed scene file.

## Prepare the original masters for Blender only

The browser consumes the original three-part GLB without conversion. Blender's compatibility copy is local build output and **must not replace or be deployed as the original web masters**.

First concatenate the original parts in their declared order and verify the combined size and hash:

```bash
cat web/assets/cluster-02-web.part01.bin \
    web/assets/cluster-02-web.part02.bin \
    web/assets/cluster-02-web.part03.bin \
    > .reference-build/original-masters.glb

python3 - <<'PY'
from pathlib import Path
import hashlib
data = Path('.reference-build/original-masters.glb').read_bytes()
assert len(data) == 21328124
assert hashlib.sha256(data).hexdigest() == \
    'e1257bc0e571653500bdd73780999f016aea67b9ac9d79499137be7c64f6d0b0'
print('Original masters: exact bytes verified')
PY
```

Decode the existing meshopt buffer views with the committed decoder, then expand WebP images to PNG for Blender's importer. The image adapter uses Pillow and checks equality of the decoded RGBA pixels before and after conversion. This preserves the existing decoded images; it does not restore information already absent from an encoded WebP source.

```bash
node source/reference-r3/decode-masters.mjs \
  .reference-build/original-masters.glb \
  .reference-build/original-masters-decoded.glb \
  web/vendor/meshopt_decoder.module.js

python3 source/reference-r3/png-render-copy.py \
  .reference-build/original-masters-decoded.glb \
  .reference-build/original-masters-render.glb
```

These adapters change the local GLB representation for import compatibility. They do not simplify geometry, replace materials or alter the deployed original master bytes. Their source identities are recorded in the scene's `renderPipeline`.

The accompanying `master-render-adaptation.json` records the verified original master hash, 178 decoded buffer views, and decoded RGBA pixel-equality checks for all five converted images. A separate reconstruction reproduced the renderer compatibility GLB byte-for-byte with SHA-256 `7aff5cb86ca6068c19b40b0ed1730af1539fea26850c3087f484588955ec5a85`. This receipt applies only to the local Blender compatibility copy; the browser continues to load the untouched original master parts.

## Render the four final proofs

The renderer accepts `--scene`, `--asset-dir`, `--masters-render`, `--view`, `--samples`, `--width`, `--output` and `--final`. `--save-blend` optionally saves the composed scene beside the renderer.

The frozen proof configuration is **Cycles CPU, Blender 4.3.2, denoising disabled, 1920 × 1080, AgX Medium High Contrast, JPEG quality 94**. Samples are **64 world / 64 room / 256 interior / 64 neutral**. `--final` requires the current Blender version, renderer source hash, width and sample count to match the committed `renderPipeline`; it does not bypass those checks.

```bash
blender --background --threads 8 --python source/reference-r3/render-scene.py -- \
  --scene web/reference/scene-r3.json --asset-dir .reference-build/assets \
  --masters-render .reference-build/original-masters-render.glb \
  --view world --samples 64 --width 1920 --final \
  --output .reference-build/proofs/world.jpg

blender --background --threads 8 --python source/reference-r3/render-scene.py -- \
  --scene web/reference/scene-r3.json --asset-dir .reference-build/assets \
  --masters-render .reference-build/original-masters-render.glb \
  --view room --samples 64 --width 1920 --final \
  --output .reference-build/proofs/room.jpg

blender --background --threads 8 --python source/reference-r3/render-scene.py -- \
  --scene web/reference/scene-r3.json --asset-dir .reference-build/assets \
  --masters-render .reference-build/original-masters-render.glb \
  --view interior --samples 256 --width 1920 --final \
  --output .reference-build/proofs/interior.jpg

blender --background --threads 8 --python source/reference-r3/render-scene.py -- \
  --scene web/reference/scene-r3.json --asset-dir .reference-build/assets \
  --masters-render .reference-build/original-masters-render.glb \
  --view neutral --samples 64 --width 1920 --final \
  --output .reference-build/proofs/neutral.jpg
```

Every completed render writes a neighboring `.receipt.json` containing its input hashes, full fixed-camera specification, engine/settings, output size and SHA-256. Inputs are hashed before and after rendering so an in-progress source change cannot silently produce a current receipt. The neutral view removes atmospheric fog and supplies independent neutral illumination to expose geometry and material response; it is not a promise that every authored green surface becomes gray.

## Evidence and acceptance

CPU proofs and WebGL use **different render engines**. They share exact source geometry, subtree transforms, route samples and fixed cameras. Lighting integration, transparent-surface response, tone mapping, antialiasing and atmospheric implementation can differ; the Blender compositor uses depth-based quadratic mist, while the browser uses `FogExp2`. Do not describe the images as pixel-parity evidence. Actual browser captures and interactions require their own execution and receipt.

The source/integrity regression suite, package CLI, existing journey/atlas/catalog browser checks, and additive reference-browser qualification have distinct scopes. The reconstructed integrity suite contains 32 source/transport tests; their success alone is not an executed browser pass. Read `../../qa/reference-rebuild/README.md` for the full invalidation contract and browser requirements, including genuine cached Back versus independent reload, keyboard behavior, reduced-motion portrait layout, fallback and corrupt-input refusal.

Render inputs are immutable once evidence is frozen. Proof outputs and browser input records have separate bindings. The mutable `review-record.json` remains outside those render-input hashes, so recording a review decision cannot invalidate its own unchanged geometry evidence. Runtime-only corrections invalidate the browser scope while preserving still-current render inputs. All visual acceptance and installation decisions remain explicitly pending until recorded by the appropriate reviewer.

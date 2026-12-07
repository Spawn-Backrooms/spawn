# GRAIN reference candidate — revision 4 authoring and proof source

This directory contains the authoring and rendering source for a **new review candidate** reconstructed after the earlier unpublished checkpoint was unavailable. It is not a recovery of that checkpoint's bytes. Owner visual acceptance remains **pending**; `productionApproved` and `installed` remain false.

The current asset metadata identifies **`spawn-grain-cluster-r4.0`**. The directory, GLB filenames, scene filename and exported root names retain their existing `r3`/`R3` spelling so the established loader and evidence pipeline can continue selecting the same resources. Those stable names do not imply unchanged candidate bytes: the metadata, asset hashes and fresh render/browser receipts identify the actual revision.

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

`build_assets.py` authors the GRAIN room, six reusable kit roots and deterministic concrete textures. The included `.blend` packs those textures. The texture PNGs, asset metadata and fresh-process reproducibility receipt are supplied alongside the source. Revision 4 changes the newly authored geometry and materials; the approved images and original master geometry, transforms and material values remain unchanged.

All new exported roots use **meters, +Y up, +X right and +Z front**, with identity root transforms. Their floor datum is Y=0; slabs and hanging service masses can extend below it. The kit roots overlap at their own local origins in `cluster-kit-r3.glb`; the scene composer selects and places each subtree individually.

| Root | Width × height × depth, meters | Triangles | Mesh/material batches |
| --- | --- | ---: | ---: |
| `GRAIN_R3_restoration_room` | 12.832 × 7.267 × 8.250 | 26,648 | 14 |
| `CLUSTER_R3_cantilever_archive` | 8.975 × 7.586 × 7.375 | 13,292 | 14 |
| `CLUSTER_R3_service_spine` | 5.770 × 10.010 × 5.355 | 9,252 | 8 |
| `CLUSTER_R3_offset_duplex` | 7.425 × 6.820 × 6.375 | 6,800 | 12 |
| `CLUSTER_R3_review_lantern` | 5.949 × 6.147 × 5.825 | 8,512 | 13 |
| `CLUSTER_R3_split_transfer_hall` | 10.750 × 5.754 × 5.700 | 6,120 | 9 |
| `CLUSTER_R3_solid_utility_stack` | 6.452 × 7.010 × 5.380 | 4,040 | 8 |

GRAIN retains its thick floor/roof slabs and window reveals, partly glazed frontage, archive shelves, source/restoration bench, separate review station, side-entry circulation and service hardware. Revision 4 adds construction detail at the drip edges, shadow reveals, cast ties, side louvers, ceiling services and underslung supports without removing those functional areas or moving the four original GRAIN sockets.

The six kit roots now have distinct architectural proportions: a thin-slab cantilever archive, narrow service spine, offset duplex with a solid lower slit-window wing, corner-glazed review lantern, low transfer hall and closed utility enclosure. The archive's rear core is recessed behind visible shelves/cases and a perpendicular work console. The lantern's oblique return has actual storage and work surfaces. These details preserve legible room depth through the glazing; there are no opaque image cards immediately behind the windows. The upper duplex bay also retains its hollow interior. Archive and lantern are intended as occasional glazed accents among the more solid roots, rather than a repeated full-window facade on every tier.

New concrete textures use strictly neutral RGB aggregate with finer cast-board impressions, pores and restrained vertical weathering. Natural copper remains non-emissive, and the practical green remains `#4CFFA9`. Warm practicals identify occupied work areas. Newly authored glass exports as glTF `BLEND`, with blue-gray `#abbac1`, **alpha 0.08, roughness 0.08, metallic 0 and clearcoat 0.10**; clearcoat roughness is 0.08. The optional `KHR_materials_clearcoat` extension carries the coating. These are candidate material revisions, not overrides of the original masters' authored materials.

Four GRAIN attachment nodes are located on modeled socket hardware:

| Node | Local [X, Y, Z] |
| --- | --- |
| `GRAIN_R3_IN` | `[-6.045, 3.20, -2.55]` |
| `GRAIN_R3_OUT` | `[6.045, 4.40, -2.85]` |
| `GRAIN_R3_ECON` | `[5.15, -0.535, -1.60]` |
| `GRAIN_R3_GOV` | `[4.85, 6.055, -2.55]` |

Each kit root also exports `IN`, `OUT` and `ECON` nodes on modeled socket hardware, with exact local translations recorded under that root's `anchors` in `asset-metadata-r3.json`. The service spine uses a supported outboard bracket, and the glazed lantern has structural service stiles. All new model resources are embedded in their GLBs; they have no external image or buffer dependencies.

## Reproduce the new assets

Run the following commands from `examples/observatory`. Use Blender **4.3.2** and its bundled Python/NumPy. The builder uses deterministic seed `72634` and performs no network downloads.

These commands use the public repository's `web/` paths. In the private Site source checkout, the corresponding deployed directory is `dist/`; substitute that directory for `web/` when reproducing there.

```bash
mkdir -p .reference-build/assets .reference-build/proofs
blender --background --threads 4 --python source/reference-r3/build_assets.py -- \
  --output .reference-build/assets
```

The output includes `grain-room-r3.glb`, `cluster-kit-r3.glb`, three texture PNGs and `asset-metadata-r3.json`. Both revision 4 GLBs and all three textures have been reproduced byte-for-byte in a separate fresh Blender process; see the supplied `reproducibility-r3.json`, which binds that result to the builder's source hash. `asset-validation-r4.json` records the identity-root, embedded-resource, exact-socket and glazing-value checks. Neither receipt is a visual-acceptance decision.

| Revision 4 asset | Bytes | SHA-256 |
| --- | ---: | --- |
| `grain-room-r3.glb` | 2,774,108 | `3652185fb359a82ed690e4baab83d8cb3778a845f69c04cfe858293f719a84f5` |
| `cluster-kit-r3.glb` | 4,173,984 | `34bcda1499eba749da8d5f9bc4cdee269d8da4462c73c0182807eb2637a4d927` |

The full texture identities and all per-root dimensions are in `asset-metadata-r3.json`. To repeat the independent build comparison:

```bash
blender --background --threads 4 --python source/reference-r3/build_assets.py -- \
  --output .reference-build/assets-reproduced

python3 - <<'PY'
from pathlib import Path
import hashlib
first = Path('.reference-build/assets')
second = Path('.reference-build/assets-reproduced')
for name in ['grain-room-r3.glb', 'cluster-kit-r3.glb',
             'concrete-neutral-r3.png', 'concrete-dark-r3.png',
             'concrete-normal-r3.png']:
    original = (first / name).read_bytes()
    rebuilt = (second / name).read_bytes()
    assert original == rebuilt, f'Nonidentical rebuild: {name}'
    print(name, len(original), hashlib.sha256(original).hexdigest())
PY
```

Add `--proof` to the builder to save the source `.blend` and quick single-room views. Those low-sample asset inspections are separate from the four final shared-scene proofs. The `.blend` hides the kit roots while rendering GRAIN alone; a composer appending from it must restore their render visibility. The exported GLBs contain the reusable roots normally. Importing the Python file does not run the build; call `build_assets()` explicitly.

## Reproduce the shared scene

`compose-scene.py` serializes explicit instance transforms, original-master wrappers, sampled straight work links and sagging copper bundles, practical lights, event planes and four fixed cameras. It also records the exact renderer and compatibility-adapter source hashes.

By default the composer writes **`scene-r3.json` beside the composer script**, not directly into the web root. Its optional `--output` argument selects another destination for a draft:

```bash
python3 source/reference-r3/compose-scene.py
cp source/reference-r3/scene-r3.json web/reference/scene-r3.json
```

Copy only after checking the newly generated scene against the intended candidate. A composition or renderer change produces new render inputs and requires fresh bindings and evidence; do not relabel earlier proof images as current. The browser and CPU renderer consume the same committed scene file.

### Shared lighting and reflections

The scene's `lighting.environment` defines an analytic neutral sky, horizon/ground radiance and soft reflection panels. Both renderers evaluate that field from the same committed parameters, without external HDRI downloads. WebGL combines the environment with a neutral Hemisphere light and uses cached PCF key-light shadows; the CPU proof renderer uses the environment as world illumination. Those different lighting integrations do not imply pixel parity. Shared field parameters, geometry, transforms and cameras make the comparison traceable, while actual browser captures remain necessary to assess the runtime result.

Selected occupied rooms receive point practicals from the shared scene. Emissive strips alone are insufficient to illuminate a room's depth. The composition limits these practicals to six for the browser's lighting budget; their positions and settings are explicit scene inputs. Reflection panels and practicals change the lighting of original masters while preserving their authored material values.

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

## Reproduce the composition diagnostics

The two diagnostic helpers were authored for this project and contain no copied third-party source. `check-route-bindings.py` requires Python 3 with NumPy; `check-studio-clearance.py` runs in Blender 4.3.2 and uses its bundled Python, `mathutils` and BVH implementation. Both take explicit local input/output paths and make no network requests.

Run the following from `examples/observatory`, after preparing the original-master Blender compatibility file above. These commands inspect the committed candidate GLBs in `web/assets/reference-r3/`. To inspect newly rebuilt candidate assets instead, change only `--asset-dir` to `.reference-build/assets`; the resulting receipt will bind the actual chosen model bytes.

```bash
python3 source/reference-r3/check-route-bindings.py \
  --scene web/reference/scene-r3.json \
  --asset-dir web/assets/reference-r3 \
  --output .reference-build/work-bindings.json

blender --background --threads 4 \
  --python source/reference-r3/check-studio-clearance.py -- \
  --renderer source/reference-r3/render-scene.py \
  --scene web/reference/scene-r3.json \
  --asset-dir web/assets/reference-r3 \
  --masters-render .reference-build/original-masters-render.glb \
  --output .reference-build/studio-clearance.json
```

The route checker verifies both endpoints of every straight green work link against the exported socket node's full ancestor transform and the scene instance wrapper, using a tolerance of `1e-5` meters. Copper cable samples remain explicit scene data and intentionally fan across socket backplates; this endpoint diagnostic does not certify their routing. Missing endpoint bindings, unsupported placement rotations and endpoint mismatches fail the command.

The studio checker imports and places geometry through the current renderer's own source prefix, then checks external instance triangles against the usable interior boxes of `upper-left-lantern-04`, `upper-right-lantern-03` and `near-right-low`. It excludes each room's own furnishings, route geometry and event planes. This is a selected-room triangle-overlap diagnostic, not a general collision, circulation or physical-clearance certification. A missing renderer import boundary or a detected intrusion fails the command.

Both receipts record their checker and scene hashes; the route receipt also records model hashes, and the studio receipt records renderer and imported asset hashes. Rerun them after changing any bound input. They supplement the package checks and visual review without implying owner acceptance or replacing fresh browser captures.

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

The source/integrity regression suite, package CLI, existing journey/atlas/catalog browser checks, and additive reference-browser qualification have distinct scopes. Source/transport and export-structure success alone is not an executed browser pass. Read `../../qa/reference-rebuild/README.md` for the full invalidation contract and browser requirements, including genuine cached Back versus independent reload, keyboard behavior, reduced-motion portrait layout, fallback and corrupt-input refusal.

Render inputs are immutable once evidence is frozen. Proof outputs and browser input records have separate bindings. The mutable `review-record.json` remains outside those render-input hashes, so recording a review decision cannot invalidate its own unchanged geometry evidence. Runtime-only corrections invalidate the browser scope while preserving still-current render inputs. All visual acceptance and installation decisions remain explicitly pending until recorded by the appropriate reviewer.

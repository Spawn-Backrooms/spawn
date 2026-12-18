# GRAIN reference candidate — revision 5 authoring and proof source

This directory contains the authoring and rendering source for a **new review candidate** reconstructed after the earlier unpublished checkpoint was unavailable. It is not a recovery of that checkpoint's bytes. Owner visual acceptance remains **pending**; `productionApproved` and `installed` remain false.

The current asset metadata identifies **`spawn-grain-cluster-r5.0`**. The directory, GLB filenames, scene filename and exported root names retain their existing `r3`/`R3` spelling so the established loader and evidence pipeline can continue selecting the same resources. Those stable names do not imply unchanged candidate bytes: the metadata, asset hashes and fresh render/browser receipts identify the actual revision.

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

`build_assets.py` authors the GRAIN room, six reusable kit roots and deterministic concrete textures. The included `.blend` packs those textures. The texture PNGs, asset metadata and fresh-process reproducibility receipt are supplied alongside the source. Revision 5 develops the glazing assemblies and recessed service elevations; the approved images and original master geometry, transforms and material values remain unchanged.

All new exported roots use **meters, +Y up, +X right and +Z front**, with identity root transforms. Their floor datum is Y=0; slabs and hanging service masses can extend below it. The kit roots overlap at their own local origins in `cluster-kit-r3.glb`; the scene composer selects and places each subtree individually.

| Root | Width × height × depth, meters | Triangles | Mesh/material batches |
| --- | --- | ---: | ---: |
| `GRAIN_R3_restoration_room` | 12.832 × 7.267 × 8.250 | 27,716 | 14 |
| `CLUSTER_R3_cantilever_archive` | 8.975 × 7.586 × 7.375 | 13,748 | 14 |
| `CLUSTER_R3_service_spine` | 5.770 × 10.010 × 5.355 | 12,168 | 7 |
| `CLUSTER_R3_offset_duplex` | 7.425 × 6.820 × 6.375 | 7,592 | 12 |
| `CLUSTER_R3_review_lantern` | 5.949 × 6.147 × 5.825 | 8,968 | 13 |
| `CLUSTER_R3_split_transfer_hall` | 10.750 × 5.754 × 5.700 | 6,972 | 10 |
| `CLUSTER_R3_solid_utility_stack` | 6.452 × 7.010 × 5.330 | 5,696 | 8 |

GRAIN retains the thick floor/roof slabs, archive shelves, source/restoration bench, separate review station, right-side entry and service hardware. Revision 5 divides the existing panes at their mullions and adds dark gaskets, deeper horizontal/vertical liners and projecting window sills. The central window bay remains open across the established Interior camera view; two added central sidelights were rejected after the full-resolution comparison showed that their frames and reflective glass obscured the workstation. The established right-side entry remains the circulation route. All four GRAIN sockets are unchanged.

The six kit roots retain their different architectural proportions. Revision 5 replaces the spine's superficial window marks with recessed service banks, and replaces the utility stack's flat entry/vent patches with deep access and louver cavities bounded by actual concrete piers, headers and spandrels. An offset chimney articulates the utility roof. The existing roots, placements, routes and cameras remain unchanged. Additional components consolidate into the existing total of 14 GRAIN and 64 kit material batches.

The three neutral concrete texture PNGs remain unchanged from revision 4. Natural copper is nonemissive, and practical green remains `#4CFFA9`. Warm practicals identify occupied work areas. The newly authored glass exports as glTF `OPAQUE` alpha with **physical transmission 1.0, IOR 1.46, roughness 0.035, near-white #F6F8FA, metallic 0 and clearcoat 0.22**; clearcoat roughness is 0.08. `KHR_materials_transmission`, `KHR_materials_ior` and `KHR_materials_clearcoat` carry these properties. Faces are single-sided. The closed pane geometry is 0.017 m thick, but there is no volume extension: this is a thin-sheet transmission/reflection model, not a qualified volumetric-refraction effect.

The browser excludes transmissive panes from its opaque shadow-depth pass, retaining solid-envelope shadows and all authored material properties. The first half-resolution transmission trial passed technical browser checks but blurred occupied-room detail and was rejected visually. A full-resolution trial recovered detail but retained visibly softened transmitted edges. The selected runtime correction uses the same full-resolution buffer and roughness/IOR-driven mip selection with trilinear sampling for only the newly authored near-clear thin glass. Original-master shaders retain their prior sampling. Actual material uniforms, sampler dimensions, shader compilation and all 14 browser captures passed separate qualification on implementation ad8057929abb59578ee995a4dca566ff0b2a6b9f. Independent inspection cleared the earlier frosted-glass blocker for review publication. The filter intentionally affects browser sampling without editing source material values; owner visual acceptance remains pending. World/Room presentation profiles and all fixed-camera lighting remain unchanged from the preceding presentation pass.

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
  --output .reference-build/assets --save-blend
```

The output includes `grain-room-r3.glb`, `cluster-kit-r3.glb`, three texture PNGs and `asset-metadata-r3.json`. Both revision 5 GLBs and all three textures have been reproduced byte-for-byte in a separate fresh Blender process; see the supplied `reproducibility-r3.json`, which binds that result to the builder's source hash. `asset-validation-r5.json` records the identity-root, embedded-resource, exact-socket and glazing-value checks. Neither receipt is a visual-acceptance decision.

| Revision 5 asset | Bytes | SHA-256 |
| --- | ---: | --- |
| `grain-room-r3.glb` | 2,849,252 | `87bbf888b2941d68b430241cb62f532546d42780caa937aa5b9cb35ef473061e` |
| `cluster-kit-r3.glb` | 4,677,512 | `9ce89a9be4370d4c62f0300eb5b03233765442b70b109c311ed26813d58f0203` |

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

`--save-blend` saves the full editable asset library, with packed textures and all roots visible, without performing optional diagnostic renders. Add `--proof` for two low-sample single-room inspections; those diagnostics are separate from the four final shared-scene proofs, and their saved source view hides kit roots while rendering GRAIN. Importing the Python file does not run the build; call `build_assets()` explicitly.

Validate the actual exported bytes with the standard-library checker and its failure tests:

```bash
python3 scripts/check-reference-assets.py \
  --asset-dir .reference-build/assets \
  --metadata .reference-build/assets/asset-metadata-r3.json \
  --builder source/reference-r3/build_assets.py \
  --output .reference-build/asset-validation.json
python3 scripts/check-reference-assets.test.py
```

The checker binds the exact builder/model/metadata bytes, checks all 22 declared socket nodes through their full ancestor matrices, validates identity roots and embedded resource ranges, compares mesh/triangle/material totals and verifies the selected glass, copper and green properties. It is a bounded export check, not a complete glTF/image-codec, collision, performance or visual-acceptance validator. `npm run check` runs it against the committed candidate and executes its failure tests. The earlier `asset-validation-r4.json` remains a historical receipt.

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

In revision 5, the CPU renderer hides the six scene-declared virtual point emitters
from camera, transmission and glossy rays, preventing their soft-shadow radii from
appearing as unmodeled spheres behind or reflected in glass. Numerical lighting
settings and diffuse/shadow visibility remain unchanged; the points' specular
contribution intentionally changes. Modeled strip fixtures retain their emission.
Each CPU receipt records the actual six visibility records. This renderer source
change is explicitly repinned in the scene manifest and requires fresh final proofs.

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

### Revision 6: mint fittings and distinct distant families

Revision 6 carries the art-pass-06 review candidate, pinned to
`cf9d22ba28093ef4081d74fa7e280e0752dd3ab3`, into the shared comparison. The retained
candidate packet remains in `qa/reference-rebuild/art-pass-06/`; its original
browser-only preview is historical evidence. The integrated result uses
`art-silhouettes-r6.json` and `art_composition.py` to declare the same explicit box
and closed-cylinder geometry for Blender and Three.js. The left hub gains uneven
vertical service forms; the right hub gains broad low supported canopies. Named
support surfaces replace the preview's whole-root bounding-box placement.

All existing instance placements, routes, sockets, four camera specifications,
approved images, stone texture sources, source GLBs, and original master bytes
remain unchanged. Fifty-four unique fittings follow the existing thirty work
routes. Browser fittings, including their shadows, follow the Work layer.

Only the two named practical/status materials on authored `grain` and `kit`
copies receive the mint presentation. Original master materials and all stone,
wood, copper, and glass assignments retain their source identities. The six
existing warm practical lights retain their colors at 0.58 of their original
intensity. This changes illumination while preserving stone inputs. Browser
mint uses an untone-mapped basic material; CPU mint uses ray-gated emission that
does not illuminate diffuse surfaces. CPU AgX remains active, so the two paths
require separate visual inspection rather than a pixel-parity claim.

The recipe and shared geometry helper are pinned in `renderPipeline` and checked
before and after every final render. Regenerate the scene with the composer,
rerun all four commands above, then freeze the resulting proofs. A complete
render receipt must include the actual art counts, fixture ownership and spill
policy. The browser suite separately checks actual primitive positions, current
material draws, light values and Work-layer behavior. See
`../../qa/reference-rebuild/art-r6-integration/README.md` for the qualified source,
images, retained diagnostics and comparison findings.

This comparison remains a candidate for the family standard. It does not update
the delivered catalog, its historical generator pins, or any library acceptance
status. Source recipes remain editable; the retained R5 `.blend` is preserved
and is not relabeled as a newly baked R6 master.

CPU proofs and WebGL use **different render engines**. They share exact source geometry, subtree transforms, route samples and fixed cameras. Lighting integration, transparent-surface response, tone mapping, antialiasing and atmospheric implementation can differ; the Blender compositor uses depth-based quadratic mist, while the browser uses `FogExp2`. Do not describe the images as pixel-parity evidence. Actual browser captures and interactions require their own execution and receipt.

The source/integrity regression suite, package CLI, existing journey/atlas/catalog browser checks, and additive reference-browser qualification have distinct scopes. Source/transport and export-structure success alone is not an executed browser pass. Read `../../qa/reference-rebuild/README.md` for the full invalidation contract and browser requirements, including genuine cached Back versus independent reload, keyboard behavior, reduced-motion portrait layout, fallback and corrupt-input refusal.

Render inputs are immutable once evidence is frozen. Proof outputs and browser input records have separate bindings. The mutable `review-record.json` remains outside those render-input hashes, so recording a review decision cannot invalidate its own unchanged geometry evidence. Runtime-only corrections invalidate the browser scope while preserving still-current render inputs. All visual acceptance and installation decisions remain explicitly pending until recorded by the appropriate reviewer.

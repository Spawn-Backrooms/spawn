# Isolated workshop texture specimen

This is the second, separate delivery for [#810](https://github.com/Spawn-Backrooms/spawn/issues/810), following the staged catalog pipeline in [draft PR #995](https://github.com/Spawn-Backrooms/spawn/pull/995). It copies `backroom_01_workshop` from the unchanged catalog into `web/assets/texture-specimen-v1/`. It is an authoring and codec qualification candidate. It does not install materials into the catalog, claim approved-reference fidelity, or set production approval.

## What is editable

[`recipe.json`](recipe.json) contains the palette, seed, channel conventions, roughness/metallic values, normal strengths and fixed comparison thresholds. [`build.py`](build.py) is the deterministic procedural texture source: the grain, brush pattern, surface normals, channel packing and panel emission can all be edited. Four sets produce fourteen 256 × 256 PNG masters and fourteen UASTC KTX2 counterparts:

| Set | Source material roles | Maps | Interpretation |
| --- | --- | --- | --- |
| Concrete | Stone and dark structure | Base color, normal, ORM | Neutral albedo with authored grain; dark surfaces use a separate factor |
| Copper | Copper trim | Base color, normal, ORM | Natural copper, metallic response, no emissive map or factor |
| Green | SPAWN marks | Base color, normal, ORM, emissive | Base color is exactly sRGB `#4CFFA9`; emission retains the existing strength of 1.25 |
| Panel | Displays | Base color, normal, ORM, emissive | Neutral dark display with independently authored green emission |

Base color contains no baked lighting, bloom or bounce. RGB color and emissive maps use sRGB; tangent-space normal and ORM maps use linear data. ORM is R=ambient occlusion, G=roughness, B=metallic. Normals store full OpenGL +Y XYZ in RGB; the converter's XY-repacking `--normal-mode` is deliberately absent. All alpha is straight, never premultiplied. The panel map's three alpha bands (0, 128, 255) are a diagnostic source for separate MASK and BLEND coupons. The copied workshop remains OPAQUE.

The editable `editable/workshop-textures.blend` contains the LOD0 inspection copy, five connected material graphs, fourteen packed PNG images, and the authoring recipe and script as text blocks. A separate Blender process reopens and inspects it. This import is not used to re-export geometry. The shipped GLBs are assembled directly from the original GLB JSON and BIN.

These are small shared material sets for a bounded specimen, not a completion claim for the issue's larger production trim-sheet library or device budgets. UV-less buttresses and the foundation remain factor-only, as does ink/white lettering with degenerate UV triangles. Every primitive's original material, new binding or exclusion reason is enumerated in `specimen.json`.

## Exact source and output boundaries

The reviewed source is integration commit `3843247160cd7261312b5dc03348876e47fa60f1`, which includes AL1C3's two newer GRAIN presentation commits after the first pipeline PR's base. The original catalog, recipes, approved references, master assembly and GRAIN/reference runtime remain unchanged.

All three source GLBs retain their entire BIN chunk, accessors, buffer views, positions, normals, indices, existing UVs, node graph, transforms, node names, units, roots, extras and four anchor frames. Existing material definitions remain an unchanged prefix; five explicit textured clones are appended. Only eligible primitives' material indices and the new texture/image/sampler declarations differ. PNG and KTX2 variants use the same geometry and binding contract at each LOD.

The existing material-factor-only catalog validator is unchanged and still rejects these textured GLBs. The new isolated profile validates against the pinned original files and rejects unlisted extensions, external texture references, unsupported formats, incomplete mip chains, incorrect color interpretation and missing required maps. It does not weaken the original catalog profile.

## Reproduce the exported specimen

Requirements: Linux x86_64, Python 3.12+, **Blender 4.3.2**, Node 24+, and the existing locked npm dependencies. The encoder bootstrap downloads the official **KTX-Software 4.4.2** archive into scratch and verifies its archive, executable and packaged library digests. It does not install a global tool. The encoder is external and is not redistributed here.

From `examples/observatory`, choose new absolute directories outside the checkout:

```sh
npm ci --ignore-scripts
python authoring/texture_specimen/bootstrap-encoder.py --directory /ABSOLUTE/SCRATCH/texture-tools
python authoring/texture_specimen/build.py \
  --ktx /ABSOLUTE/SCRATCH/texture-tools/KTX-Software-4.4.2-Linux-x86_64/bin/ktx \
  --out /ABSOLUTE/SCRATCH/workshop-texture-build
node authoring/texture_specimen/validate.mjs --directory /ABSOLUTE/SCRATCH/workshop-texture-build/payload
```

The builder refuses an occupied destination and paths overlapping the current checkout, including resolved symlinks. It verifies the source catalog and source GLBs against the reviewed base before exporting. A failed build retains its receipt and diagnostic log in the new output directory. Nothing is promoted into the delivered catalog. A successful process exit means export and Khronos container validation completed; independent profile and real-browser qualification remain explicit subsequent steps.

The output contains `payload/` (manifest, six GLBs, PNG and KTX2 maps), `editable/` (packed Blender file and reopen report), `build-receipt.json`, and `build.log`. Commands and hashes are recorded. The converter uses single-threaded UASTC quality 4, Zstandard 18, nine offline mip levels, box filtering with repeat wrapping, explicit primaries/transfer functions, and top-left orientation. Every KTX2 passes `ktx validate --gltf-basisu --warnings-as-errors`. Tool/settings pins are in [`encoder-toolchain.json`](encoder-toolchain.json). Byte identity across different OS/CPU or Blender save sessions is not promised.

## Validate and inspect the committed specimen

```sh
node authoring/texture_specimen/vendor-decoder.mjs --check
node --test authoring/texture_specimen/validate.test.mjs
python -m unittest discover -s authoring/texture_specimen -p 'test_*.py'
node authoring/texture_specimen/validate.mjs
npm run check
npm run vendor:check
npm audit --audit-level=high
npm start
```

Open `http://127.0.0.1:4173/texture-specimen/index.html`. This narrow inspection page uses the existing pinned Three.js 0.180.0 renderer, GLTFLoader and RoomEnvironment, plus an isolated copy of its matching KTX2 addon/transcoder. No renderer migration or world runtime is introduced. The shared `web/vendor` and all catalog/reference consumers are unchanged. Decoder source digests, import adaptations and third-party licenses are checked separately.

For actual browser qualification, install **Playwright 1.62.1** in a separate tool directory and install its Chromium. Then run:

```sh
OBSERVATORY_PLAYWRIGHT_MODULE=/ABSOLUTE/TOOLS/node_modules/playwright/index.mjs \
OBSERVATORY_TEXTURE_OUTPUT=/ABSOLUTE/SCRATCH/new-texture-evidence \
node authoring/texture_specimen/check-browser.mjs
```

`OBSERVATORY_CHROMIUM_EXECUTABLE` may select the matching local Chromium binary; the harness records the actual version. The isolated CI job uses the same runner version. The qualification loads both real variants at LOD0/1/2, validates fetched bytes before decoding, requires every expected material map, and compares identical camera distances and rendering state. Texture-level GPU readback covers color spaces, normal/ORM channels, alpha and mip levels. Material coupons measure the visible effect of normal, roughness/metalness, AO, emissive, MASK and BLEND settings. Deliberately invalid files and missing inputs must fail closed.

Comparison limits are fixed in `recipe.json` before measurement. Upload byte counts come from actual transcoded mip buffers or RGBA8 mip dimensions; they are not driver-resident VRAM readings. Software WebGL results, physical device qualification and production visual acceptance are separate states. Read the retained [`qa/texture-specimen`](../../qa/texture-specimen/) evidence for actual results and remaining limits.

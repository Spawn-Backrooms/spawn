# Rebuild the architectural assets

The running Observatory uses the committed, compressed files in `web/assets/`.
It needs neither Blender nor an asset rebuild. The procedural sources in
`authoring/` make the four architectural masters and their assembled cluster
available for further modeling work.

The additional 40-model candidate cohort uses its own recipes in `authoring/catalog_work/` and outputs under `web/assets/catalog-v1/`. It preserves the four masters. See [ASSET-PRODUCTION.md](ASSET-PRODUCTION.md) for source mappings and acceptance boundaries.

## Rebuild the candidate catalog

The supported catalog pipeline uses the retained Blender 4.3.2 generator in a fresh staging directory, validates the complete result independently, and publishes one new versioned bundle. Run from this package directory; the destination's parent must already exist outside the checkout:

```sh
python3 authoring/catalog_pipeline/run_catalog.py \
  --out /tmp/observatory-catalog-qualified-v1 --save-blend editable
```

The command builds 37 exact source catalog identities and three explicit derivatives at three detail levels, plus editable LOD0 files. Every GLB is measured after export and independently checked before publication. The wrapper preserves and verifies the delivered catalog's CSV, derivative, recipe and font pins. Use a new output version for each attempt: occupied destinations are never replaced. `--asset SOURCE_ID` supports bounded probes that remain explicitly partial and unpromoted in fresh staging. This command does not render proofs; add `--render --width 512 --samples 16` for fresh CPU proofs after reimporting each exported LOD0. The committed proof set additionally retains front/right/back views for eight reference-gap candidates.

See [the staged pipeline guide](authoring/catalog_pipeline/README.md) for receipts, failure recovery, atomic publication, editable-output protection and reproduction commands. The unchanged raw generator is retained as a pinned historical recipe; direct invocation does not provide these guarantees and can retain a stale complete manifest in a reused output directory.

Geometry is static and uncompressed, with embedded buffers and explicit material factors. All model identities, root names and attachment nodes remain visible in source. No imported pack gate label grants production approval. The builder removes and counts genuinely zero-area font triangles; the independent reader rechecks actual binary positions and indices. A complete pass does not claim animated rig behavior, texture codec delivery or native installation.

## Source coverage

| Source | Produces or supplies |
| --- | --- |
| `authoring/asset_work/build_master.py` | SPLICE-01 shell, roof, shared material and geometry helpers, editable master, full GLB and standalone port GLBs |
| `authoring/asset_work/interior.py` | SPLICE-01 furnishings, physical displays, printed artwork and interior details |
| `authoring/asset_work/ports.py` | IN, OUT, ECON and GOV connector geometry and named anchors |
| `authoring/family_work/build_family.py` | Export, material, lighting, camera and manifest pipeline for the other three masters |
| `authoring/family_work/dome.py` | DOME-01 coordination chamber |
| `authoring/family_work/pyramid.py` | PYRAMID-01 policy terraces |
| `authoring/family_work/tower.py` | TOWER-01 infrastructure stack |
| `authoring/family_work/build_cluster.py` | Four-building assembly, three work routes, nine physical copper cables and 16 scoped anchors |
| `authoring/asset_work/validate_asset.py` | GLB container, geometry, material, emission, light and anchor audit |
| `authoring/family_work/validate_family.py` | Family and cluster audits against their generated manifests |
| `authoring/asset_work/reference/splice-reference.png` | Preserved concept plate used by the interior's display and storyboard materials |
| `authoring/asset_work/fonts/DejaVuSansMono.ttf` | Supplied font for modeled signage; its license is included alongside it |

`authoring/source-inputs.json` records the byte length and SHA-256 of each source
input. Procedural texture maps are generated locally with fixed random seeds;
the build does not fetch images, fonts, models or service data. The builders
resolve their directories from their own file location, so the checkout can be
moved and commands can run without the original workspace.

## Tools and versions

The source verification used **Blender 4.3.2**, including its **Python 3.13.5** and
**NumPy 2.2.4**, and **Python 3.12.16** for the standalone validators. Blender
provides `bpy`, `mathutils`, NumPy and its glTF import/export extension. There is
no separate pip dependency for these builders or validators.

Use a Blender installation with glTF import/export and Cycles available. Blender
must be on `PATH`, or substitute its executable path in the commands below.
The build uses CPU Cycles, six threads and no denoiser. Individual master exports
do not require a display or a GPU. The proof render also runs on the CPU.

Other Blender versions may change mesh evaluation, export order, materials or
rendering. Retain the pinned version when assessing a proposed model change.
The sources express the modeled geometry and its constraints; they are not a
promise of byte-identical exports across versions or environments.

## Build from a clean checkout

Run the commands below from **`examples/observatory/`**. They write only inside
the ignored `authoring/spawn-asset-master/` and `authoring/spawn-family-02/`
directories. Existing files there are regenerated; move any manual edits to a
separate working copy first.

```sh
blender --background --factory-startup --python-exit-code 1 --python authoring/asset_work/build_master.py -- --export --render none

blender --background --factory-startup --python-exit-code 1 --python authoring/family_work/build_family.py -- --asset dome
blender --background --factory-startup --python-exit-code 1 --python authoring/family_work/build_family.py -- --asset pyramid
blender --background --factory-startup --python-exit-code 1 --python authoring/family_work/build_family.py -- --asset tower

blender --background --factory-startup --python-exit-code 1 --python authoring/family_work/build_cluster.py -- --render --width 1920 --samples 64 --threads 6
```

Run the family commands in the listed order. The family builders reuse generated
texture maps in their shared output directory; simultaneous first builds could
write those files at the same time. `--python-exit-code 1` makes a Python failure
fail the Blender command instead of appearing successful to a calling script.

The cluster command saves editable source before export and renders after
reimporting the exported GLB. It produces all four inputs required by the web
preparation scripts:

| Output in `authoring/spawn-family-02/` | Use |
| --- | --- |
| `cluster-02.glb` | Uncompressed source for the web delivery copy |
| `cluster-02-manifest.json` | Measured geometry, building placements, anchors and route declarations |
| `cluster-02-hero.png` | Source for the viewer's poster |
| `cluster-02-master.blend` | Source for the orthographic diagram render and projection data |

The individual editable masters and GLBs remain in their corresponding output
directories. Generated `.blend` files embed their images, so they can be opened
for inspection independently of the generated texture directory.

For a faster proof that exercises the same assembly, reimport and render path,
use `--width 960 --samples 8` on the cluster command. This is the render setting
used for the public-source rebuild verification. It is not the delivery-quality
poster setting above.

## Validate the rebuilt exports

```sh
python3 authoring/asset_work/validate_asset.py authoring/spawn-asset-master/splice-01.glb --manifest authoring/spawn-asset-master/asset-manifest.json --report authoring/spawn-asset-master/validation.json
python3 authoring/family_work/validate_family.py
```

The validators compare the exported data with its generated manifest, including
scene triangle totals, transformed bounds, named anchors, embedded images,
canonical green emissions and nonemissive copper. They do not evaluate likeness
to the concept plate, physical correctness, accessibility or browser performance.

The source rebuild results are recorded in `authoring/verification.json`. The
geometry expectations for this revision are:

| Export | Scene triangles |
| --- | ---: |
| SPLICE-01 | 295,698 |
| DOME-01 | 112,808 |
| PYRAMID-01 | 145,228 |
| TOWER-01 | 53,188 |
| Assembled cluster, including connecting geometry | 624,394 |

These are measurements of this revision, not performance targets. A deliberate
model edit may change them and should receive a fresh manifest and validation
report.

## Prepare a changed model for the viewer

The Node preparation script consumes the **`authoring/` directory as its source
root**, containing `spawn-family-02/`. Use the package's asset preparation
instructions to regenerate the optimized GLB, world metadata, poster and
diagram. Treat these as one matching set: a changed model must have matching
anchors, projection data and QA receipts before the delivery files are updated.

The committed runtime assets are the reviewed delivery from the preceding asset
iteration. A source verification build is kept separate and does not silently
replace them. Mesh serialization and compression output can differ even when
the measured geometry and anchor contract agree; compare the measured data and
the rendered appearance, not only a binary file hash.

## Provenance and interpretation

The geometry was authored for the SPAWN architectural visualization, using the
supplied visual references. The preserved SPLICE concept plate is also the
interior's texture source: selected regions are mapped through UV coordinates;
the original PNG bytes remain unchanged. No third-party model library or remote
texture collection is required by this source package.

The work is an architectural interpretation. Scale, hidden surfaces, structural
connections and concealed furnishings are inferred. It has not been certified
as pixel-identical to a perspective reference, engineered for construction or
verified as a representation of a live SPAWN deployment.

All practical emitters use SPAWN green **`#4CFFA9`**. Stone remains natural gray;
copper is metallic and nonemissive. Green work routes and copper economic
attachments are proposed visual relationships. Their widths, spacing, motion
and count express no transfer quantity, balance, permission or observed task.

The authored source is contributed under the repository's Apache-2.0 terms.
DejaVu is a separate third-party input; retain
`authoring/asset_work/fonts/DejaVu-LICENSE.txt` when redistributing the font or
the authoring package.

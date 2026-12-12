# SPAWN Observatory

**[Explore the 111-room Constellation](CONSTELLATION.md)** across 11 campuses. Start the local server and open [the viewer](http://127.0.0.1:4173/constellation.html) to inspect the original shell forms, workflows and declared requests.

[Furnishing progress](FURNISHINGS.md) · [Room coverage](FURNISHING-COVERAGE.csv) · [Open items by room](FURNISHING-OPEN.csv)

An Observatory for SPAWN architecture and work: the preserved four-building assembly, a five-place creative fixture with exact artifact inspection and replay, the complete public blueprint atlas, and a workshop for 40 authored model candidates.

![SPAWN architectural cluster](web/assets/cluster-poster.jpg)

**[F01 team assembly](authoring/formation-f01/README.md)** brings the 111 Backrooms into one proposed 11-campus layout. Start with the [geometry fieldbook](authoring/formation-f01/team/Formation-fieldbook.pdf), [site ledger](authoring/formation-f01/layout/sites.csv) or [review tracker](authoring/formation-f01/team/Formation-handoff.xlsx). Keep the two Blender authoring folders together for editing.

Open the [Blender world checkpoint](authoring/world-checkpoint-v1/README.md) for the furnished GRAIN assembly, 111 editable room studies, 11 campus review files and the placement register.

**Status: experimental design prototype.** The viewer and procedural model sources are reviewable together. The architectural roles, work routes and economic attachments are illustrative; this example is not connected to live SPAWN jobs or payments.

## Run from a clean checkout

Use Node.js 24 or newer and Python 3 (standard library only for the reference export checks). From a checkout containing this example:

```sh
cd examples/observatory
npm start
```

Open **http://127.0.0.1:4173/**. The committed runtime and model parts are sufficient: starting, checking and testing the viewer require no dependency installation. Use `PORT=4300 npm start` to choose another local port.

Choose **Creative journey**, or open **http://127.0.0.1:4173/journey.html** for the five-place fixture. **http://127.0.0.1:4173/journey.html?renderer=diagram** opens the abstract diagram and semantic inspector without loading WebGL. [Journey guide](JOURNEY.md).

Choose **Blueprint world**, or open **http://127.0.0.1:4173/atlas.html**, for all 100 blueprint definitions, ten source-backed editorial districts, 31 topics, eight exact native target references and 101 declared requests. `atlas.html?renderer=diagram` opens the same definitions without loading WebGL. Its proposed layout uses fixed typed-identity anchors; search, filters, navigation and graphics fallback share one catalogue projection. The public catalog supplies proposed roles and ordered workflow actions, while campus ownership, installed residents and production asset bindings remain explicit gaps.

Choose **Model workshop**, or open **http://127.0.0.1:4173/catalog.html**, to inspect all 37 production-pack candidates plus three explicit derivatives: GRAIN restoration and three-/five-stage tracks. Each has three standalone GLBs, measured triangles and bounds, a hash-verified download and retained exported-model renders. Use `?mode=proof` for measurements and proof images without WebGL. Each blueprint links to its exact proposed candidate and stage unit; these links retain the definition hash and do not install a room. [Model production guide](ASSET-PRODUCTION.md).

```sh
npm run check
```

`check` validates the delivered assets and contracts, including actual Meshopt decoding, local HTTP delivery, verified model reassembly, the production-pack source inventory, root-scoped geometry bindings, source-pinned world coverage, package ownership, atomic world state and the complete creative-work fixture. `npm run check:coverage` checks the register, source pins and readable matrix alone. `npm test` runs the contract, fixture, ownership, geometry, inventory, coverage and HTTP/model-delivery regressions during development. These commands do not establish visual correctness or GPU performance in a browser.

## Shared world contract and creative fixture

The [versioned world contract](WORLD-CONTRACT.md) keeps architectural assets, blueprints, installed rooms, service revisions and visual representations distinct. The existing viewer now receives its DOM, 3D and diagram data through one validated normalized projection. Its four authored buildings, sixteen ports, geometry and illustrative appearance remain preserved.

The [creative-work fixture](fixtures/creative-work-v1/README.md) is mounted in the [journey view](JOURNEY.md): five purposeful synthetic places, exact GRAIN/SPLICE workflow stages, eight deterministic success/failure timelines, real bundled image/video artifacts and a local frozen-method evaluation. Its room lists, proposed cutaway architecture, abstract diagram and inspectors consume one shared projection at the selected checkpoint. The atlas inspector exposes all 100 definitions and all 325 stages, including both five-stage workflows. Production asset adoption, authoritative campus mappings and native integration remain tracked work.

```sh
npm run check:contract
npm run check:fixture
npm run check:journey
node scripts/check-creative-fixture.mjs --scenario success --cursor 9
```

[OWNERSHIP.md](OWNERSHIP.md) records current change direction, path classification, retention checks and the pending public-canonical/native adoption decision. [DECISIONS.md](DECISIONS.md) keeps approved direction, proposals and unresolved inputs separate. Neither local conformance nor a synthetic decision creates native execution or financial authority.

The `atlas-browser` and `journey-browser` GitHub Actions jobs run the actual interfaces in pinned Playwright/Chromium on the pull request's head commit. The [retained atlas qualification](qa/atlas-browser/README.md) covers 14 cases and all 100 definitions, 325 stages, 101 request declarations and eight native references. The [creative journey qualification](qa/journey-browser/README.md) covers its separate 20 cases and 81 replay checkpoints. Their receipts distinguish software WebGL and viewport emulation from physical devices and native execution; a failed browser launch fails the job. Local `check` remains dependency-free and does not substitute for those browser results.

The `catalog-browser` job separately parses, mounts and renders every one of the 120 candidate GLBs and exercises model navigation, detail selection, downloads, graphics loss, corrupt delivery and mobile layouts. The [retained Model Workshop qualification](qa/catalog-browser/README.md) records 21 passing functional groups and all 120 rendered identities on source `4ad0a52`, with 232 verified input hashes. Independent screenshot review found and then verified the correction of a short-desktop caption overlap. These results establish the documented software-WebGL behavior; production appearance and supported-device acceptance remain open.

## Authored candidate models

The [candidate catalog](web/assets/catalog-v1/catalog.json) contains 40 independent models and 120 standalone GLBs totaling 40,519,964 bytes. The 64 CPU proof images were rendered after reimporting the exported detailed models. Shared hardware, shell families, the private vault variant, native hero proposals and launchpad concepts retain distinct identities. The original four masters remain a separate preserved inventory.

The [100-definition asset register](authoring/blueprint-assets.v1.json) retains all 325 stages and 101 directed requests. It uses task-specific family choices, exact native-reference joins, explicit dependencies and matching three-, four- or five-pad units. Each blueprint also retains its required work surface and interior features. Family geometry does not complete those adaptations automatically.

```sh
npm run check:catalog-assets
npm run check:catalog-mapping
```

The first command reads actual binary vertices, indices, transforms, attachment frames and material factors. The second verifies source meaning, workflow order, candidate choices, browser mapping and exact delivered bytes. Models remain **authored candidates**, with production approval and installation false. Current delivery uses material factors; KTX2 textures, animated rigs, full bespoke interiors and supported-device acceptance remain separate work. Source and visual-review notes are retained under [qa/catalog-review](qa/catalog-review/).


## Explore

- Select **SPLICE-01**, **DOME-01**, **PYRAMID-01**, or **TOWER-01** in the list, on a label, or in the scene.
- Use **Focus building** to inspect the selected structure. **Iso**, **Front**, and **Top** frame the complete cluster. **Reset** restores the initial world view.
- Inspect **IN**, **OUT**, **ECON**, and **GOV** to reveal the selected port, its authored coordinates, and attached relationships.
- Toggle **Work**, **Economy**, **Ports**, and **Labels** independently.
- Play, pause, restart, or scrub the illustrative workflow. It begins paused and stops at 24 seconds.
- **Save view** downloads the scene as a PNG with an architectural-model caption.

In the 3D view, drag or one-finger move orbits; scroll/pinch zooms; right drag or two-finger movement pans. The canvas also accepts arrow keys, plus/minus, and zero. **1–4** selects buildings, **F** focuses, **R** resets, and **Space** toggles playback while the world is focused. **Escape** closes details or help. Reduced-motion preferences make camera changes immediate and turn playback into explicit steps.

## Rendering modes

The primary view uses the actual GLB model through a pinned, locally bundled Three.js r180 runtime. All 624,394 source triangles are retained. This is a detailed model, so first load downloads approximately 21.3 MB of geometry and textures in addition to the runtime.

The GLB is committed as three binary parts of at most 8 MiB, described by `web/assets/model-parts.json`. The loader verifies each part's length and SHA-256, assembles the original bytes, verifies the complete GLB hash, and passes that buffer to GLTFLoader. Part boundaries preserve all model data. This bounded-file delivery accommodates the publishing connector's 16 MiB request limit. Hash verification uses Web Crypto, so serve the 3D viewer over HTTPS or localhost.


If WebGL is unavailable or the 3D model cannot load, an interactive diagram uses an orthographic render of those same buildings. Its port positions and curved connections are projected with the same camera. It supports building selection, port inspection, pan/zoom, focus/reset, filtering, playback, and PNG export. It is flat: front/top orientation and free orbit require the 3D mode. A visible notice identifies the diagram, with an explicit retry for 3D.

The complete render and connection data are local assets. No CDN, remote font, analytics service, live job stream, wallet, or payment API is needed by the viewer. First load still requires network connectivity. There is no offline service-worker cache.

## What the world means

| Building | Proposed role | Architectural identity |
| --- | --- | --- |
| SPLICE-01 | Film / editorial room | Open studio, archive, desk, storyboard wall |
| DOME-01 | Coordination chamber | Geodesic canopy and six-seat interior |
| PYRAMID-01 | Policy terraces | Stepped stone terraces, upper chamber, cutaway bays |
| TOWER-01 | Infrastructure stack | Staggered service rooms, spine, maintenance equipment |

Roles are design assignments. The source models are authored reconstructions of the supplied visual direction, with inferred hidden geometry and scale. They are not pixel-identity certifications or surveyed buildings.

**Green** routes indicate proposed work exchange from an OUT port to an IN port. **Copper** cable bundles indicate proposed ECON-to-ECON attachments. Cable thickness, strand count, marker count, and marker speed are schematic. They do not encode balances, transaction volume, custody, throughput, or observed events. The GOV port reserves a policy interface without granting authority.

The demo stages are infrastructure handoff, editorial handoff, coordination, review handoff, and the final review point. The app owns one deterministic clock. Scrubbing to the same position yields the same route marker. It pauses when the tab is hidden. It has no automatic loop.

## Asset preservation

The optimized GLB is 21,328,124 bytes, reduced from 53,755,620 bytes. Meshopt compression and 16-bit position quantization preserve topology; no geometry simplification is applied. All 16 anchors and four building identities are retained. The maximum measured change in building bounds is approximately 0.103 mm in authoring units; this is not a full Hausdorff-distance claim. The theoretical maximum three-dimensional quantization rounding bound is approximately 0.287 mm, excluding floating-point arithmetic error.

Five textures use lossless WebP, with decoded RGBA pixels checked against the originals. Original source material values, copper's zero emission, and practical-light properties remain in the optimized GLB. The browser applies neutral studio lighting, scales practical spill, and uses an unlit canonical `#4CFFA9` display material on circuit surfaces to prevent white clipping. The authored source masters remain unchanged.

See `qa/asset-validation.json` for the checks and `INTERACTION-CONTRACT.md` for coordinate frames, visual encodings, renderer ownership, fallback behavior, and performance assumptions.

## Production-pack context

The supplied [SPAWN Backrooms production pack v2.0](production-pack/v2.0/README.md) is preserved as a versioned reference: 47 PNGs, 37 proposed asset entries, specifications, five room fixtures and starter source. All 66 retained files match the original bytes; two generated Python caches are excluded and accounted for. The pack contains no finished GLB, Blender, KTX2 or compiled WASM assets.

The [asset registry](ASSET-REGISTRY.md) separates the four delivered architectural masters from those 37 proposals. The [reconciliation record](production-pack/v2.0/RECONCILIATION.md) maps missing deliverables, reproduced tool defects, proposed palette/engine changes and unverified gate claims to the existing implementation issues. The pack is not loaded or executed by the viewer. Its addition preserves the current appearance, geometry and illustrative behavior.

The historical `not-supplied` statuses describe the imported pack. The new `catalog-v1/*` outputs have their own generated geometry, hashes and acceptance status in [ASSET-PRODUCTION.md](ASSET-PRODUCTION.md); source records are not rewritten to imply that the pack supplied them.

The [world coverage register](WORLD-COVERAGE.md) keeps the complete public atlas of 100 blueprints, 325 stages and 101 directed requests in scope, alongside native targets, platform seeds, all production proposals and shared kits. The newly admitted public catalog resolves district and topic classification for all 100 blueprint definitions and supplies proposed role bindings. Campus ownership, installed residents, shared facilities and live availability stay explicit and tracked in [#868](https://github.com/Spawn-Backrooms/spawn/issues/868). The four-master viewer, five-place fixture journey and complete blueprint world are distinct views within the larger programme.

## Source layout

- `web/index.html`, `style.css`, `app.js`: accessible interface and application state.
- `web/catalog.html`, `web/catalog/`: exact-byte model workshop, source-preserving blueprint links and independent model controls.
- `web/assets/catalog-v1/`: 40 model candidates, 120 GLBs and 64 reimported-model proof images.
- `authoring/catalog_work/`, `authoring/blueprint-assets.v1.json`: reproducible recipes, explicit derivatives and all 100 task-space proposals.
- `web/scene.js`: primary Three.js renderer and camera interaction.
- `web/diagram.js`: Canvas2D diagram fallback.
- `web/model-asset.js`: verified model-part download and exact GLB reassembly.
- `web/contracts/`, `web/adapters/`: versioned records, normalized state, shared selectors and explicit illustrative/synthetic adapters.
- `fixtures/creative-work-v1/`: complete deterministic work journey, source-pinned workflow stages, generated media and expected projections.
- `fixtures/world-contract-v1/`: diagnostic conformance data and immutable source pins; not an additional production room roster.
- `ownership/`: classified paths, source decisions and immutable-baseline retention evidence.
- `web/assets/`: compressed model parts, delivery manifest, world contract, fallback projections, and architectural renders.
- `web/vendor/`: locally bundled runtime and complete third-party notices.
- `authoring/`: procedural sources, exact reference input, supplied font/license, and rebuild receipts.
- `authoring/asset-registry.json`: delivered master bindings and separately identified asset proposals.
- `coverage/sources.json`, `coverage/world-coverage.json`: reviewed source pins, complete registered-source coverage, issue ownership and unresolved grouping inputs.
- `coverage/generate-world-coverage.mjs`, `scripts/check-world-coverage.mjs`: explicit register/matrix generation and read-only drift checks.
- `design-inputs/network-canvas.html`: byte-preserved historical demonstration source, outside the served viewer; its named rooms, groups and links remain separate coverage cohorts.
- `production-pack/v2.0/`: preserved additional reference pack, source inventory and reconciliation record.
- `scripts/check-production-pack.mjs`, `scripts/validate-room-asset.mjs`: source preservation and scoped geometry validation.
- `scripts/prepare-assets.mjs`: model compression and validation pipeline.
- `scripts/render-diagram.py`: fallback render and camera projection pipeline.
- `scripts/split-model.mjs`: deterministic binary-part packaging.
- `scripts/vendor-runtime.mjs`: reproducible runtime copying and import-path adaptation.
- `scripts/serve.mjs`, `check.mjs`, `check-package.test.mjs`: local preview and clean-clone verification.

This is a buildless static site. Any static host can serve the contents of `web/` over HTTPS, including from a subdirectory. Opening `index.html` directly from a file URL is insufficient for module and model loading. This package contains no hosting account or deployment configuration.

## Rebuild or change the assets

[ASSET-AUTHORING.md](ASSET-AUTHORING.md) contains the complete procedural source inventory, Blender commands, validation commands and provenance. A clean source rebuild was exercised: all four masters and the cluster passed their geometry and anchor audits. The rebuilt cluster is geometrically consistent with the delivered revision but is not claimed to have an identical binary serialization.

Install the pinned development tools only when preparing changed assets or verifying the vendored runtime:

```sh
npm ci --ignore-scripts
npm run vendor:check
npm audit
```

After the Blender build in the authoring guide has produced the source cluster, manifest, hero render and editable master:

```sh
npm run assets:prepare
blender --background --factory-startup --python-exit-code 1 --python scripts/render-diagram.py
npm run check
```

The preparation step defaults to `authoring/` as the source root. An alternative source pack can be supplied with `npm run assets:prepare -- /path/to/source-root`; that root must contain `spawn-family-02/`. Preparation writes the optimized GLB locally, then emits the committed binary parts. The unsplit GLB and generated Blender outputs are ignored. The diagram command defaults to the local author's master and matching world JSON; `-- --source … --world … --output …` provides explicit alternatives.

Regeneration updates `web/assets/` and `qa/asset-validation.json`. Review the model, world metadata, diagram projections, delivery manifest and validation receipt as one set. A source rebuild alone does not replace the delivered viewer assets.

`npm run vendor` recreates the local Three.js files from the lockfile installation and the preserved Meshoptimizer license. `npm run vendor:check` verifies those copies without changing them. [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) identifies the runtime and authoring inputs.

## Verification limits

Geometry, anchors, material values, texture pixels, and decoder compatibility are validated programmatically. The original architecture preview environment reported WebGL disabled; its observed diagram/interface checks remain recorded in `qa/verification.md`. [Feature-branch integration verification](qa/integration-verification.md) records the published-source comparison and package checks for that import. The later [atlas qualification](qa/atlas-browser/README.md) and [creative journey qualification](qa/journey-browser/README.md) execute their respective interfaces in actual hosted Chromium with software WebGL. Those scoped runs do not establish original-master 3D frame rate, hardware/mobile GPU performance, or physical touch-device behavior.

## Runtime references

- [Three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html)
- [Three.js OrbitControls](https://threejs.org/docs/pages/OrbitControls.html)

The authored viewer, procedural sources, models and renders are contributed under the repository's Apache-2.0 terms. Three.js, Meshoptimizer and DejaVu retain their separate included licenses.

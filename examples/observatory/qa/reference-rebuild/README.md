# GRAIN reference comparison — source and acceptance boundaries

The additive comparison is served at `web/reference.html`. It uses the two unchanged approved reference images, a distinct rebuilt candidate, the preserved original architectural masters, and four explicitly bound views. The earlier workshop, atlas, creative journey and architectural viewer keep their own identities and evidence.

This is a new rebuild after an unavailable checkpoint. Its source and output identities must not be described as recovered bytes from that checkpoint. A successful package check is not visual acceptance. `productionApproved` and `installed` remain false.

## Immutable inputs

`web/reference/scene-r3.json` describes exact model dependencies, placed instances, four fixed cameras, sampled work/copper routes and lighting. `asset-manifest.json` binds the raw scene bytes, each asset's exact bytes and the named camera digests. The browser verifies bytes before parsing or mounting them, and mounts the verified buffers rather than requesting the models a second time.

The original three-part architectural master must reassemble to exactly 21,328,124 bytes and SHA-256 `e1257bc0e571653500bdd73780999f016aea67b9ac9d79499137be7c64f6d0b0`. The two approved image hashes are hard-pinned in the verifier. Neither a rewritten asset manifest nor a fresh technical pass can substitute a different original.

The four camera names are `world`, `room`, `interior`, and `neutral`. Proof images must bind the exact render-input digest and the corresponding camera digest. Camera metadata should retain the actual aspect, lighting and projection used to produce the view. CPU render-engine/version/settings/source provenance belong to the scene or its explicit source receipt before freezing.

## Independent evidence scopes

| Change | Render evidence | Browser evidence | Visual decision |
| --- | --- | --- | --- |
| Scene, geometry, placement, lighting or camera bytes | Becomes stale | Becomes stale | Related prior decision becomes stale |
| Viewer JavaScript, CSS, HTML or imported runtime dependency | Preserved | Becomes stale | Interface decision becomes stale; unchanged room/cluster decision stays scoped to its source |
| Proof image output | Existing rendered-geometry identity stays preserved; new output needs its own exact proof hash | Becomes stale for fallback-view evidence | Must refer to the actual reviewed output |
| Separate review decision record | Preserved | Preserved | Changes only the recorded decision |

`review-images.json` identifies four output images. It is not part of the render-input digest, avoiding a self-invalidating render loop. Its own byte binding, exact image outputs and per-view render receipts are included in browser inputs because fallback screenshots display them.

`browser-inputs.json` covers the exact committed HTML entry source, complete script/style/module/font dependency closure and proof output bindings. It includes the integrity verifier itself. It excludes its own bytes and the mutable review record. A runtime correction therefore invalidates browser evidence without regenerating unchanged geometry evidence.

Managed previews can add their own scripts to served HTML. The entry descriptor explicitly maps `sourceUrl: "reference.html"` to the exact `reference/entry-source.txt` snapshot with `role: "entry-source"`. Both this mapping and the complete source bytes enter the browser digest. Freeze copies the current committed entry exactly; the package gate compares snapshot and actual source bytes before accepting it, and still derives all module/style imports from the real HTML source. The browser verifies the snapshot and every declared runtime dependency. It neither strips host-added code nor claims byte verification of the transformed live document (`entrySourceVerified: true`, `hostDocumentVerified: false`). The actual hosted document and controls require their separate observed browser comparison.

`review-record.json` is independent. It starts with `visualStatus: "pending"`, no visual decisions or browser evidence, four technically verified render receipts, and both production flags false. Functional success never writes an accepted visual decision. Historical evidence retains its recorded result; freshness is computed against current digests, and a failed result remains a failure even when current.

## Build the binding records

1. Freeze exact GLBs and unchanged original parts/reference files.
2. Write the complete scene JSON, including all render pipeline source hashes before producing final proofs.
3. Render the four exported-geometry views with `source/reference-r3/render-scene.py`. Copy each `{view}.jpg` and `{view}.receipt.json` to `web/reference/proofs/`. Keep the exact renderer, decoder, image adapter and independently reproduced `master-render-adaptation.json` in `source/reference-r3/`.
4. Run `npm run freeze:reference`. This creates `asset-manifest.json`, `review-images.json`, `browser-inputs.json`, the exact `entry-source.txt` snapshot, and an independent `review-record.json` under `web/reference/`. Explicit layouts can use `node scripts/freeze-reference-package.mjs --web-root /absolute/web --source-root /absolute/source/reference-r3`.
5. Run `npm run check:reference`, `npm run test:reference`, and the complete existing `npm run check` gate. Keep the existing journey, atlas and catalog checks intact.

The freeze helper verifies all inputs before replacing generated JSON. It checks actual JPEG dimensions and hashes, exact scene/model/renderer receipt inputs, fixed cameras, Blender engine/version/sample settings, and the reproduced decoded-master binding. It verifies the source files against the scene's source hashes. It generates no timestamps, skips byte-identical output writes, preserves separate review decisions and history, and refuses conflicting existing evidence. A repeat freeze of unchanged inputs changes no files. Runtime-only changes update browser inputs without changing the rendered-scene digest. Technical render evidence never grants visual or production approval.

The helper functions are pure ESM and require a secure browser context or supported Node.js for SHA-256. CLI validation confines all local reads to the served root, rejects missing imports, and compares the complete runtime inventory with the receipt.

The focused suite has **68 passing tests**: the original 48 source, freeze, entry, reflection and practical-light regressions, six browser-presentation isolation tests, five work-link halo geometry/material tests and nine transmission-policy and scoped-filter tests. It uses the actual preserved master-part and approved-reference bytes. It exercises corrupt raw scene/model/reference data, assembly tampering after a per-part hash rewrite, duplicate/missing dependencies, camera binding, external GLB resource refusal, unsafe paths, source-preserving review changes, runtime-only invalidation, stale decisions, failed evidence, proof-output provenance, bounded practical lighting, and complete nested runtime/font import coverage. The lighting guard refuses unsupported shadow-map sizes, zero reflection-panel directions and invalid angular bounds before allocating renderer resources. The transmission tests verify the shadow policy, source material preservation, explicit grain/kit filter eligibility, unchanged roughness/IOR mip selection, hook composition, cache behavior and rejection of altered shader anchors. These are source/transport regressions; the actual new scene must also pass the package CLI and separately executed browser job. The separate Python export suite has 11 passing failure-oriented tests.

## Browser qualification

The additive `reference-browser` workflow uses pinned Playwright 1.62.1, full Chromium, and the exact PR head. It captures four fixed-camera 3D views, room/world comparisons, exported-proof display, keyboard/reset/layer behavior, centered height-constrained candidate layout, genuine cached Back and independent reload in both renderer modes, portrait reduced motion, WebGL-unavailable/context-loss fallback, and refusal of corrupt scene/model/reference/proof/entry-snapshot bytes. Missing browser execution or failed WebGL qualification remains a failure.

Cached-return qualification uses a separate local document-cache fixture and requires trusted native lifecycle events. Reload is exercised separately with the standard no-store preview. These observations do not claim that the private production host uses the same cache headers.

The runner records exact source identity, input digests, current render mode, fixed camera/instance/route measurements, screenshots and individual outcomes. Revision four also checks that all four views retain their declared shadow bounds and generated environment intensity. The runtime correction asserts that only the six declared practical lights illuminate the comparison, that the 37 unbounded master fixtures remain disabled on placement copies, that the guarded PBR shader actually compiles, and that identical World/Room lighting reuses its shadow map while Interior and Neutral refresh theirs. The production review page and publication remain distinct from this local hosted-CI browser evidence. Software rendering and responsive viewport emulation do not establish physical touch-device, hardware-GPU, formal assistive-technology or native production acceptance.

The [browser timing record](browser-timing.md) retains two failed screenshot/dispatch attempts and explains the harness correction: explicit GPU completion within the existing render deadline, sequenced mode changes, separate timing evidence and per-check context cleanup. All 18 functional/evidence groups and the existing capture/interaction limits remain required. A submitted draw command alone does not establish a completed GPU frame.

## Publication

Publish source through the existing draft PR, preserving its history. Add immutable Git blobs, construct one tree on the current base tree, create one signed-off child commit, and advance the feature branch with an expected-head lease. Never replace the branch with an older recovered snapshot. Existing original assets and the three committed cached-Back/focus fixes remain unchanged.

Private Site publication must keep the existing audience and overlays. Its receipt identifies the public source and any intentional hosting-only changes. Public code review, private Site publication, visual acceptance and production release remain separate states.

The [runtime performance and lighting correction](browser-performance-correction.md) retains the failed revision-four run and its actual browser captures. Its successor must pass the unchanged 90-second render/GPU deadline, 25-second capture limit, all 18 groups and 20-minute job budget. The correction also removes the observed green wash from cloned master fixtures; its visual result requires actual browser inspection.

The [browser presentation calibration](browser-presentation.md) scopes the World/Room AgX, neutral-lighting, atmosphere and restrained work-link halo changes. Interior and Neutral preserve their existing effective source lighting. Fresh actual-browser results remain required for this runtime digest.


## Revision five architectural export checks

[Revision five findings](fidelity-r5.md) retain the glazing, service-recess and Interior corrections. The [parallel family handoff](parallel-family-handoff.md) defines five independent reference/design packets and keeps their scope separate from this reference scene and Team B's catalog pipeline.

`source/reference-r3/asset-validation-r5.json` binds the actual new GLBs, metadata, builder and checker. The Python standard-library checker verifies identity roots, all 22 socket nodes through their ancestor transforms, embedded resource ranges, root geometry totals and selected transmission/copper/green properties. Its failure tests run in the public delivery check. `source/reference-r3/reproducibility-r3.json` binds independent fresh-process output equality; the `.blend` is retained as editable source but is not claimed byte-reproducible.

The reference runtime tests also verify physical-glass shadow exclusion and preservation of optical properties by the practical-light optimizer. The actual browser gate checks 56 placed transmissive meshes (37 newly authored, 19 across the 14 preserved master placements) and a transmission resolution scale of 0.5. These checks do not replace inspection of World, Room, Interior and Neutral screenshots. See `fidelity-r5.md` for the bounded visual change, rejected diagnostic and qualification evidence.

The [completion census](completion-census.md) and [machine-readable register](completion-census.json) enumerate the remaining review/adaptation cohorts against pinned inputs. Their overlapping counts are not an exhaustive artifact total; the [five-family handoff](parallel-family-handoff.md) defines the independent source/design lane.

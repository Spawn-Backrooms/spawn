# Parallel family reference/design handoff

**Draft assignment for the user to share; no team has been contacted by this document.** Deliver five reviewable family design packets while AL1C3 completes GRAIN fidelity and Team B completes the catalog pipeline. This lane prepares proposed references and functional requirements for later modeling. It does not approve production assets.

## Start and ownership

Use a separate branch, proposed name `feat/observatory-family-reference-packets`, based on the current `feat/spawn-observatory` head. Fetch that branch and record the actual full base SHA before starting. Follow [contribution ownership](../../OWNERSHIP.md), retain provenance and DCO sign-off, and open a focused draft PR against the integration branch. Coordinate through [#841 reference acceptance](https://github.com/Spawn-Backrooms/spawn/issues/841), [#843 asset families](https://github.com/Spawn-Backrooms/spawn/issues/843) and [#849 interiors](https://github.com/Spawn-Backrooms/spawn/issues/849).

The [catalog plan](../../authoring/catalog-plan.v1.json), matched by `sourceAssetId`, identifies these five families as `source-prompt-only` with no supplied source sheet. Their source proposals are in [`gate4_remaining_5_districts`](../../production-pack/v2.0/source/01-3D-ART-AND-MODELING/neural-3d-generation-prompts.json); dimensions and budgets come from the matching [catalog CSV](../../production-pack/v2.0/source/01-3D-ART-AND-MODELING/asset-catalog.csv). The current [family design notes](../../authoring/catalog_work/family-design-notes.json) and [recipes](../../authoring/catalog_work/families.py) are inspectable candidate interpretations, not accepted references.

## Five packets

Preserve each exact source ID and its `catalog-v1/<sourceAssetId>` candidate join. Dimensions below retain the CSV order; the packet must label axes explicitly. Triangle limits are inherited planning constraints for later modeling, not measurements of these proposed references.

| Source family ID | Source dimensions, metres; LOD0/1/2 limits | Required design treatment and functional check |
| --- | --- | --- |
| `backroom_07_acoustic` | `8.4×5.2×6.8`; `48,000/11,000/2,000` | Show sawtooth roofing, angled acoustic fins, a mixing/editorial desk and waveform surface. Check both BEND-19’s paired-take playback, target note/beat reference and learner-controlled archive, and DOGEAR-13’s protected-line panel, chapter comparison and author-rationale record. The family must accommodate editorial work as well as audio. |
| `backroom_08_amphitheater` | `8.8×5.4×7.6`; `50,000/11,000/2,000` | Show semicircular seating tiers, sloped wings, argument lectern and separate argument panels. Check CONTRARY-33’s separate assumptions/replies, acceptable-test board and minority-position retention. Include a PETTY-25 adaptation sketch with all five hearing stages, opt-in case card, separate participant/vote records, ruling and precedent archive. |
| `backroom_09_galley` | `8.2×4.8×6.6`; `46,000/10,500/1,900` | Show a supported cantilever extractor, preparation island, service wall and distinct thermal bays. Check DAYBREAK-58’s oven-specific timing, batch/yield tray and accepted-bake photograph display. Include EMBER-51’s five-stage trial arrangement with three distinct blind-coded trial records, pan/measurement evidence and dissenting tasting notes. |
| `backroom_10_observatory` | `8.6×5.8×7.4`; `52,000/11,500/2,100` | Show sloped panoramic glazing, cantilever visor and a two-axis cartographic gimbal/globe. Check CHALKMARK-65’s route edition, separate spoiler key and step-free route comparison, and FLYPOST-22’s dated venue map, correction history and optional private taste notes. A globe alone does not satisfy these work surfaces. |
| `backroom_11_arena` | `9.6×5.0×7.2`; `50,000/11,000/2,000` | Show sloped canopy/truss, recessed pitch or telemetry table and review display. Check ROUNDBELL-75’s timestamped cue panels, attendance and athlete reflection, plus SIGHTLINE-73’s redacted view atlas, obstruction evidence and private ticket-holder packet. Preserve review/privacy surfaces alongside the tactical motif. |

All task details above come from the exact entries in [blueprint-assets.v1.json](../../authoring/blueprint-assets.v1.json). Preserve their definition hashes, source workflow order and explicit input dependencies. Three, four or five stages remain distinct from the five architectural zones.

## Contents and acceptance of each packet

Create a proposed new `design-inputs/family-reference-candidates/<sourceAssetId>/` directory containing:

1. **`brief.md`** — source/candidate IDs, base SHA, source hashes, dimensions with axes, silhouette rationale, material assignments and unresolved choices. Separate inherited requirements from new design proposals.
2. **Reference views and editable sources** — consistent front, rear, side, top and isometric views, plus an occupied cutaway. Use shared proportions and labelled reference dimensions; identify illustrations that are not engineering drawings. Include close views of glazing/reveals, structure, service access and material transitions.
3. **`requirements.json`** — five zones (memory, stewardship, work, exchange, resources), four port roles, relevant blueprint IDs, exact stage counts, workstation features, circulation and inspection sightlines. Preserve current units, root names and socket meanings; identify any proposed interface change explicitly.
4. **`review.md` and provenance** — compare the proposed views against the current candidate, explain functional coverage and visible differences, list unresolved findings, and record authorship, tools, source rights and output hashes.

Use neutral concrete, natural **nonemissive** copper and SPAWN green **`#4CFFA9`**, as recorded in the [current material decision](../../ASSET-PRODUCTION.md). Imported obsidian/cyan or glowing-copper descriptions remain historical proposals. Show readable occupied depth, distinct silhouettes and practical circulation; do not imply acoustic, structural or accessibility certification from illustrations.

A packet is ready for owner review when every required view and functional mapping is present, IDs and source hashes match, visual inconsistencies are resolved or clearly identified, and an independent reviewer records findings. Owner design acceptance must identify the exact packet revision. It does not establish completed geometry, texture decoding, device performance or installation.

## Coordination boundaries

AL1C3 retains GRAIN, its surrounding cluster, `source/reference-r3/**`, `web/reference/**`, comparison checks and the private review Site. Team B retains the staged pipeline in [draft PR #995](https://github.com/Spawn-Backrooms/spawn/pull/995), under [#810](https://github.com/Spawn-Backrooms/spawn/issues/810). An isolated texture/codec specimen is a proposed next delivery for that lane. Its inspected head is `be21814e08e2cecc81e3e61f38f50a38d1c50b7d`; inspect newer revisions before coordinating.

Keep this lane inside the new packet directories. Preserve the approved World/Room files, four masters, committed GLBs, generator pins, catalog mappings and runtime. Propose shared changes in the return note for a separate integration decision.

## Census and return format

The [actual catalog](../../web/assets/catalog-v1/catalog.json) has **40 candidates awaiting independent visual review**, with 120 LOD files and 64 proofs. The blueprint register has **99 adaptations required plus one GRAIN candidate pending**, and **100 proposed architecture bindings**. The separate GRAIN reference reconstruction also remains pending; its evidence does not rewrite the catalog's acceptance fields. The [coverage register](../../WORLD-COVERAGE.md) retains eight open gaps; campus, installed-room and shared-facility totals remain unknown. These cohorts overlap and must not be summed into an exhaustive remaining-artifact count.

Return the draft PR URL, base/head SHAs, changed paths, five packet links, per-packet requirement/visual-review results, unresolved owner decisions and a preservation statement. Leave production approval and installation false. The immediate outcome is five concrete design packets the owner can review, ready to guide later family revisions after the GRAIN baseline is accepted.

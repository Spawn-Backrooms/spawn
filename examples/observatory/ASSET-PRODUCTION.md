# Architectural candidate production

This increment separates three things that need different evidence: the supplied asset proposals, the newly authored geometry, and the eventual accepted room installations. The candidate library is designed to produce independent GLB files and make the modeling work inspectable. A catalog entry or a successful export does not approve a production installation.

## Inventories and evidence

| Inventory | Identity and evidence |
| --- | --- |
| Four preserved architectural masters | Existing `observatory-master/*` identities and exact bindings in [ASSET-REGISTRY.md](ASSET-REGISTRY.md). Their geometry and delivery remain unchanged. |
| 37 supplied proposals | Exact CSV rows retained in the source pack and historical `proposedAssets`. They comprise 12 kits, ten shell families, one private visual variant, eleven native hero proposals and three launchpad templates. |
| Three authored derivatives | A GRAIN restoration insert, a three-pad stage track and a five-pad stage track. Each has an explicit parent from the original CSV, independent candidate identity, design reason and LOD budgets. |
| 40 candidate models / 120 measured GLB files | The actual [candidate catalog](web/assets/catalog-v1/catalog.json) records the delivered LOD0/1/2 files, SHA-256, byte counts, measured geometry and review status. The mapping gate independently rehashes all 120 GLB files. The source plan alone is not delivery evidence. |
| 100 blueprint task-space mappings | Exact definition hashes, inputs, deliverables, acceptance text, authored spatial requirements, 325 ordered stages, 101 directed requests and proposed asset dependencies. |
| Eight atlas native references | Exact retained labels and `room_id` values, joined to art proposals without asserting installed availability. |
| Five creative fixture places | Synthetic places with their existing identities and runtime. A blueprint mapping does not replace their instance/asset acceptance. |
| Public Native Backrooms display | The retained public page states eleven public rooms. That count remains distinct from the eight atlas references and eleven art proposals. This mapping makes no inferred installation join from equal counts. |

The original registry's `not-supplied` field describes what arrived in the immutable production pack. It is retained as historical source evidence. Newly generated deliveries have their own `catalog-v1/*` identities and actual export receipts. The four original masters are not subtracted from the 37 proposals.

## Reviewable plans

[authoring/catalog-plan.v1.json](authoring/catalog-plan.v1.json) records all original source rows, reference status, explicit derivatives, expected LOD paths, budgets, issue owners and dependencies. It retains the three source reference-sheet gaps and five prompt-only families. Newly authored geometry and proof renders do not rewrite the historical source status or automatically establish likeness to an approved sheet.

[authoring/blueprint-assets.v1.json](authoring/blueprint-assets.v1.json) maps every blueprint individually. Each record contains:

- Exact typed blueprint identity, full definition hash and source pointer.
- Source district, topic, capability, workspace kind, input, deliverable, acceptance and requirements.
- An authored family selection with an explicit rationale and the original district default still visible.
- A task-specific work surface and modeled-feature requirements, with five distinct functional zones: **memory, stewardship, work, exchange and resources**.
- Every ordered stage, source role and action, contributor/evidence classification, exact optional `inputStepIds` and `manualEvidence`, and a separate proposed station identity.
- Required candidate assets, four port roles, exact directed request declarations and accountable issues.
- Explicit unknown campus/owner/installation identities and no native execution or production-approval claim.

### Task-space choices

Editorial district is useful context, but it does not by itself choose a suitable workspace. The mapping therefore uses authored topic profiles and ten explicit task overrides. All 100 definitions have their own work-surface description and feature requirements.

| Blueprint | Proposed geometry and task-space requirement |
| --- | --- |
| GRAIN-02 | Dedicated restoration derivative of the workshop family: original/checksum storage, exact mask/candidate comparison, restoration surface and accepted-master settings. Actual visual/runtime acceptance remains separate. |
| SPLICE-01 | Cinema family with a shot-planning/integration requirement: numbered shot board, exact contribution evidence and director-accepted sequence. This mapping does not substitute the preserved SPLICE master automatically. |
| PETTY-25 | Amphitheater family rather than the district's acoustic default; five ordered hearing stages, separate participant/vote records, ruling and precedent archive. The five-pad track supplies a matching unit; the exact hearing interior remains an adaptation requirement. |
| EMBER-51 | Galley family with three blind-coded trial records, pan/measurement evidence and dissenting tasting notes; all five source stages remain distinct. |
| SPLITSHEET-24 | Research family for source-linked credit claims and restricted documents; the music topic does not force an audio console. |
| BLUEICE-72 | Commerce family for tariff/calendar recomputation, with exact terms and disputed readings; the sports topic does not force a tactical court. |
| GHOSTBOX-67 | Research archive with permissions and redacted exhibit requirements. Privacy is a disclosure requirement, not authority supplied by vault geometry. |
| FLYPOST-22 | Observatory family for dated venue discovery and corrections; stagecraft classification is preserved. |

All other choices are inspectable in the JSON register. These are intentional design proposals. A generic family model does not establish that every blueprint-specific insert, workstation, interaction or camera arrangement is finished.

## Variable workflow lengths

The atlas contains **77 three-stage, 21 four-stage and two five-stage definitions**. Architectural zones and port count are independent of workflow length.

| Exact source stage count | Candidate track unit |
| --- | --- |
| Three | `derived_INT_StageTrack_3Step` |
| Four | `INT_StageTrack_4Step` |
| Five | `derived_INT_StageTrack_5Step` |

The three- and five-pad units are explicit authored derivatives of the four-pad source kit. The register preserves all 325 stage IDs, source actions and role bindings in order. It does not assign installed people or imply that placing a pad executes or accepts a stage. Exact blueprint placement and interaction remain owned by [#849](https://github.com/Spawn-Backrooms/spawn/issues/849).

Stage order does not establish an input chain. The mapping retains all 22 explicit `inputStepIds` arrays, including seven empty lists, and all 118 explicit `manualEvidence` values from the admitted source. An omitted field stays omitted. This preserves independent/blinded stages and exact joins such as EMBER-51's separate recipe trials and PETTY-25's advocate branches; the asset mapping introduces no inferred dependencies.

## Generation and validation

Run from `examples/observatory`:

```sh
# Explicitly regenerate the reviewed design registers after a deliberate source/design change.
node authoring/catalog_work/plan_catalog.mjs --write

# Validate during authoring; a missing delivery catalog is allowed only with this flag.
node scripts/check-catalog-mapping.mjs --mapping-only

# After export, regenerate the compact browser index from the exact mapping and catalog bytes.
node authoring/catalog_work/plan_catalog.mjs --write-browser-use

# Require the actual complete candidate catalog and rehash every listed LOD file.
node scripts/check-catalog-mapping.mjs

# Exercise missing-definition, wrong-identity, workflow, derivative and authority regressions.
node --test scripts/check-catalog-mapping.test.mjs
```

Ordinary checks are read-only. The source pins cover the original CSV, atlas, admitted metadata, preserved master/proposal registry, prompt/spec sources, retained public display and the explicit authored derivative definitions. A new or changed source requires a reviewed regeneration diff. The check rejects dropped definitions, stage reordering, truncated five-stage workflows, mismatched track units, changed native room IDs, dangling asset dependencies, changed request endpoints, unbounded delivery paths and unsupported approval/installation claims.

The full delivery check joins the actual catalog by exact `sourceAssetId`, checks the separate 37-source/three-derivative inventory, requires LOD0/1/2, compares each output budget to its source or explicit derivative specification, and verifies the actual bytes and SHA-256 of every listed file. Geometric payload and socket validation belong to `scripts/check-catalog-assets.mjs`; this mapping validator does not replace that independent boundary.

The compact [browser index](web/catalog/blueprint-use.v1.json) retains all 100 blueprint IDs and definition hashes, selected geometry, matching stage tracks, work surfaces, required features and eight exact native label/room-ID proposals. It pins the full mapping and actual catalog by SHA-256 and byte length. The mapping gate checks its exact deterministic derivation, including explicit unapproved/uninstalled status. This index supports atlas-to-gallery navigation without duplicating the full source-stage register in the browser.

The [world coverage register](WORLD-COVERAGE.md) now pins 16 sources and tracks 1,688 typed records and 2,714 explicit relations. Forty candidate records, 120 LOD records and 100 blueprint asset proposals preserve every dependency, all 325 stage-track bindings and eight native-art proposals. The original twelve source pins remain unchanged. The asset-mapping gap is partial; eight source/implementation gaps remain open, including authoritative campus ownership and current installation/service evidence.

The separate [kit socket contract](authoring/catalog_work/kit-socket-contract.v1.json) specifies 17 `Socket_*` frames across eleven models directly from the kit-authoring source. It pins `kits.py` and `common.py`, retains each Blender source position, and defines its root-local glTF position, identity orientation and unit scale. The payload gate compares all 51 frames across 33 LOD files, including exact node names and direct-root parentage. These kit interfaces are separate from the architectural four-port `Anchor_*` contract and the three-/four-/five-stage track anchors. Their geometry supplies no authority to receive, dispatch, settle, govern or assign participants.

The [actual asset validation receipt](qa/catalog-review/asset-validation.json) records the passing 40-model, 120-GLB and 51-socket-frame checks. The [independent kit review](qa/catalog-kit-review.json) preserves the original socket-contract finding, its source-derived remedy and the passing follow-up validation. Production approval, final visual acceptance and device/runtime qualification remain pending.

The generation implementation is retained in `authoring/catalog_work/`. `build_catalog.py` creates candidates from the shared modeling helpers, distinct family recipes and kit recipes. Preserve the source pack and original masters; generated outputs use their own catalog directory and identities.

## Executed candidate qualification

The [integration review](qa/catalog-review/INTEGRATION.md) records 273 passing source/distribution checks, six byte-identical rebuilt GLBs, material-profile rejection tests and exact workflow-input preservation. The [hosted Model Workshop qualification](qa/catalog-browser/README.md) records 21 passing browser groups and all 120 model/LOD files parsed, mounted and rendered in Chromium with software WebGL. Raw receipts, source hashes, archive digests and screenshots are retained. A short-desktop caption overlap found during independent screenshot review was corrected and verified by both measured spacing assertions and a fresh visual follow-up.

The atlas still displays proposed envelopes and links to these exact candidate GLBs in Model Workshop. Its 100 mappings remain proposals requiring accepted family/variant/interior assignments. Successful inspection and delivery do not mount accepted assets in the world or complete bespoke interiors.

## Acceptance that remains separate

Current geometry uses the approved neutral stone, natural nonemissive copper and SPAWN green `#4CFFA9` direction. The supplied pack's alternate material palette is preserved as a proposal. Material-factor GLBs must not be described as delivered trim sheets or qualified KTX2 textures unless actual texture/codec artifacts and evidence are added.

Production asset acceptance still requires suitable references or explicit design acceptance, visual comparisons at intended scales, complete interior requirements, exact socket/manifest correspondence and measured delivery behavior on supported devices. The source pack's historical gate labels do not grant that acceptance. Named campus ownership, installed resident identities, shared-facility provisioning, native disclosure and actions continue to require authoritative evidence.

Owners: [#843 asset catalog and derivatives](https://github.com/Spawn-Backrooms/spawn/issues/843), [#810 production tooling](https://github.com/Spawn-Backrooms/spawn/issues/810), [#841 visual reference acceptance](https://github.com/Spawn-Backrooms/spawn/issues/841), [#849 interiors](https://github.com/Spawn-Backrooms/spawn/issues/849), [#845 measured runtime](https://github.com/Spawn-Backrooms/spawn/issues/845), [#868 source coverage](https://github.com/Spawn-Backrooms/spawn/issues/868).

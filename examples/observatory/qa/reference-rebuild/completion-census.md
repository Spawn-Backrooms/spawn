# Observatory completion census

**The recorded remaining work includes 40 catalog candidates awaiting independent visual review, 99 blueprint-specific adaptations, and one catalog GRAIN restoration candidate still pending.** Five family-reference packets and three detail-sheet gaps also remain in the source plan. These groups overlap, so there is no defensible exhaustive remaining-artifact total.

This census is bound to public source [93a0572cdf5562eb1c248cab9017be6a91ab040a](https://github.com/Spawn-Backrooms/spawn/tree/93a0572cdf5562eb1c248cab9017be6a91ab040a/examples/observatory). The [machine-readable register](completion-census.json) lists all 40 candidate IDs, all 100 blueprint IDs, their exact recorded statuses, source pointers and input SHA-256 values. It records the eight open coverage gaps individually.

## Counts and remaining work

| Cohort | Recorded count | Remaining work and evidence |
| --- | ---: | --- |
| Catalog model candidates | **40** | All record `pending-independent-visual-review`; production approval and installation are false in these candidate records. |
| Existing catalog deliveries | **120 LOD GLBs + 64 proof images** | Every file matched its manifest byte length and SHA-256. These are existing outputs awaiting their applicable review, not missing files. |
| Original catalog proposal cohort | **37** | 12 shared kits + 10 shell families + 1 private variant + 11 native hero proposals + 3 launchpad proposals. |
| Explicit catalog derivatives | **3** | GRAIN restoration plus three- and five-stage tracks; included in the 40 candidates above. |
| Blueprint architecture mappings | **100** | Every record remains `proposed-blueprint-family-mapping`. |
| Blueprint-specific interior adaptations | **99** | Each records `blueprint-specific-adaptation-required`; workstation features remain in the linked source; stage placement and acceptance remain in the register. |
| Catalog GRAIN-02 interior | **1** | Records `dedicated-restoration-candidate; visual-and-runtime-acceptance-pending`. Included in the 100 blueprints. |
| Prompt-only family references | **5** | No supplied source sheet is recorded for these families; existing geometry is an authored concept awaiting review. |
| Additional detail-sheet gaps | **3** | GRAIN restoration, protocol hardware and workspace interior units each record `source-sheet-not-supplied`. |
| Open coverage gaps | **8** | Four `unavailable` and four `partial` records. Two additional gaps are resolved only for public-blueprint classification. |
| Preserved original masters | **4** | A separate source cohort; placement copies do not create additional accepted rooms. |

Counts derive from the [actual catalog](../../web/assets/catalog-v1/catalog.json), [catalog plan](../../authoring/catalog-plan.v1.json), [blueprint asset register](../../authoring/blueprint-assets.v1.json) and [coverage register](../../coverage/world-coverage.json). Historical `not-supplied` source-delivery fields are retained separately from actual candidate exports.

The blueprint register retains 325 ordered stages: 77 three-stage workflows, 21 four-stage workflows and two five-stage workflows. A family model, reusable stage track and room-specific adaptation can belong to the same work package; adding their counts would double-count work.

## Keep the two GRAIN records separate

The catalog candidate `catalog-v1/derived_GRAIN_02_restoration` has three LODs and four catalog proofs. Its blueprint is `blueprint:GRAIN-02`, with the exact pending adaptation status shown above.

The separate GRAIN reference reconstruction uses `web/assets/reference-r3/grain-room-r3.glb` and root `GRAIN_R3_restoration_room`. Its [review record](../../web/reference/review-record.json) remains `pending` with no recorded owner decisions, and its four CPU proof views remain independently bound. Reference-runtime or CPU qualification does not rewrite catalog acceptance fields. Neither record establishes an approved or installed room.

## Eight open coverage gaps

| Exact gap ID | Recorded status | Owner issue |
| --- | --- | --- |
| `campus-roster` | `unavailable` | [#826](https://github.com/Spawn-Backrooms/spawn/issues/826) |
| `resident-role-bindings` | `partial` | [#832](https://github.com/Spawn-Backrooms/spawn/issues/832) |
| `blueprint-asset-mapping` | `partial` | [#843](https://github.com/Spawn-Backrooms/spawn/issues/843) |
| `live-directory-and-service` | `unavailable` | [#405](https://github.com/Spawn-Backrooms/spawn/issues/405) |
| `shared-facility-topology` | `unavailable` | [#844](https://github.com/Spawn-Backrooms/spawn/issues/844) |
| `commissioning-place` | `unavailable` | [#842](https://github.com/Spawn-Backrooms/spawn/issues/842) |
| `display-groupings` | `partial` | [#844](https://github.com/Spawn-Backrooms/spawn/issues/844) |
| `source-scope` | `partial` | [#826](https://github.com/Spawn-Backrooms/spawn/issues/826) |

The resolved records are `district-membership` and `topic-taxonomy`, both `resolved-blueprint-scope`. They establish ten districts and 31 topics for the 100 public blueprint definitions. Campus ownership and installed membership remain unresolved.

Named campuses, named shared facilities and installed rooms are explicitly `unknown` with `count: null` in the coverage source. Eight native directory references, eleven native art proposals and eleven public display records remain separate identities. Twelve shared kits do not establish twelve shared facilities. Current live-service availability, qualification and accepted work also lack the required source records. The remaining-world denominator stays open until those rosters and the intended service scope are defined.

## Five packets suitable for parallel work

The existing [family-reference handoff](parallel-family-handoff.md) defines these five draft packets. This census preserves that split and adds exact catalog/blueprint joins. No team has been contacted or assigned by this census.

| Family packet | Existing candidate | Functional examples from the handoff |
| --- | --- | --- |
| Acoustic and editorial work | `backroom_07_acoustic` | `BEND-19` (4 stages), `DOGEAR-13` (3 stages) |
| Learning and argument review | `backroom_08_amphitheater` | `CONTRARY-33` (3 stages), `PETTY-25` (5 stages) |
| Kitchen trials and preparation | `backroom_09_galley` | `DAYBREAK-58` (4 stages), `EMBER-51` (5 stages) |
| Routes, maps and place records | `backroom_10_observatory` | `CHALKMARK-65` (3 stages), `FLYPOST-22` (3 stages) |
| Sport and spectator review | `backroom_11_arena` | `ROUNDBELL-75` (3 stages), `SIGHTLINE-73` (3 stages) |

Each packet uses its proposed `design-inputs/family-reference-candidates/<sourceAssetId>/` directory and returns the existing handoff items: a brief, reference views and editable sources, requirements, and review/provenance. Exact dimensions, triangle budgets, mapped blueprints and paired functional examples are recorded per packet in the JSON. These are reviewable source/design packets; their future file counts are not yet established.

The handoff reserves GRAIN/reference runtime work for AL1C3 and the staged catalog pipeline for Team B. The five packet directories keep this family-reference work separate. Their scope is linked to [#841](https://github.com/Spawn-Backrooms/spawn/issues/841), [#843](https://github.com/Spawn-Backrooms/spawn/issues/843) and [#849](https://github.com/Spawn-Backrooms/spawn/issues/849).

The three additional detail-sheet gaps remain `grain-restoration-reference`, `protocol-hardware-reference` and `workspace-units-reference`. They are recorded separately from the five family packets and do not add new model identities.

## Reading and updating this register

The JSON records the candidate and required dependency joins for every blueprint, the source adaptation status, and shared remaining acceptance text and owning issues. Its delivery check establishes byte identity only; it does not rerender files or grant visual, device, production or installation acceptance.

When accepted work changes a canonical status or source input, refresh the affected source record and then regenerate this census from the new full commit and hashes. Work on another branch or in an external system remains outside this pinned snapshot until its evidence is incorporated.

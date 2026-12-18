# Production-pack and whole-world coverage integration

Verified 6 December 2026 on Node.js **24.22.3**, from the public Observatory
baseline `172331532817e1c0954b97fe589f0c026f03e518`. This receipt covers the source
import, asset contracts and coverage foundation in the commit containing this
file. It does not qualify the full living world or a production release.

Programme: [#818](https://github.com/Spawn-Backrooms/spawn/issues/818).
Coverage: [#868](https://github.com/Spawn-Backrooms/spawn/issues/868).
Feature review: [#802](https://github.com/Spawn-Backrooms/spawn/pull/802).

## What changed

- Preserved the v2.0 production pack as immutable reference source, with an exact
  import inventory and separate review/reconciliation records.
- Added the asset registry and dependency-free geometry validation for the four
  existing master models and 37 separately identified production proposals.
- Added seven pinned coverage inputs, a deterministic generated register, a
  complete readable matrix and read-only drift validation.
- Recovered the earlier HTML demonstration as a separate historical source.
  Its named rooms and relationships are traced without executing its code.
- Added meaningful regression cases and included catalogue changes in the
  Observatory's read-only CI trigger. The checks run before dependency installation.
- Added a scoped ignore-rule exception so the versioned coverage source and data
  are included by ordinary Git publication.

The existing `web/` runtime, model bytes, appearance and illustrative behavior
are unchanged. No dependency or lockfile changes are required. Reference starter
code is not mounted as a renderer, protocol authority or service adapter.

## Source preservation

| Source | Verification |
| --- | --- |
| Supplied production ZIP | 16,845,271 bytes; SHA-256 `12bda69c46c555cb7c5cc3e3b22017987639e0a29068d30a4dc7402cdef2ea9f` |
| ZIP entries | All 68 sizes and SHA-256 values independently compared with the import manifest |
| Retained files | All 66 compared byte for byte with the original ZIP; 47 are PNG references |
| Exclusions | Exactly two generated Python bytecode files, retained in the inventory with reasons |
| Original checksums | 67/67 checksum entries accounted for; the checksum file itself is separately pinned |
| Historical canvas | 72,131 bytes; SHA-256 `1594d3b7911481591548d1c7c16ea8db157d31206394608aa523f301432c298e`; bytes match the original upload |
| Current public catalogue | Atlas and platform Git blob IDs were compared with public `main` during this integration; both match the feature baseline |
| Existing delivery model | 21,328,124 bytes; SHA-256 `e1257bc0e571653500bdd73780999f016aea67b9ac9d79499137be7c64f6d0b0`; three model parts reassemble exactly |

The pack has no newly delivered GLB, Blender, KTX2 or compiled WASM assets. All 15
LOD paths named by its five room fixtures remain absent and are reported as such.
The original source's READY, PASSED and LOCKED labels are retained as claims in
that source, with independently observed status recorded separately.

## Coverage verification

The register contains **657 typed records**, **35 typed cross-source relations**,
**12 implementation ownership profiles**, **32 issue references** and **10 owned
gaps**. It preserves the following independent source cohorts:

| Cohort | Count |
| --- | ---: |
| Blueprint definitions | 100 |
| Ordered workflow stages | 325 |
| Directed request declarations | 101: 78 blueprint targets, 23 native-reference targets |
| Native directory references / platform seeds | 8 / 6 |
| Subject districts / shell families | 10 / 10 |
| Additional proposed display groups | 2 |
| Shared kits / private visual variants | 12 / 1 |
| Native art proposals / launchpad templates | 11 / 3 |
| Source fixtures / delivered illustrative masters | 5 / 4 |
| Historical demonstration rooms / groups | 21 / 5 |
| Historical P2P / economic / firewall lines | 21 / 8 / 4 |

These overlapping cohorts must not be summed into a live-room count. Named
campuses, shared facilities, topics and installations have **unknown/null**
denominators with responsible issues. The source atlas supports 77 three-stage,
21 four-stage and two five-stage workflows; both EMBER-51 and PETTY-25 retain all
five stages. Five interior zones and four ports are independent requirements.

An independent agent review compared 586 primary records directly with the raw
JSON/CSV inputs without using the generator as its expected result. This covered
complete blueprint texts, exact hashes, ordered stages, contributor/evidence
classifications, directed request text and endpoints, native `room_id` bindings,
full seed definitions/policies, fixture manifests and asset contracts. A separate
Python literal parse of the original uploaded HTML matched all 21 historical
rooms and 33 declared demonstration relationships. The final parser robustness
changes and the source-lock baseline check were also reviewed.

The missing native discovery-taxonomy export has a historical source pointer in
[design-inputs/README.md](../design-inputs/README.md). Private source bytes and
installed membership are not part of this import. The unnamed commissioning/work
place remains a distinct requirement under #842.

## Checks actually run

From `examples/observatory`:

```sh
node scripts/check.mjs --write-report
node scripts/check-production-pack.mjs
node scripts/check-world-coverage.mjs
node --test scripts/check-production-pack.test.mjs scripts/validate-room-asset.test.mjs
node --test scripts/check-world-coverage.test.mjs
```

| Check | Result |
| --- | --- |
| Integrated committed-package check | Passed without dependency installation |
| Existing model preservation | 624,394 triangles, 16 anchors, four master bindings |
| Actual committed Meshopt decoder | 178 compressed views decoded successfully |
| Module syntax | 23 runtime/script modules checked; coverage modules are also loaded by the tests |
| Reference inventory and geometry regressions | 36/36 passed |
| Coverage regressions | 31/31 passed |
| HTTP and model-delivery smoke tests | 5/5 passed |
| Combined regression/smoke count | **72 passed**, zero failures |
| Independent source/geometry review | No blocking findings in its documented scope |
| Independent coverage review | No blocking findings after the scoped Git ignore fix and parser hardening |

The coverage cases reject missing/replaced/duplicate blueprints, changed
definition hashes, dropped/reordered/rewritten stages, altered contributor or
evidence kinds, lost/reordered/reversed requests, incorrect native IDs, stale
source pins, unknown catalogue JSON inputs, unowned mappings, invalid issue
links, identity/family conflation and stale readable output. Regeneration is an
explicit operation and never refreshes source hashes.

Machine-readable results are in [package-validation.json](package-validation.json).
The independent coverage review's exact code/data hashes are retained in
[coverage-review.json](coverage-review.json). The broader supplied starter-code
findings are in [production-pack-review.json](production-pack-review.json).

## Review limits and follow-through

These checks establish source preservation, scoped geometry consistency,
registered-source coverage and explicit ownership. They do not establish new
asset delivery, full glTF or texture-codec conformance, WebGL/WebGPU appearance,
GPU performance, physical touch behavior, Rust/WASM build success, current
directory availability, accepted peer work, custody or payment effects.

The review was performed by independent agents; it is not a maintainer approval
or an external reproduction on a deployed host. Hosted CI and DCO results belong
to the exact GitHub commit's checks and are reported separately. Public merge,
native adoption/export retention and deployment remain separate states under
#827/#861/#864. The feature PR remains a draft for the broader implementation.

The source-to-issue register remains a maintained release input. Implementing
and qualifying each place, asset, stage, shared facility and workflow stays with
its linked issue; adding a row does not close that work.

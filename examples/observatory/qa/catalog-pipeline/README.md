# Catalog pipeline qualification — #810 / PR #995

**The staged catalog pipeline is qualified as an additive candidate-build workflow.** The full build, exporter failure, fresh partial build and validation-failure cases all passed on clean source [`1a7c640caa9601ac2c0c971cb9cf61e17809f804`](https://github.com/Spawn-Backrooms/spawn/commit/1a7c640caa9601ac2c0c971cb9cf61e17809f804). This directory is the retained evidence package; adding it does not change the qualified runner, recipes or validators.

The lane started from inspected integration commit `2d2138a8afdfc8ecb1f029aaacc512f348a61786`. During qualification the integration branch advanced to `48229aa52d85e5212bf15c3594aa9dadfeeec2be`. Its twelve GRAIN presentation files were incorporated unchanged before the final run. The comparison base for this PR is that newer integration commit.

## Acceptance results

| Acceptance case | Executed result | Retained evidence |
| --- | --- | --- |
| Real complete staged build | **40 candidates, 120 GLBs, 40 editable LOD0 files**; independent geometry and mapping PASS; published to a new destination | [Complete receipt](complete/receipt.json), [independent validation](complete/validation.json) |
| Deliberate real exporter failure after output began | One actual GLB written; the second exporter call deliberately failed; no complete delivery published | [Exporter-failure receipt](exporter-failure/receipt.json), [partial manifest](exporter-failure/catalog.partial.json) |
| Deliberate subset after the complete build | One candidate / three LODs plus one editable file; fresh partial manifest; no stale full manifest and no promotion | [Partial receipt](partial/receipt.json), [partial manifest](partial/catalog.partial.json) |
| Corrupted second real complete export | A recorded byte mutation after a new 120-GLB export was rejected with `DELIVERY_DIGEST`; no promotion | [Validation-failure receipt](validation-failure/receipt.json), [qualification case and diagnostic](qualification.json) |
| Prior complete delivery intact | Complete directory inventory and digest unchanged after every later attempt | [Four-case qualification report](qualification.json) |
| Occupied destination and publication race | Empty directory, file, live/dangling symlink and late-created destination refused; actual no-replace rename exercised | [Python test log](local-checks/python-tests.txt) |
| Protected output and editable overlap | Resolved symlinks, checkout ancestors/descendants, catalog/log/receipt/temp collisions and external editable destinations refused before Blender | [Python test log](local-checks/python-tests.txt) |
| Recovery and receipt integrity | Process-group timeout/interruption, ignoring descendant, post-rename interrupt, source/validator drift, parent movement and damaged inventory covered | [Python test log](local-checks/python-tests.txt), [review and corrections](REVIEW.md) |
| Existing source and delivery preserved | **1,505 existing tracked files** outside the two allowed documentation/CI files match the integration base; **642 Observatory files** additionally SHA-256 inventoried | [Preservation report](preservation.json) |

The four real cases are separate from the focused test fixtures. **36 Python tests and six Node tests passed.** Python orchestration fixtures are explicitly synthetic where they replace the exporter/validator; the real qualifier uses Blender exports and the actual independent Node validator.

## Reproduction result

The new complete build contains **40,519,964 GLB bytes**. All 120 files passed the existing binary geometry, identity, LOD, material-factor, socket, hash and exact-inventory checks. The mapping validator joined all **100 blueprint definitions, 325 stages and 101 directed requests** to the staged candidate manifest without rewriting the committed browser projection.

**112/120 GLBs reproduce byte for byte.** The eight files below differ in triangle index serialization:

| Candidate | Differing LODs |
| --- | --- |
| `AGENT_Rig_Pack_3Bots` | 0, 1, 2 |
| `backroom_10_observatory` | 0, 1 |
| `native_RAVEL_12` | 0, 1, 2 |

The [per-file geometry comparison](geometry-comparison.json) confirms exact vertex attribute payloads/descriptors, nodes/transforms, scenes, materials, anchors and measured fields. The oriented triangle multisets also match, preserving winding and multiplicity. This explains the examined index-order differences; it does not relabel those files as byte-identical. The retained [comparison method](compare_glb_geometry.py) uses no geometric tolerance or position rounding.

The catalog manifest is not byte-identical. This run requests **zero proof renders** and leaves the **64 delivered proof images** intact. No `.blend` byte-reproduction claim is made: the retained catalog has no delivered editable-file baseline. New editable files receive inventory, header, size and hash checks, not independent reopening.

## Exact protected identities

| Input | Verified SHA-256 |
| --- | --- |
| Approved world image | `b0f434b8804c4967f6d27c76ac888911f00e4cbe42cfbd4d03c451b4480ec78b` |
| Approved room image | `c0d0ed0a2322126fa99104f33989c542c5d4ba945687f7c781694d12bb766c79` |
| Three-part original-master assembly, 21,328,124 bytes | `e1257bc0e571653500bdd73780999f016aea67b9ac9d79499137be7c64f6d0b0` |

The generator, recipe source pins, original masters, committed catalog and all AL1C3-owned GRAIN/reference inputs match the reconciled integration base. [The preservation method](preserve_sources.py) is read-only and checks the actual Git blob identities plus SHA-256 inventories.

## Commands and environment

From `examples/observatory`, reproduce the qualified complete build with one command:

```sh
python3 authoring/catalog_pipeline/run_catalog.py \
  --out /tmp/observatory-catalog-qualified-v1 --save-blend editable
```

Use a new output directory name. The qualified environment used Blender **4.3.2**, Blender Python **3.13.5**, wrapper Python **3.12.16**, Node **24.22.3**, and the retained bundled glTF exporter with no compression. The full run's tool and source identities are recorded in its receipt.

The [pipeline guide](../../authoring/catalog_pipeline/README.md) also supplies the four-case real qualification command. It requires a fresh external parent directory and a new report directly inside it. The qualification harness adds faults only in its own process; the production runner exposes no fault-injection option.

Additional local gates on the qualified source passed:

- [Package delivery checks](local-checks/package-check.txt).
- [Vendor integrity: all nine runtime files and notices](local-checks/vendor-check.txt).
- [Dependency audit: zero vulnerabilities](local-checks/dependency-audit.txt).

The focused tests are wired into the existing delivery CI job in a separate integration commit. Existing browser jobs and their deadlines remain unchanged. The live [PR checks](https://github.com/Spawn-Backrooms/spawn/pull/995/checks) identify the tested PR head; browser checks exercise the preserved runtime and delivered catalog, while the new staged exports are qualified by the independent binary validator.

## Evidence retention and limitations

[evidence-index.json](evidence-index.json) maps original attempt locations to the files retained here. Receipts preserve their original bytes and absolute execution paths. Full process logs are retained as deterministic `.log.gz` files; the index records both compressed identities and the exact uncompressed hashes used by the original receipts. The temporary output directories are not required to read this evidence or repeat the documented build. GLB and editable outputs are not duplicated into this PR; their identities are retained individually.

The [earlier four-case run](prior/qualification-12910c4.json) belongs to source `12910c4`, before the final qualification-path and descendant-process fixes. It remains historical evidence, not the final runner qualification. [REVIEW.md](REVIEW.md) preserves the observed failures, corrections and test scope.

Publication is one Linux `renameat2(RENAME_NOREPLACE)` operation. Atomic visibility is not a power-loss durability guarantee. The operating model is a trusted local checkout and private staging, not isolation from hostile processes with the same user's access. A receipt under a staging path is never a published delivery, even if generation was complete.

All outputs remain authored candidates. This work does not set production approval, installation or texture-codec qualification. The separate texture specimen, reference fidelity, browser render parity, physical-device budgets and review Site remain outside this first pipeline PR.

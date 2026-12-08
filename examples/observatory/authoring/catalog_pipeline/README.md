# Staged catalog production

This is the supported entry point for new catalog builds under [#810](https://github.com/Spawn-Backrooms/spawn/issues/810). It wraps the retained Blender 4.3.2 generator, independently validates a complete candidate catalog, and publishes it to a new versioned directory. It does not edit the delivered catalog, its source pins, the original masters, approved references, GRAIN, or the review runtime.

## Build a complete candidate version

From `examples/observatory/`, with Python **3.10 or newer**, Node.js 24 and Blender **4.3.2** available:

```sh
python3 authoring/catalog_pipeline/run_catalog.py \
  --out /tmp/observatory-catalog-qualified-v1 \
  --save-blend editable
```

Use a new destination name for every attempt. Its parent must already exist outside the repository. An occupied destination, including an empty directory or dangling symlink, is refused. There is no overwrite, force, resume, or in-place regeneration option.

This command is the qualified geometry/export profile: all **37 source proposals and three explicit derivatives**, all three LODs, and one editable LOD0 file per candidate. It does not render proofs. The committed 64 proof images remain unchanged. To request fresh CPU Cycles proofs explicitly, add `--render` and, if wanted, the retained generator's `--render-views`, `--extra-views-assets`, `--width`, `--samples` and `--threads` options. A new proof run needs its own evidence; the geometry qualification does not claim proof-render reproduction.

The result is one directory:

| Path within the new version | Contents |
| --- | --- |
| `catalog/` | The generator's exact catalog and GLB/proof inventory; no pipeline metadata is added here |
| `editable/` | Optional LOD0 `.blend` files |
| `receipt.json` | Source commit, recipe and validation identities, tools, scope, processes, output hashes and outcome |
| `validation.json` | Independent geometry and source-mapping checks; individual byte comparisons with the retained delivery |
| `logs/` | Blender and independent validator output |

`--save-blend` names a **child inside the same delivery bundle**, preferably `editable`. An absolute path is accepted only if it resolves inside that bundle. Separate external editable destinations are rejected: catalog and editable files must become visible in the same atomic publication. Editable output cannot equal, contain or sit inside `catalog`, `logs`, or the receipt/validation files and their temporary paths.

## Publication and protection guarantees

1. The runner resolves output paths before launching Blender. It rejects output that is inside, equal to, or an ancestor of the checkout, including paths resolved through symlinks. Both catalog and editable destinations receive this protection. This intentionally protects more than the historical generator's source-pack-only guard.
2. All generation starts in a fresh, private, mode-0700 sibling staging directory. A previous delivery is never reused. The retained catalog's eight source pins must still match the actual recipe, CSV, derivative and font bytes before Blender runs and before publication. Validation implementation inputs are also recorded and rechecked.
3. The runner distinguishes full scope, deliberate subsets, and failure. A zero Blender exit without the expected manifest and exact requested identities is a failure.
4. Complete builds run the existing independent binary geometry validator and the existing source-to-candidate mapping validator against the staged catalog. The adapter does not rewrite or repin either validator or the browser projection. Binary geometry, bounds, identity, material profile, sockets, LOD budgets/order, hashes, and exact output inventory remain required.
5. After validation, source and output hashes are checked again. The complete bundle is then exposed with Linux `renameat2(RENAME_NOREPLACE)` through a pinned parent-directory descriptor. If another process occupies the destination after preflight, publication fails without replacing it, even when it is an empty directory.
6. A receipt with `status: validated` is published **only when the bundle exists at its recorded destination**. The same receipt under its recorded staging path is not a published delivery. The CLI returns `status: published` and `promoted: true` after the atomic move. This location rule also covers a process dying at the exact publication boundary.

This version requires Linux with `renameat2` support. Unsupported platforms and filesystems fail closed; there is no ordinary-rename fallback. Atomic visibility and no replacement are the guarantees. This is not a claim that every payload is durably flushed against power loss.

The supported operating model is a trusted local checkout and private staging directories. Do not concurrently edit their contents or move their parent directories while a build runs. Source/output drift and parent identity changes prevent promotion; failure diagnostics use the held staging descriptor. The runner is not a sandbox for hostile code or another process with the same user's filesystem access.

## Partial builds and recovery

For a bounded probe:

```sh
python3 authoring/catalog_pipeline/run_catalog.py \
  --out /tmp/observatory-port-probe-v1 \
  --asset PORT_IN_ReceiptAirlock --save-blend editable
```

The CLI returns `status: partial`, `promoted: false`, and the unique staging path. Its fresh `catalog.partial.json` cannot inherit an old `catalog.json`. Partial generation exits zero because the requested export succeeded, but it is **not a complete, independently qualified delivery**. The complete validator is intentionally not weakened to accept subsets. Automation must read the outcome, not treat process exit zero as a full-catalog publication.

Exporter errors, missing/mismatched manifests, source drift, validation rejection and publication conflicts exit nonzero. The stage remains available with the failure receipt, any outputs already written and diagnostic logs. Even a rejected output symlink cannot suppress the failure receipt; an inventory error is recorded separately. Preflight rejection happens before staging, so its machine-readable CLI diagnostic is the evidence for that refusal.

Timeouts and controlled SIGINT/SIGTERM interruption terminate the active child process group and retain diagnostics. Uncatchable termination, a machine crash or loss of filesystem access can leave the last in-progress receipt. Never promote such a stage by hand. Start a fresh attempt at a new destination and retain the old stage until its diagnostics have been reviewed. If an interruption is observed immediately after the atomic move, the runner checks the directory identity and reports that publication already committed.

## What the evidence means

The retained source pin is **not changed** to make the historical GLBs appear to come from this wrapper. The wrapper records its own source identities separately. It also records the source commit and dirty worktree status; final qualification should be run from the intended committed revision.

`validation.json` compares actual output GLB bytes with actual retained delivery bytes and lists every match and difference. A geometry validation pass does not imply byte-identical reproduction. Manifests and proof images have separate comparisons. Missing, unrequested proofs are explicitly counted as not reproduced.

Editable output is checked for one file per requested ID, a Blender header, byte length and hash. It is not independently reopened in this qualification, and the retained catalog has no delivered `.blend` baseline against which to claim byte identity.

All results remain authored candidates. `productionApproved`, `installed` and texture-codec qualification stay false. This PR does not qualify textures, KTX2, visual fidelity, browser performance or device budgets.

## Focused tests and real failure qualification

Fast filesystem/process-boundary and validator tests:

```sh
python3 -m unittest discover -s authoring/catalog_pipeline -p 'test_*.py' -v
node --test authoring/catalog_pipeline/*.test.mjs
```

Python recovery tests use explicitly synthetic exporter/validator fixtures while exercising actual directory publication. Node tests use copied retained GLBs to test the independent validator. Neither is evidence of a Blender rebuild.

The real qualification harness executes two full Blender builds, one deliberately failed exporter attempt, and a fresh subset after the first full delivery:

```sh
mkdir /tmp/observatory-pipeline-qualification-v1
python3 authoring/catalog_pipeline/qualify_pipeline.py \
  --output-parent /tmp/observatory-pipeline-qualification-v1 \
  --report /tmp/observatory-pipeline-qualification-v1/qualification.json
```

The exporter probe calls the retained generator and deliberately raises on its second actual GLB export. The validation probe flips one byte after another real complete export and requires the actual independent validator to reject it. These faults are confined to the qualification harness; the normal runner exposes no fault-injection option. The harness records source identities and verifies the first full delivery's complete file inventory remains byte-identical after each attempt. Its output and report paths must be new. No report can turn an earlier failed attempt into a pass.

Retained execution evidence belongs in `../../qa/catalog-pipeline/`. Existing package and browser gates retain their commands, deadlines and acceptance boundaries. The small CI integration adds the focused tests to the delivery job separately from the runner implementation.

## Historical raw-generator limit

`authoring/catalog_work/build_catalog.py` remains byte-for-byte unchanged because the delivered catalog pins it. Invoking it directly still allows reuse of an output directory, can leave an old complete manifest after partial/failed generation, and does not provide this wrapper's editable-output protection or transactional publication. Direct raw-generator invocation is a historical recipe interface, **not the supported delivery workflow**. Existing master recipes and their historical reproduction instructions are separate from this catalog entry point.

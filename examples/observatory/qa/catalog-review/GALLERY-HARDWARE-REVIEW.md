# Catalog source and hardware review

**Candidate visual review is partial. Production approval remains pending.** The independent source review found four gallery defects, and the final frozen source addresses those mechanisms. Direct inspection of 14 actual exported-model hero renders confirms distinguishable hardware functions and three-, four- and five-stage geometry, with the visual follow-ups below still open.

The exact review inputs, proof hashes, observations and scope are retained in [source-and-hardware-review.json](source-and-hardware-review.json). They identify the reviewed working-tree bytes against base commit `cfc341acdebaa52ec2af63dc41b40a72b345b8d3`; they do not claim that the uncommitted increment was already part of that commit.

## Independence and evidence

The reviewer did not author the gallery UI or the kit recipes. The same reviewer authored the 26 family recipes and the new browser runner, so neither receives independent approval from this receipt. Family visual review, export validation, the runner's independent review and actual browser qualification have separate evidence.

The 14 inspected images are the 12 source kit hero proofs plus the three-stage and five-stage derivatives. Each is a 512 × 512 image produced by reimporting the exported detailed GLB. Viewed scratch images were checked byte-for-byte against the delivered, hash-pinned copies. This review covers those actual images; it does not establish every view, every detail level, physical-device behavior or formal accessibility conformance.

## Before / After / Why

| Area | Before | After | Why |
|---|---|---|---|
| Proof replacement | A slower prior view could overwrite the latest requested view, or remain visible after a replacement failed verification. | A separate generation and abort controller reject stale work, and the image is cleared before replacement. | The selected view and displayed source image must retain the same identity. |
| Viewer lifecycle | Delayed initialization or parsing could finish after cleanup or context loss. | Page and lifecycle generations gate creation; disposed engines reject work; late parsed scenes are discarded. | Resource cleanup and proof fallback must survive asynchronous completion. |
| Rejected navigation | An invalid saved identity or setting could leave previous work active and leave no initial results for recovery. | Invalid navigation cancels current work, clears verified geometry and downloads, and retains the model list. | A rejected URL must not present a prior model as its successful result. |
| Keyboard selection | Rebuilding the result list removed its focused button. | The focused source identity is restored to the replacement button. | Arrow, Home and End navigation must continue after activation. |

These are conclusions from re-reading the frozen implementation. The local environment could not launch Chromium, so the corresponding browser race, navigation and keyboard assertions remain unexecuted here.

## Source and identity boundaries

The mapping shared by the atlas and model workshop has its own exact byte pin and references the catalog digest. Blueprint links require the same definition identity and hash; native links require the same source label and room ID. The UI continues to describe these as proposed uses, with blueprint-specific adaptation, visual acceptance and installation unresolved.

Kit sockets are listed from the verified GLB nodes after the bytes and root identity pass inspection. Their inventory is separate from the manifest's room and stage anchors. The new browser runner checks actual mounted node names and requires every mounted `Socket_*` to appear in the inspector.

The runner also follows GRAIN-02, both five-stage definitions and CLIPS-00 through the atlas, actual candidate geometry, stage-unit links and return navigation. Those authored checks are a qualification plan until an actual browser run executes them.

## Retained visual follow-ups

| Item | Observation | Required follow-up |
|---|---|---|
| Firewall emitter | The optical strip is partly buried by the tapered lower column. Its constant depth intersects the widening body. | Make the strip follow the sloped face in a later authored revision, then regenerate and validate all affected LODs and proofs. |
| Small labels | The retained hero views do not establish readable IN, UNKNOWN and small declaration labels at 512 pixels. | Inspect dedicated front/detail views and actual gallery zoom before accepting placement, contrast and readability. |
| Hardware reference details | The candidate simplifies the ECON / NO FIAT / t_bind inscriptions, per-ledger colors, segmented provenance rings and amber quarantine treatment. | Resolve the source interpretation choices in production review. Geometry and color remain unbound to settlement, funding or permission. |

These remain production work under [#843](https://github.com/Spawn-Backrooms/spawn/issues/843). The frozen candidates preserve the known state for review; this receipt does not silently approve or revise them.

## Actual local browser result

[local-browser-attempt.json](local-browser-attempt.json) retains the executed attempt and all 232 input hashes. Playwright **1.62.1** loaded, but the Chromium wrapper exited **127** because `/usr/lib/chromium/chromium` was absent.

- Result: **FAIL**, with one fatal launch failure.
- Actual browser started: **false**.
- Functional cases executed: **0**.
- Candidate/LOD renders executed: **0 / 120**.
- No browser screenshot or browser behavior pass is claimed.

The hosted run must execute the source-pinned runner against the final integration head. The subsequent integration review adds a parser-failure recovery case, bringing the runner to 21 functional case groups alongside 120 separate model/LOD records. This original review and failed local attempt retain their historical source hashes; the later integration review identifies the corrected inputs. Passing source preflight does not count as rendering a model.

# Workshop texture qualification evidence

**The complete local and CI texture suites pass on clean implementation commit `253d095bf4f479b706fbe190f880b7277c4a47b0`: 34 groups, zero failures in each environment.** The CI artifact was downloaded and its ZIP SHA-256 verified. All twelve model-render PNGs are byte-identical between the local run and CI; their complete input-hash sets also match.

All eighteen CI jobs passed at that implementation head: six Observatory jobs, eleven repository checks and DCO. The evidence-only follow-up commit retains these receipts without changing any of the 84 qualified input files.

This is the separate texture delivery in [draft PR #1008](https://github.com/Spawn-Backrooms/spawn/pull/1008), following the catalog pipeline in [draft PR #995](https://github.com/Spawn-Backrooms/spawn/pull/995). It remains a production-pipeline candidate under [#810](https://github.com/Spawn-Backrooms/spawn/issues/810). Neither PR merges the Observatory integration branch or installs/deploys these materials.

## Source and deliverables

| Item | Qualified value |
| --- | --- |
| Integration base inspected and preserved | `3843247160cd7261312b5dc03348876e47fa60f1` |
| Source implementation commit | `01871002d9fdac80b50e7512d5de127237223a5b` |
| Separate workflow/notices integration and qualified source | `253d095bf4f479b706fbe190f880b7277c4a47b0` |
| Manifest SHA-256 | `5d843476cb88583754e35cc11e27caac5d3a744cb7bb4640160d1c0019e26bd7` |
| Copied asset | `catalog-v1/backroom_01_workshop` |
| Exported geometry variants | Three original LODs × PNG/KTX2 = six GLBs |
| Textures | Four procedural sets, fourteen PNG masters and fourteen KTX2 files |
| Dimensions and mip chain | 256 × 256, nine levels down to 1 × 1 |
| Authoring/conversion | Blender 4.3.2; KTX-Software 4.4.2; UASTC quality 4, Zstd 18, one thread, box mip filtering |
| Browser/runtime | Playwright 1.62.1; Chromium 151.0.7922.34; Three.js 0.180.0 |
| Actual graphics path | WebGL2, SwiftShader, ASTC 4 × 4 |
| Production / installation / hardware-device approval | All false |

The build ran before the implementation commit. Its receipt honestly records base HEAD `3843247` and `workingTreeChanged: true`, alongside exact hashes of the actual generator, recipe, editable-source script and encoder settings. Those inputs match the committed implementation. It is not relabeled as a clean-commit build. The complete subsequent browser runs used clean commit `253d095`, and static/CI validation verified the committed payloads.

## Measured result

| Measure | PNG baseline | KTX2 delivery |
| --- | ---: | ---: |
| External texture download bytes, shared across the LODs | 212,114 | 203,105 |
| Texture upload allocation, complete mip chains | 4,893,336 bytes, RGBA8 | 1,223,712 bytes, actual ASTC mip payloads |
| Three geometry-bearing GLBs combined | 1,528,264 bytes | 1,530,184 bytes |

The upload allocation is approximately 75% lower for the measured ASTC target. The external texture download reduction is approximately 4.25%. These are different measures. No driver-resident VRAM or hardware-device budget is asserted.

| LOD | Exported triangles, unchanged | Visible rendered triangles | Draw calls |
| --- | ---: | ---: | ---: |
| 0 | 12,440 | 12,428 | 119 |
| 1 | 3,848 | 3,836 | 94 |
| 2 | 844 | 832 | 49 |

The twelve collider triangles remain in each original geometry payload and are hidden by the inspection fixture. Bounds, camera, visible triangles and draw calls agree within every PNG/KTX2 pair. The two inspection distances are 16.072 m and 25.715 m from the same center and direction.

- Worst base-level texture error: RGB RMSE **0.72943**, maximum channel error **3**, in 8-bit code values. Fixed limits are 4 and 32.
- Worst matched model error: RGB RMSE **0.24643**, maximum channel error **14**. Fixed limits are 5 and 64.
- Both paths produce the panel emission's correct 1 × 1 mip `[21,92,58,255]`, matching the independently calculated linear-light mean after quantization.
- The constant `#4CFFA9` calibration survives the sampled mip levels; normal and ORM maps remain linear data. All actual material maps are required after GLTFLoader completes.
- Actual normal, roughness, metalness, occlusion and emission toggles produce measured material responses. Copper remains nonemissive. Separate alpha coupons verify cutoff/endpoints and straight-alpha interpolation without changing the workshop's OPAQUE profile.
- Missing/truncated resources, unsupported formats and references, invalid texture indices, actual decoder faults and recovery are exercised. A failed load clears the mounted specimen.

![Qualified KTX2 workshop at LOD0 and the near inspection distance](browser/lod0-distance1-ktx2.png)

The matched [PNG baseline](browser/lod0-distance1-png.png), all six paired views and the inspection-page capture are retained in `browser/`. See [REVIEW.md](REVIEW.md) for the visual scope and the distinction between this technical specimen and approved-reference fidelity.

## Evidence map

| Record | What it establishes |
| --- | --- |
| [browser/texture-browser.json](browser/texture-browser.json) | Complete 34/34 local run, clean source HEAD, exact input hashes, actual format/mips/allocations, pixel differences, material responses, faults, timings and captures |
| [ci/texture-browser.json](ci/texture-browser.json) | Complete 34/34 run from the separate CI checkout at the same head |
| [ci/artifact.json](ci/artifact.json) | Verified CI ZIP identity and the twelve captures reproduced byte-for-byte locally |
| [ci/checks-253d095.json](ci/checks-253d095.json) | All eighteen completed CI jobs and their workflow-run URLs |
| [static-validation.json](static-validation.json) | Exact 35-file inventory; all 28 texture files; six models; independent original geometry inspector; PNG decoding and Zstd expansion |
| [build-receipt.json](build-receipt.json) | Actual tools, source identities, commands, fourteen warning-free Khronos validations and 37 generated output identities |
| [editable reopen report](../../authoring/texture_specimen/editable/reopened.json) | Separate Blender reopen; fourteen packed PNG byte identities/color spaces and five textured material graphs |
| [reproduction-comparison.json](reproduction-comparison.json) | Fourteen PNGs and six GLBs are byte-identical between builds; only twelve KTX2 files changed for the corrected mip filter |
| [preservation.json](preservation.json) | 1,508 existing tracked files preserved against the base, 645 Observatory SHA-256 identities, exact approved-reference hashes and reconstructed three-part master hash |
| [local-checks/](local-checks/) | 20 Node tests, 14 Python tests and the complete passing browser console record |
| [trials/](trials/) | Failed browser/encoder attempts, original Lanczos manifest and KTX2 payloads, matched failure images and isolated correction probes |

The original approved world/room files and reconstructed masters retain the exact hashes required by the handoff. The only changed existing paths are `.github/workflows/observatory.yml` and `examples/observatory/THIRD_PARTY_NOTICES.md`; all specimen sources, payloads, runtime and evidence are additive. GRAIN, reference comparison, original catalog and the private review Site are unchanged.

## Failure history

The first browser trial reported 32 passing groups and two failures. Its maximum near-view error was 66 against the fixed limit of 64, and its source-freeze check detected a concurrent authoring edit. On the same payloads, stable mesh draw ordering reduced that maximum to 25. The final corrected payload and unchanged-source run reduce the worst maximum across all views to 14.

A separate lossless filter probe demonstrated that Lanczos4 biased sharp emissive coverage: `[25,102,65,255]` at 1 × 1 versus the source's expected `[21,92,58,255]`. Box filtering reproduced the expected result. The original error tolerances remain unchanged, and additional mip-mean/constant-color checks now enforce this property.

A concurrent authoring attempt timed out during encoding. The failed receipt and log are retained; the prior complete bundle was not overwritten. The successful build ran sequentially, with the original 180-second process limit. The browser's 15-minute limit and all existing Observatory gates are also unchanged.

`trials/` records are diagnostics from before the implementation commit, not substitute clean-head passes. The final disposition comes from the completed `253d095` receipts. Full build logs are retained as deterministic gzip files, with their original byte lengths and SHA-256 identities recorded separately.

## Reproduce

Use the commands in the [specimen authoring guide](../../authoring/texture_specimen/README.md). The core build command is:

```sh
python authoring/texture_specimen/build.py \
  --ktx /ABSOLUTE/SCRATCH/texture-tools/KTX-Software-4.4.2-Linux-x86_64/bin/ktx \
  --out /ABSOLUTE/SCRATCH/new-workshop-texture-build
```

Run from `examples/observatory` after the documented encoder bootstrap. The destination must be new and outside the checkout. Then run the independent static validator and the pinned browser suite; a successful export alone does not claim browser or production qualification.

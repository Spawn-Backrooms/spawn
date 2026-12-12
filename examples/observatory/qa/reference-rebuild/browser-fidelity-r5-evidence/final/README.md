# Selected R5 browser evidence

Implementation `ad8057929abb59578ee995a4dca566ff0b2a6b9f` passed all five Observatory jobs and the independent four-view inspection. It is the selected engineering review candidate. Owner visual acceptance remains pending.

- [Passing workflow](https://github.com/Spawn-Backrooms/spawn/actions/runs/47988771209)
- [Artifact containing all 14 actual PNGs](https://github.com/Spawn-Backrooms/spawn/actions/runs/47988771209/artifacts/16135737780)
- Artifact ZIP: 10,698,603 bytes; SHA-256 `d119049a62d85e2cc4c1463f2d519e0abb3abf2a9f8253cae14f081a1b7225fd`.
- Exact unmodified JSON receipt: SHA-256 `6ca4e78e78624dbee3b0678f95272e5394456fced56d564a93a954b68834421c`.
- Render input: `8ed963c96327865f7c5bab320a588051b2e0193598079228cda5f7a22b4fd08e`.
- Browser input: `0f464b0c546ec559b2a1e25f11a612ef16eebeb0c173f0d230cec7ad638ce45f`.

The exact receipt records 18 groups passed, zero failures, and zero cleanup/page errors or outbound service requests. Every downloaded PNG byte length and SHA-256 matched the receipt. All actual images are retained in the private review source alongside the two rejected browser trials and older captures.

## Actual runtime observations

Chromium 151.0.7922.34 used WebGL2 through ANGLE/SwiftShader with Node v24.22.3. The actual run took **365.180 seconds**, with maximum readiness **19.873 seconds** and maximum capture **396 milliseconds**. The preceding full-resolution bicubic trial took 617.078 seconds. These are individual observed software-rendered runs, not a controlled hardware or physical-device performance benchmark. All existing time limits remain unchanged.

Exactly two eligible authored glass material clones compiled `authored-thin-glass-trilinear-existing-lod-v1`. Material values remained roughness 0.035, transmission 1, IOR 1.46 and zero volumetric thickness. The current-frame Room and Neutral samplers measured 1280 × 720; the narrower Room comparison measured 676 × 380 inside a 676 × 423 canvas. These are observations of actual draw uniforms and targets, not just requested property values. Master glass is excluded by the explicit asset-ownership gate. The shader changes the sampling kernel while retaining the original roughness/IOR mip-level calculation, tint and reflective BRDF.

## Independent visual finding

The frosted-glass blocker is resolved for this review candidate. World and Room recover separate shelf dividers, case edges and labels, desk boundaries and chair structure. Neutral preserves the lantern chair back/arms and separates the GRAIN side partition, monitor and desk contours. The central open bay and Interior remain unobstructed. The Interior PNG is byte-identical to both preceding R5 browser trials, with no renewed frame obstruction or large virtual-emitter image.

Glass remains darker and slightly softer than the former nearly invisible alpha treatment; small or distant interiors still lose some fine detail. Repeated slab/window/tower patterns, procedural concrete/roof patterns and the diagrammatic appearance of some connections remain broader fidelity findings. No further glass sharpening is indicated by these four captures. This review does not assert CPU/browser pixel equivalence or physically validated glazing.

| Fixed view | Actual PNG SHA-256 |
| --- | --- |
| World | `acd06e47c4cfd06e2943570d3c4f4b0cae39b930b6d7a7c54cf876b0c13c4b1e` |
| Room | `59a1779c8b2d0c07d4ca4c28c76f04260245cd1e182a3bbcaf8670347e01363a` |
| Interior | `67ddaeeb97290e97ce7bf756980f755551543dfeeb2649c01a41d00c73b8550a` |
| Neutral | `44a7d3b6f0cdd58a72d8d63e6659b8038bcffdfb43a18185da2f8998b099ab2f` |

The selected evidence entry records technical qualification only. The owner decision history remains unchanged, `visualStatus` remains `pending`, and production approval and installation remain false. The final evidence-only delivery commit and matching private Site publication are tracked in [draft PR #802](https://github.com/Spawn-Backrooms/spawn/pull/802).

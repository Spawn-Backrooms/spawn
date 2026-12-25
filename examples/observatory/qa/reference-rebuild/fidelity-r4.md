# Revision four visual fidelity pass

> Historical revision-four fidelity record. See [revision five](fidelity-r5.md) for the current glazing and service-recess changes and their qualification.

This is a comparison candidate, with visual acceptance pending. The exact two approved reference files and all four original architectural masters remain unchanged. The previous published revision and its browser fixes remain the preservation baseline.

## Inspected changes

| Before | After | Why |
| --- | --- | --- |
| Repeated broad window boxes and thin vertical stacks | Distinct solid service volumes, narrow halls, slit-window duplexes, cantilevers and occasional glazed studios | Gives principal clusters a clearer solid–void hierarchy and more varied silhouettes |
| Cloudy bright concrete | Fine neutral cast texture, small physical joints, reveals, drip edges and service details | Keeps material scale legible without relying on a broad green wash |
| Gray-looking archive and lantern panes | Real shelves, perpendicular work surfaces and cabinet depth visible through thinner glass | The original flat appearance came largely from blank walls behind the panes |
| Tiny scattered far fragments | Coherent middle-distance groups and a larger lower-center cluster | Establishes distinct near, middle and far architectural layers |
| Hidden pyramid and crown forms | Explicit master wrappers compensate authored offsets and expose recognizable profiles | Preserves original geometry and materials while improving placement |
| Narrow distant work tubes | Exact sampled tubes with a depth-tested continuous line core in WebGL | Keeps work links legible at comparison scale and distinct from sagging copper |
| Unshadowed, green-tinted browser lighting | Neutral hemisphere, bounded analytic reflection panels, cached key shadows and scene-declared practical lights only on browser placement copies | Restores surface separation and reflection cues without replacing master materials |

All four final CPU outputs have been inspected. World and Room were compared against both approved references and the previous candidate: the revised hierarchy, furnished near studios and original pyramid are visible. Interior retains the restoration and review desks, archive shelves, chairs, partition, floor, ceiling services and clear circulation. Neutral exposes cast texture, real reveals, the side entry and interior furniture without atmospheric fog. These observations identify a material improvement from the previous candidate; they do not grant owner visual acceptance.

## Geometry evidence

The shared scene has 97 explicit placements: one GRAIN room, 82 instances of six reusable kit roots and 14 placements of the four preserved master roots. These are not 97 bespoke accepted rooms. It contains 30 straight green work links and 27 sagging copper strands, with 1,383 committed route points.

The two new GLBs and all three authored textures reproduce byte for byte in a fresh Blender process. All 60 work-link endpoints match exported socket ancestor transforms plus placement wrappers within 0.00001 m. The three selected lantern usable interiors contain no intruding external mesh triangles or enclosed external vertices; that bounded check is not a collision-free claim for the entire cluster. See `route-bindings.json`, `studio-clearance.json` and the source asset validation/reproducibility receipts.

## Remaining fidelity limits

The reference remains richer in fine service architecture, irregular detail, reflected light, atmospheric variation and cinematic lighting. Six reusable kit types remain visible as a family, including a repeated slab/slot rhythm in upper hubs. The long bright work connections can dominate the dark architectural masses. Near glazing has restrained reflection and directional cues compared with the approved room reference. These are specific remaining appearance gaps, not an owner acceptance pass.

The first revision-four Interior export was rejected during independent inspection because archive boxes and chair/under-bench detail were darker than the previous candidate. An Interior-only broad neutral front environment panel and exposure adjustment restored their separation in a diagnostic render. Geometry, practical lights, camera position and every other view's lighting remained unchanged. The delivered source receipts identify the corrected final exports; fine noise in shaded CPU surfaces remains a limit.

The current work is an authored architectural slice; it is not a completed campus, live work-state view, production approval or installation.

The CPU proof and WebGL renderer share exact geometry, placement wrappers, route samples, fixed cameras and environment-field parameters. Their lighting engines still differ: the browser combines hemisphere and environment lighting, while Cycles uses the environment and indirect transport. Neither source identity nor a passing CI result establishes pixel parity or owner visual acceptance.

The prior browser timing fix, all 18 reference qualification groups, exact-artifact Back/reload checks, focus restoration, corrupt-input refusal and existing journey/atlas/catalog gates remain required. The current commit’s Actions artifacts and PR record carry browser qualification; no browser pass is inferred from these CPU images.

## Browser lighting correction

The first revision-four browser captures exposed 37 inherited, unbounded green fixture lights across the 14 original-master placements, in addition to the six declared warm practicals. The comparison disables only those copied light nodes. Original master files, light definitions, material properties and emissive surfaces remain intact. This intentionally changes browser illumination to remove the observed green wash. The unchanged CPU proofs remain valid for their own renderer; neither physical light-unit equivalence nor pixel identity is asserted. See [the retained failure and correction record](browser-performance-correction.md).

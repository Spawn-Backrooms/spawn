# GRAIN shared-socket correction
Base: R6 `e9e4162a79e9eb440cff4738213ef9506800d153` (draft #1016).
The original comparison remains separately reproducible. This is a review candidate, not production approval or adoption as a library standard.

All 54 fitting origins and all 60 route endpoints retain their existing coordinates. The 50 single-route fittings retain their original geometry and directions. The four shared fittings now have fixed graphite backplates seated on the authored in/out sidewall frame, with ten route-aligned sleeves and mint bands. Blender and Three.js read the same source data. Route order never chooses the mounting direction; branch inventory uses stable route identities.

| Shared socket | Terminals |
| --- | ---: |
| GRAIN restoration / out | 3 |
| Upper-left hall 06 / in | 2 |
| Upper-left utility 01 / in | 2 |
| Upper-right archive 05 / in | 3 |

The authored glTF socket and immediate root have identity rotation; the sidewall normal is local −X for in and +X for out, transformed by the existing placement yaw. The preserved visual routing can approach some sockets from inside the plane of their sidewall. This patch does not reinterpret those paths and does not certify physical clearance. Changes to routing, original geometry, sources and assets are out of scope.

The regression first failed on the unmodified R6 composer. The same check now covers reversed/shuffled route arrays and exact branch identities/directions. The browser validator independently verifies the complete data contract. Actual Blender and Three.js assembly checks verify the world positions and axes, with probes for branch geometry and Work-layer visibility. Model/source hashes and mount measurements are in the adjacent evidence files. Old render and browser receipts do not qualify the corrected comparison.

From `examples/observatory`, run `python3 scripts/check-reference-art-source.test.py`, `npm run test:reference`, and the documented four final Blender 4.3.2 renders. Freeze the four fresh images and receipts, run `npm run check`, then run the unchanged full-gate browser command with the pinned Playwright and a full browser that supports Back caching.

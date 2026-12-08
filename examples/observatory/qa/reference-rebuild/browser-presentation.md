# GRAIN browser presentation calibration

## Purpose and scope

The preceding browser capture made the World and Room silhouettes difficult to
read against a nearly uniform dark background. Neutral showed that the source
geometry and surface detail were present. This correction therefore changes the
browser presentation of World and Room while retaining the shared scene, model
bytes, fixed cameras and four existing CPU proofs.

The explicit `grain-browser-presentation/v1` profile lives in
`web/reference/browser-presentation.js`. It resolves a deep copy of the merged
scene/camera lighting. Interior and Neutral retain all their source lighting
values, the preceding ACESFilmic transform and their plain source backgrounds.

| Concern | Before | After | Why |
| --- | --- | --- | --- |
| World/Room color transform | ACESFilmic | Three.js AgX | Use the same transform family as the CPU renderer, without claiming the CPU's Medium High Contrast look is reproduced exactly. |
| Neutral key/fill | 2.35 / 0.65 | 3.4 / 0.85 | Give concrete faces and edges more directional separation. |
| Ambient / reflection intensity | 0.47 / 0.25 | 0.43 / 0.46 | Keep shadowed form while making authored glass and copper reflections easier to read. |
| Exposure | 1.04 | 1.10 | Apply a bounded adjustment only to the two wide views. |
| Background and haze | Flat source background; fog density 0.0024 | World-space analytic sky; neutral blue-gray fog density 0.004 | Separate distant masses and avoid a screen-fixed vignette during orbit. |
| Work-link edge | Original tube and one-pixel continuous core | Retain both and add a four-CSS-pixel soft additive halo at 0.16 opacity | Give green routes a restrained luminous edge without lighting the architecture green. |
| Copper connections | Nonemissive PBR tubes | Same geometry and material factors | Preserve the distinction between work links and copper attachments. |

The halo is a depth-tested screen-width ribbon on the exact manifest endpoints.
It clips at the camera near plane, attenuates with the active fog and inherits the
Work group's visibility. Thirty two-point work paths add 60 triangles. It adds
no lights, animation, extra scene render or full-frame postprocessing pass.
Interior and Neutral disable it. Geometry/material disposal follows the existing
scene lifecycle; cached atmospheric textures are also explicitly disposed.

## Preservation and evidence

The six declared practical lights, 37 disabled inherited master fixtures,
directional shadow bounds, shadow-map size, World/Room shadow reuse and original
material/texture identities remain intact. GPU shader-link failure returns to
the existing verified proof fallback instead of silently dropping a custom
effect.

The source tests exercise profile isolation, deep-copy preservation, exact halo
endpoints and render-state bounds. Shader clipping is reviewed in source;
source tests do not claim GPU execution. The actual Chromium runner checks
effective light strengths, exposure, transform, atmosphere, halo counts and Work
layer visibility in addition to its existing camera, source integrity,
navigation, focus, fallback and layout cases. Its 90-second render/GPU deadline,
25-second capture/interaction limits and 20-minute job budget are unchanged.

This is a browser-only calibration. The runtime dependency digest changes; the
render-input digest and CPU proof receipts do not. Actual source-qualified
browser results and visual observations must be recorded separately after the
run. Successful checks do not accept the architectural art direction. Geometry
variety, occupied-room finish and supported-device review remain open.

# GRAIN browser presentation calibration

> Historical record for the version 6 presentation calibration. The World/Room profile is retained by [revision five](fidelity-r5.md), which changes geometry and glazing and requires new render/browser evidence.

## Purpose and scope

The preceding browser capture made the World and Room silhouettes difficult to
read against a nearly uniform dark background. Neutral showed that the source
geometry and surface detail were present. This correction therefore changes the
browser presentation of World and Room while retaining the shared scene, model
bytes, fixed cameras and four existing CPU proofs.

The explicit `grain-browser-presentation/v2` profile lives in
`web/reference/browser-presentation.js`. It resolves a deep copy of the merged
scene/camera lighting. Interior and Neutral retain all their source lighting
values, the preceding ACESFilmic transform and their plain source backgrounds.

| Concern | Before | After | Why |
| --- | --- | --- | --- |
| World/Room color transform | ACESFilmic | Three.js AgX | Use the same transform family as the CPU renderer, without claiming the CPU's Medium High Contrast look is reproduced exactly. |
| Neutral key/fill | 2.35 / 0.65 | 3.4 / 0.85 | Give concrete faces and edges more directional separation. |
| Ambient / reflection intensity | 0.47 / 0.25 | 0.43 / 0.46 | Keep shadowed form while making authored glass and copper reflections easier to read. |
| Exposure | 1.04 | 1.10 | Apply a bounded adjustment only to the two wide views. |
| Background and haze | Flat source background; fog density 0.0024 | Dark world-space analytic sky; fog density 0.004 | Separate distant masses and avoid a screen-fixed vignette during orbit. |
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

## Qualified first trial and correction

The first presentation trial, source `48229aa52d85e5212bf15c3594aa9dadfeeec2be`,
passed all 18 actual Chromium groups with 14 captures in
[run 47967119490](https://github.com/Spawn-Backrooms/spawn/actions/runs/47967119490).
Its [receipt](browser-presentation-evidence/trial/reference-browser.json) retains
the exact source, input digests, screenshot hashes and individual timings. The
[artifact](https://github.com/Spawn-Backrooms/spawn/actions/runs/47967119490/artifacts/16125713762)
ZIP SHA-256 is `192606203c36a566b989184cc88c7d0fc9864a639b13e57706cf345876ad2eb9`.
The earlier [baseline receipt](browser-presentation-evidence/before/reference-browser.json)
belongs to source `2d2138a8afdfc8ecb1f029aaacc512f348a61786`. Selected comparison
PNGs are also retained in the private Site source QA directory; public receipts
identify their original artifact files and exact hashes.

Independent inspection found clearer concrete silhouettes, intermediate masses
and copper bundles, but the broad blue-gray background was too bright and had
visible horizon bands. Interior and Neutral PNGs were byte-identical to the
baseline. This technical pass was not accepted as a visual-fidelity result.

Profile v2 darkens sky, horizon and fog to `#101B22`, ground to `#03080D`, and
the broad atmosphere light to `#293A45` at 0.20 intensity. It uses linearly
filtered half-float texture data to remove the nearest-sampling bands without
assuming optional float32 linear-filter support. Light strengths, reflection
inputs, AgX, geometry, cameras and Interior/Neutral settings stay as in the
first trial. This correction requires its own fresh browser qualification.

The first trial ran for 453.706 seconds, versus 256.098 seconds for the preceding
qualification. The longest measured render/GPU readiness wait was 23.945 seconds
and the longest capture was 12.120 seconds. Both stayed inside the unchanged
90-second and 25-second gates. These two full test runs are not a controlled
hardware benchmark; they support no performance-improvement claim.

## Corrected profile qualification

Source `de7084fe73adb46ddbc6a05b809c8320c7d12a16` passed all **18 groups,
zero failures and 14 captures** in actual Chromium 151.0.7922.34 / WebGL2
SwiftShader. Delivery, journey, atlas, catalog, repository checks and DCO also
passed. [Workflow run 47968894600](https://github.com/Spawn-Backrooms/spawn/actions/runs/47968894600)
and the [full retained receipt](browser-presentation-evidence/final/reference-browser.json)
identify the tested implementation. The
[artifact](https://github.com/Spawn-Backrooms/spawn/actions/runs/47968894600/artifacts/16128170995)
ZIP SHA-256 is `968c0899a1264f4b6281206121ba0779b378c72f67a377ce36f8e00b2bcdab28`.
Every downloaded screenshot length and hash was verified against its receipt.
All 14 final PNGs are also retained in the private Site source QA directory.

The final browser-input digest is
`ef03b5f00042b918c7ccb53823a00e0f03a0f75db3474e184a6c6e0f06917b65`.
The render-input digest remains
`ebe3ae3c1232ba716904a6068d9ab77d6eaca88041b6a62a93797901969c0433`.
Recording this result changes review metadata and documentation only; it does
not change either input identity. The receipt's source commit remains the tested
implementation commit even when carried forward by a later evidence commit.

Direct inspection and a separate agent review found the bright wash and visible horizon steps
resolved. Concrete edges, intermediate structures, occupied openings and copper
bundles remain clearer than the baseline. The original approved reference
panels remain intact. Interior and Neutral PNGs are **byte-identical to the
baseline**. These observations qualify this revision for continued review; they
do not establish a reference match or owner acceptance. Repetitive/sparse
massing, weaker glazing depth and the thin diagram-like character of work links
remain visible gaps.

The final run took 442.509 seconds. Maximum measured render/GPU readiness was
24.013 seconds; maximum capture was 448 milliseconds. No capture, interaction,
render or job limit was increased. The complete software-rendered run remains
slower than the baseline, and physical-device/hardware-GPU performance remains
unmeasured. Both production flags remain false and visual acceptance pending.

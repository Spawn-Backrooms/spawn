# Current visual inspection

The current candidate is revision four. See [the revision-four inspection](fidelity-r4.md) for its completed exported-view findings and remaining fidelity limits. Its exact inputs are recorded in the current package validation and four proof receipts. The record below describes the previous revision and remains as history.

<details>
<summary>Revision-three inspection history</summary>

# Exported GRAIN scene inspection

This record is an engineering inspection of the newly rebuilt candidate, not an owner visual-acceptance decision. The approved reference images and original architectural master model remain the baseline. The unavailable earlier GRAIN checkpoint is not represented as recovered geometry.

The render input is `098ed0e8ab266bc35ca7cc506f6d249e6d4afd67964ce12714cc6790257999fb`. The four final exports were produced from the actual delivered GLBs, explicit instance placements and named cameras in `web/reference/scene-r3.json`. Each export has a byte-checked source receipt under `web/reference/proofs/`.

## Observed revision

| Before this scene pass | Final candidate | Reason |
| --- | --- | --- |
| Distant camera and isolated small modules | Closer world camera and interlocking principal masses | The architecture fills the frame and reads as connected clusters. |
| Orphaned foreground boxes | Attached lower lantern and rear-right annex | GRAIN belongs to a larger architectural group while its frontage remains visible. |
| A renderer-only teal fog override | Shared explicit atmosphere color and documented renderer-specific fog treatment | The source records the visual intent and its implementation limits. |
| Interior camera crossed a façade column | Interior camera looks through the open central bay | The restoration bench, archive, review area and circulation can be inspected. |
| Raw served HTML assumed identical to committed HTML | Exact committed-entry snapshot, separately qualified host document | Managed preview additions are acknowledged without changing scene or model evidence. |

## Final exported views

| View | Inspection finding |
| --- | --- |
| [World](../../web/reference/proofs/world.jpg) | Principal clusters have different stepped silhouettes. The preserved dome and pyramid are recognizable. Green work connections and sagging nonemissive copper bundles remain distinguishable. |
| [Room](../../web/reference/proofs/room.jpg) | Foreground glazed openings frame the depth of the scene. GRAIN's warm occupied interior remains visible. Near and distant architecture use the same committed geometry and placements. |
| [Interior](../../web/reference/proofs/interior.jpg) | The restoration desk, shelving and archive cases, review desk, structural partition, floor and ceiling are actual modeled geometry. The camera no longer has a façade pier across its main subject. |
| [Neutral](../../web/reference/proofs/neutral.jpg) | Brighter neutral illumination exposes façade reveals, the right-side entrance and concrete massing. The shared cluster remains present; this is not a geometry-substituted isolated beauty shot. |

The authoring review and independent inspection found no further geometry blocker in these exports. That finding does not establish likeness or production acceptance. Surface articulation, repetition of the six kit roots, atmosphere and overall closeness to the approved direction still require the owner's visual judgment in the comparison.

## Actual browser inspection

The first committed browser qualification, `530d937eb6a9cb757ab6dbf34ea165d351049fdf`, passed all 17 groups and produced 14 captures in [Observatory run 47875723284](https://github.com/Spawn-Backrooms/spawn/actions/runs/47875723284). Its artifact SHA-256 is `cd6d8ab220ae8a5b35a7aa1094f9bf3307aaf2ece314a929164377ce138ef5ea`; the downloaded archive and every screenshot hash were independently verified.

Review of World/Room comparisons, Interior, Neutral and Portrait found populated geometry, unchanged uncropped references, readable controls, no portrait overflow and visible focus after context loss. It also found a concrete interface defect: a constrained full-width stage was left aligned within its larger figure, leaving an approximately 94 px strip on the right. The follow-up centers the constrained stage without changing its aspect ratio or camera. Browser qualification measures the resulting margins instead of treating an unchanged camera as sufficient layout evidence.

The browser captures retain material limits that prevent visual-fidelity acceptance: a strong bright green wash across concrete and interiors, weak contact shadows and grounding, thin work links appearing dotted at comparison scale, and limited glazing reflection. The exported Cycles images and WebGL images share geometry and cameras but use different lighting implementations. These findings remain open to visual review; a passing technical test does not resolve them.

## Preserved boundaries

- Both approved images are exact copies with hard-pinned hashes.
- The original 21,328,124-byte architectural master reassembles unchanged. Its authored materials and parent transforms remain intact inside explicit placement wrappers.
- One detailed GRAIN room and six reusable kit roots form this visual slice; 78 placed instances do not represent 78 accepted bespoke or installed rooms.
- The previous workshop, atlas, synthetic creative journey, original proofs and source contracts retain their separate identities.
- The four CPU exports use Blender 4.3.2 Cycles. Actual WebGL screenshots and behavior are qualified independently. Identical source geometry and cameras do not imply pixel-identical lighting across renderers.
- `review-record.json` retains pending visual status. Neither this inspection nor a functional CI pass changes production approval or installation flags.

</details>

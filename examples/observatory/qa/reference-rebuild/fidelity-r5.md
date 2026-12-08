# Revision five: glazing assemblies and service recesses

This revision develops the GRAIN reference candidate from the qualified public
checkpoint `3843247160cd7261312b5dc03348876e47fa60f1` and private review Site version 6.
Owner visual acceptance remains pending. It adds no accepted room, production
approval or native installation.

## Architectural changes

The earlier glass used alpha 0.08. In the actual browser comparison, glazed rooms
often looked like open cutaways. Revision five uses thin-sheet physical
transmission with a near-clear tint, separated panes, dark gaskets, deeper frame
liners and projecting window sills. GRAIN's existing left and review-station
glazing receives those assemblies while its central window bay stays open across
the established Interior view. Two additional central sidelights were rejected
after the full camera comparison described below. The existing right-side entry
is the circulation route; the central window is not a newly accessible doorway.

The service spine and utility stack now have actual cavities behind segmented
concrete fronts. The spine has recessed equipment banks, fins and projecting
hoods. The utility has a recessed access leaf, deep louver bank, distinct piers and
headers, and an offset roof chimney. The former near-coplanar facade patches no
longer stand in for those recesses.

| Measure | Previous candidate | Revision five |
| --- | ---: | ---: |
| GRAIN triangles | 26,648 | 27,716 |
| Six-root kit triangles | 48,016 | 55,144 |
| GRAIN material batches | 14 | 14 |
| Kit material batches | 64 | 64 |
| Scene placements | 97 | 97 |
| Straight work links / copper strands | 30 / 27 | 30 / 27 |
| Declared route points | 1,383 | 1,383 |

The unchanged six kit root identities and their repeated placements are still
visible as a family. This pass improves envelope depth and the distinction
between service forms; it does not supply additional bespoke building types.

## Glass correction from actual inspection

The first diagnostic used transmission 0.96, roughness 0.08 and `#E2E9EB`.
Independent inspection of the actual Neutral CPU render found a gray, noisy veil
over the near-left lantern and GRAIN sidelights. Furniture visibility regressed.
The [diagnostic image](fidelity-r5-evidence/glass-trial/neutral.jpg) and its
[renderer receipt](fidelity-r5-evidence/glass-trial/neutral.receipt.json) are retained
as a rejected material experiment, not a current final proof.

The selected export uses transmission **1.0**, roughness **0.035**, near-white
**#F6F8FA**, IOR **1.46**, clearcoat **0.22** and clearcoat roughness **0.08**.
Alpha is opaque and faces are single-sided. It uses the glTF transmission, IOR and
clearcoat extensions, with no volume extension. The 17 mm closed pane geometry
does not imply a validated volumetric-refraction effect in the browser.

The browser preserves the authored material values. It excludes transmissive
panes from the opaque shadow-depth pass and retains solid-envelope shadows. The rejected first browser trial used
a shared transmission buffer with half the active viewport width and height.
Full viewport resolution recovered detail, but the additional bicubic sampling
still blurred occupied-room edges. The selected correction retains full
resolution and the original roughness/IOR-driven mip selection while using the
transmission target's trilinear filter for the two newly authored near-clear glass
materials. Original-master shaders are outside that selection. Actual glass draw
uniforms, sampler dimensions and compilation evidence remain separately checked;
the filter change intentionally changes browser sampling without editing source material values.
The scene has 56 placed transmissive meshes: 37 in newly authored assets and 19
across the 14 preserved master placements. The glTF loader creates a separate
mesh for each primitive, including two glass primitives in each dome. Those masters already used transmission before this
pass. Intermediate buffer size alone does not establish overall performance; actual
browser timings remain a separate result.

## Virtual emitter visibility correction

The selected material exposed the six CPU practical point emitters as round white
disks through glass. The [diagnostic Room image](fidelity-r5-evidence/emitter-trial/room.jpg)
and [receipt](fidelity-r5-evidence/emitter-trial/room.receipt.json) retain that
observed regression. These points are illumination sources behind modeled strip
diffusers, not spherical fixtures.

The first correction hid those six points from camera and transmission rays.
That removed the transmitted disks in Room, but the full Interior comparison
still exposed a large reflected sphere. The selected CPU renderer additionally
hides the six virtual points from glossy rays. Their color, intensity, position,
soft-shadow radius, diffuse visibility and shadow visibility remain unchanged;
their specular contribution intentionally changes. Modeled fixture emission and
original master lights remain intact, so modeled strips remain the visible
fixtures. Each new proof receipt records the actual flags from the six objects.
All final proofs are regenerated against the repinned renderer; earlier images
are not relabeled as current.

## Interior sightline correction

The first full-resolution Interior proof exposed a separate geometry regression.
The added central sidelights left a clear center ray but placed two large frame
returns and reflective glass across the workstation, hiding the left monitor and
part of the chair/archive area. Its [rejected image](fidelity-r5-evidence/sidelight-trial/interior.jpg)
and [receipt](fidelity-r5-evidence/sidelight-trial/interior.receipt.json) retain the
actual 1920 × 1080, 256-sample result, including the reflected emitter disk.

The correction removes exactly those two new central sidelights. The upgraded
original left/review glazing and outer head/sill tracks remain. The original
camera, target, field of view and all furnished geometry remain fixed. This
preserves a meaningful same-camera comparison instead of moving the viewpoint
past the obstruction.

## Preserved inputs and scope

The exact approved reference images and three original-master binary parts are
unchanged. The original masters' authored geometry, transforms and material
values are unchanged. All four cameras, numerical lighting settings, placements, route samples and
socket meanings are retained. The shared scene manifest changes only its CPU
renderer source hash after the point-emitter visibility correction. The World/Room
browser presentation profile is unchanged. The neutral concrete texture PNGs,
natural nonemissive copper and SPAWN green `#4CFFA9` are retained.

The new standard-library asset checker binds exact builder, metadata and model
bytes. It checks identity roots, finite ancestor matrices, all 22 declared
sockets, embedded resource ranges, root mesh/triangle/material totals and the
selected glass/copper/green values. It is a bounded export validator, not a
complete glTF/image-codec, collision, renderer-performance or visual-acceptance
certification. Its failure tests also exercise read-only CLI output and retaining
an existing receipt after a rejected export.

The independent build comparison covers both GLBs and all three authored
textures. The editable `.blend` is saved separately with all asset roots visible;
byte reproduction is claimed for the exported GLBs/textures, not that source file.

## Qualification record

The qualification uses fresh World, Room, Interior and Neutral CPU proofs,
source-bound browser execution and independent visual inspection. A matching
owner-private Site publication is part of release; its exact delivery identity is
recorded in draft PR #802. Historical browser receipts remain retained with their
original inputs and outcomes.

CPU proof settings remain Blender 4.3.2 Cycles CPU, 1920 × 1080, denoising disabled,
AgX Medium High Contrast, JPEG quality 94, with 64 samples for World/Room/Neutral
and 256 for Interior. Actual browser evidence uses the existing 18-group runner
and unchanged readiness, interaction and job time limits. The existing atlas,
catalog, journey, Back/reload, focus, keyboard, layer and fallback gates remain
required.

The first World/Room/Neutral inspection confirmed deeper utility and service
recesses and no displaced framing/routes. The subsequent Interior gate rejected
the added sidelights and remaining reflected emitter sphere. That sequence is
retained above rather than described as a universally successful first pass.

Oblique panes retain a material/proof readability risk at 64 samples, and the
upper hubs still repeat a small family of slabs, slots and service bodies. The
corrected CPU evidence is recorded below. Actual browser findings are recorded below against their separate source-bound
workflow run.

## Corrected CPU evidence

All four corrected proofs passed independent inspection for continued browser
qualification. World/Room/Neutral retain the service-recess depth and broad GRAIN
opening. Interior restores both workstation monitors, the restoration surface and
lighttable, archive shelves, chair outline and right review station without the
added foreground bars or reflected virtual sphere. Modeled ceiling strips remain
visible. Chair, keyboard and underside highlights are slightly darker than v6
after the deliberate point-emitter specular correction. Physical side panes and
lantern glazing remain darker/noisier at 64 samples; owner visual acceptance is
still pending.

| View | Samples | Actual JPEG SHA-256 |
| --- | ---: | --- |
| World | 64 | `5a6b5e9cf2c54469ba30040375358d907fc69393902b08f3f042d8fe837561ad` |
| Room | 64 | `e86613772284824e6657fe061b1bc30fa2b752e6ae12a0dff47c5be87bc1f58f` |
| Interior | 256 | `1a55dfeef7e84ef38343c1252397d4ca8728e4d06e74c243b2a6767bdf342e0e` |
| Neutral | 64 | `343be9be891a525dff0dea9b8abcc8815743b1ded45cc585e233682848cb081e` |

The freeze verifies the exact final renderer, scene, exported models, master
compatibility copy, cameras, settings, JPEG bytes and receipt bytes. Its second
execution changed no files. Original owner decisions and historical evidence are
preserved. The corrected inputs are:

- Render input digest: `8ed963c96327865f7c5bab320a588051b2e0193598079228cda5f7a22b4fd08e`
- Current browser sampling input: `0f464b0c546ec559b2a1e25f11a612ef16eebeb0c173f0d230cec7ad638ce45f`

All 22 authored sockets passed the export check, all 60 straight work-link
endpoints passed their binding check, and the three selected studio interiors had
no external geometry intrusions. Those are bounded checks; they do not establish
whole-scene collision freedom, device performance or production acceptance.

## Local delivery checks

The full Observatory package check passed on this corrected candidate, including
68 focused Node reference tests and 11 Python export-validation tests. The
existing source preservation, world/coverage, fixture, atlas, catalog, geometry
and local HTTP checks also passed. These local checks do not replace the actual
Chromium workflow or its visual inspection. The first exact-input browser run passed its technical checks but failed the
independent glazing inspection described below. The selected browser qualification below clears the technical and independent
visual gates. Final delivery-head validation and matching private Site publication
are recorded in draft PR #802.

## Rejected browser sampling trial

Implementation `8846afb0ed1744e806c5e89f8c67bad90086b364` passed all five Observatory CI jobs. Its actual Chromium reference run passed 18 groups with 14 hash-verified captures, but independent World/Room/Neutral inspection rejected the glazing appearance. Archive cases, desk edges and chair silhouettes became excessively blurred behind the physical panes while opaque surfaces and the central open GRAIN bay remained sharp. Interior retained its unobstructed workstation view.

The [unmodified trial receipt and artifact provenance](browser-fidelity-r5-evidence/transmission-trial/README.md) retain that technically passing, visually rejected result. The selected optical material is not changed merely because this browser sampling trial failed. The next diagnostic compares full-resolution transmission sampling with the same GLBs, source materials, CPU proofs, cameras and lighting. No owner visual acceptance follows from the technical CI result.

## Full-resolution sampling trial

The next implementation, `93a0572cdf5562eb1c248cab9017be6a91ab040a`, passed all five Observatory jobs and all 18 reference groups. All 14 downloaded captures matched their recorded hashes. Its actual post-draw uniforms confirmed the unchanged authored glass values and full-resolution transmission targets, including the narrower comparison viewport. The [unmodified receipt and visual findings](browser-fidelity-r5-evidence/full-resolution-trial/README.md) retain the 617.078-second run.

Full resolution recovered shelf compartments, tabletop shapes and furniture silhouettes, but independent native-size inspection still found uniformly softened interior edges behind the authored glass. The lantern chair back/arms and GRAIN side-pane workstation remained mildly frosted beside crisp open-bay geometry. Interior was byte-identical to the preceding R5 trial. A bounded runtime filtering correction was required before selecting the browser candidate; the four CPU proofs and authored optical material values remain unchanged.

## Selected browser result

The scoped trilinear correction in `ad8057929abb59578ee995a4dca566ff0b2a6b9f` passed all five Observatory jobs and independent inspection of all four actual views. The [complete selected receipt and provenance](browser-fidelity-r5-evidence/final/README.md) record 18 groups passed, 14 hash-verified captures, both eligible authored materials actually compiled, and current-draw uniforms matching the intended full-resolution targets. No cleanup errors, page errors or outbound requests were recorded.

World and Room restore separate shelf dividers, case boundaries/labels, desk edges and chair construction through the panes. Neutral restores the lantern chair back/arms and separates the GRAIN side partition, monitor and desk contours. Interior remains byte-identical to both earlier R5 browser trials. The new glass stays darker and slightly softer than the former alpha treatment, with occupied depth readable; further sharpening is not indicated for this pass. Repeated massing, procedural concrete/roof patterns, some diagrammatic connections and small/distant-window detail remain review findings. Owner visual acceptance remains pending.

The observed software-WebGL run took 365.180 seconds, with maximum readiness 19.873 seconds and maximum screenshot capture 396 milliseconds. The preceding full-resolution bicubic run took 617.078 seconds. These single-run measurements are not a controlled device-performance benchmark. The 90-second render deadline, 25-second capture/interaction limits and 20-minute job budget are unchanged.

The delivery adds this technical browser entry without rewriting owner decisions, prior evidence or immutable render inputs. The [completion census](completion-census.md) separately records 40 pending catalog reviews, 99 blueprint adaptations plus one catalog GRAIN candidate pending, five family packets, three detail-sheet gaps and eight open coverage gaps; the cohorts overlap and do not form an exhaustive artifact total.

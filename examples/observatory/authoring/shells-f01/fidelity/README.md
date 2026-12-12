# F01 shell review

**111 installed shells, 57 broad matches, 46 needing closer review and eight priority fixes.** All 111 sites have replacements. Final art approval and continuous traversal remain open.

[All visual findings](review.csv) · [Four-view measurements](outline.csv) · [Site and depth register](../rooms.csv) · [Blender instructions](../BLENDER.md)

The visual review pairs each original furnished portrait with the corresponding empty Blender library rendered in Cycles using the packed working materials. It checks architecture, including the side of the entrance, glazing divisions, roof shape and depth cues. The comparison excludes movable props. The working frames use studio lighting and estimated cameras. The GRAIN-02 view uses a four-corner fit to its window. Private images and maps stay out of this repository.

Use the status column in [review.csv](review.csv) to pick work. **Aligned** means the principal architectural features broadly agree. **Review** means the current view leaves a question about framing, materials, depth or secondary details. **Fix** indicates a likely architectural discrepancy. Confirm obscured features in the native scene before cutting geometry. Each row identifies the public geometry by SHA-256.

## Priority queue

| Order | Room | Work to verify in section |
|---|---|---|
| 1 | [NIGHTJAR-48](../proxies/NIGHTJAR-48.blend) | Recess the portal below the curved crown, toward the right of center. Preserve the registered landing and retest headroom. |
| 2 | [CATGPT-00](../proxies/CATGPT-00.blend) | Preserve the dome ring and the glazed drum. Refit the narrow left entrance within the band. |
| 3 | [TIEBREAK-97](../proxies/TIEBREAK-97.blend) | Check the rear opening behind the portal. Restore the closed leaf and lining while retaining the curved corner. |
| 4 | [ODDLIGHT-99](../proxies/ODDLIGHT-99.blend) | Set the projecting frame into the right stone pier and restore the dark leaf. |
| 5 | [COUNTERFOIL-29](../proxies/COUNTERFOIL-29.blend) | Inspect the right return from the side. Confirm the actual doorway location before rebuilding anything. |
| 6 | [PORTAGE-79](../proxies/PORTAGE-79.blend) | Trace the apparent breaks in both front mullions from the sill to the header. Restore missing connections. |
| 7 | [DYELOT-92](../proxies/DYELOT-92.blend) | Confirm the missing front glazing divisions and reinstate the full-height framing. |
| 8 | [KEDAI-35](../proxies/KEDAI-35.blend) | Inspect the [1.415 × 1.333 m projected gap](KEDAI-35-ray-check.json). In the public geometry 4,454 rays pass through the entire 6.014 m depth. Check both faces and glazing before sealing the opening. |

Use [#1269](https://github.com/Spawn-Backrooms/spawn/issues/1269) for installation, [#1270](https://github.com/Spawn-Backrooms/spawn/issues/1270) for travel and [#1271](https://github.com/Spawn-Backrooms/spawn/issues/1271) for the visual decisions. Include the site, revision and updated section. Preserve the source library and site matrix. Keep props out of these comparisons.

## Corrected in this checkpoint

- **SIDECANON-45** keeps its twin arches and bowed balconies. A curved panel closes the right bay at the rear. Its right door measures 0.923 × 2.176 m.
- **EMBER-51** retains the two extraction hoods and a new threshold at the existing landing. Its right door measures 0.917 × 2.084 m.
- **FIELDNOTE-26** now has a stepped roof rising to the left and a closed right-hand door. The rear lining is closed. Its front outline score rose from 0.817 to 0.956 after the correction. Its body depth-to-width ratio remains 10.6% below the input estimate.
- **CASTING-80** has the entrance and readable plaque on the right. The recessed leaf measures 0.862 × 2.011 m.
- **GRAIN-02** uses a [removable support proposal](../supports/foundation/) spanning to measured concrete. Engineering sign-off is outstanding.

In the textured libraries, the EMBER and SIDECANON leaves are closed by default. With the doors modeled open, a 0.574 m wide test path measured at least 2.063 m and 2.136 m of overhead clearance respectively. This narrow sample cannot establish a playable character route, collision behavior or accessibility. The public libraries retain the closed geometry only.

## Reading the four-view results

The [outline table](outline.csv) compares the actual installed geometry with 444 generated front, left, back and right images. The median room score is **0.953**. It describes the silhouettes only. A blank wall and a correctly framed window can have the same outline. On 93 shells the best two turns are within 0.012, making the facade direction ambiguous from this test alone.

Each score uses intersection over union of two filled masks. Orthographic views use a 112 × 112 grid with a 100-pixel maximum extent. The fit preserves aspect ratio, tests five horizontal angles from −12° to 12° and five elevations from −4° to 15°, and allows a one-pixel shift. Two foreground thresholds limit sensitivity to studio background tones. Boundary distances are the 95th percentile expressed as a percentage of the 100-pixel span. Thin features and shadows can still affect measurements.

The body depth comparison uses a separate foreground occupancy measure from the generated views. SPLICE-01 is 13.2% deeper and DYELOT-92 is 11.8% deeper relative to width. Check protrusions and the actual wall planes before changing scale. For approved-reference comparisons, use the separate visual findings.

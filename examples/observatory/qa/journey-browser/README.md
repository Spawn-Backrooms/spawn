# Creative journey browser qualification

## Current atlas integration regression

The journey passed again on source **`3091aa1bf0027450f67c44da2fc03e2ade08831e`**: **20 cases, 81 replay checkpoints, zero failed/fatal cases**. [Run 47738670239](https://github.com/Spawn-Backrooms/spawn/actions/runs/47738670239) also qualified the new atlas; all 15 repository checks passed. The [current raw regression receipt](3091aa1/journey-browser.json) is retained byte-for-byte with a [retention manifest](3091aa1/retention.json); all 54 input hashes match that source checkout. The additional pinned input is the recovered atlas metadata; the journey entry page also includes the new atlas route and updated coverage wording. The current eight screenshots and fixture export remain in [artifact 16024478722](https://github.com/Spawn-Backrooms/spawn/actions/runs/47738670239/artifacts/16024478722). No new journey screenshot acceptance is claimed from this regression execution.

The earlier full visual qualification below retains its own source and captures. The [separate atlas qualification](../atlas-browser/README.md) records its 14 cases, full definition inspection and nine scoped visual reviews. Current coverage preserves ten historical gap records, with district/topic classification resolved for blueprint definitions and eight gaps still open.

## Original visual qualification

The retained run qualified source commit **`12fba107b05f2e464490af48172fa799775e734f`** in actual headless Chromium. [GitHub Actions run 47724891253](https://github.com/Spawn-Backrooms/spawn/actions/runs/47724891253) passed both delivery and browser jobs; all 14 repository checks on that source commit passed.

The [raw browser receipt](12fba10/journey-browser.json), eight screenshots and [fixture state export](12fba10/journey-fixture-export.json) are preserved byte-for-byte from the downloaded artifact. [The retention manifest](12fba10/retention.json) records each file's size and SHA-256, the exact source head, run, job and original ZIP digest. All 53 receipt input hashes match the qualified source. No screenshot has been retouched.

## Observed results

| Check | Result |
| --- | --- |
| Source/distribution validation | 193 tests passed in the exact-head delivery job |
| Browser cases | 20 passed; zero failed or fatal cases |
| Replay projection parity | All 81 checkpoints across eight fixture scenarios |
| Browser/runtime | Chromium 151.0.7922.34; Playwright 1.62.1; Node 24.22.3 |
| Graphics | Actual WebGL 2 through ANGLE/SwiftShader software rendering |
| Desktop viewport | 1440 × 1000 |
| Portrait viewport | 390 × 844, touch emulation and reduced-motion preference |
| Directed diagram | Three current exchanges at cursor 8; visible arrowheads; reciprocal paths separated by 42.32 SVG units at their midpoints |
| Portrait overview labels | Five labels, 12px computed text; minimum pairwise gap 9.3984375 CSS pixels |
| Unhandled page errors / outbound service requests | Zero / zero |

The 81 replay comparisons are checkpoints within the grouped browser run. They are not added to the 20 cases or the 193 source tests. They establish parity with the shared reducer; its domain semantics have separate source tests and independent review.

## Review the captures

| Capture | What it records |
| --- | --- |
| [Desktop overview](12fba10/journey-desktop.png) | Five distinct fixture places with unobstructed work surfaces |
| [Entered GRAIN workspace](12fba10/journey-grain-interior.png) | Functional zones and readable room-local IN / OUT / ECON / GOV labels |
| [Pending restoration comparison](12fba10/journey-restoration-comparison.png) | Exact source, mask and candidate bytes; neutral visual descriptions alongside the pending review |
| [CLIPS output](12fba10/journey-clips-output.png) | Verified video, native controls, loaded captions and selected-source attribution |
| [Directed diagram](12fba10/journey-diagram.png) | Commissioning request and separate restoration request/return paths |
| [Semantic comparison](12fba10/journey-semantic-comparison.png) | Exact artifact inspection from the explicit diagram route |
| [Graphics failure](12fba10/journey-graphics-fallback.png) | Cancelled work and retained evidence remain inspectable without WebGL |
| [Portrait / reduced motion](12fba10/journey-portrait-reduced-motion.png) | Full responsive page, retained keyboard focus and separate room labels |

The run also exercised older-candidate deep links, exact task-output linkage, source severance, distinct cancellation/refusal/failure/unknown states, history and focus return, local ports, source/media failure, late-preview cancellation, future-artifact exclusion and local state export. The atlas case verifies the 100-entry roster and three-/four-/five-stage filter counts, then inspects exact rendered stages for one three-stage definition, one four-stage definition and both five-stage definitions. Full 100-definition/325-stage/101-request source preservation is separately machine-checked.

## Scope and provenance

This is synthetic-fixture qualification with software WebGL and viewport emulation. It does not establish physical-device or hardware-GPU performance, screen-reader or formal accessibility conformance, native adapters/actions, authoritative campus membership, ownership acceptance or production release. The five cutaway workspaces remain proposed fixture architecture under #843. At the original visual-qualification source, the coverage register retained ten open owned gaps; the current blueprint-scoped resolutions are recorded above.

[Attempt history](attempts.json) preserves the failed initial harness attempt and the visual findings discovered after later automated passes. Those earlier passes are not rewritten as complete visual acceptance. The independent [domain/visual follow-up](../journey-domain-review.json) and [boundary follow-up](../journey-boundary-review.json) identify their actual scope and authorship.

Evidence and documentation may be added in a descendant commit without modifying the qualified runtime. Such a descendant must keep the receipt's 53 input hashes unchanged and pass its own CI checks; the raw receipt continues to identify the source commit it actually tested. See the PR for the latest commit's checks. Reproduction instructions are in [JOURNEY.md](../../JOURNEY.md).

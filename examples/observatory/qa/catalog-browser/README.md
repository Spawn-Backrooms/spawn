# Model Workshop browser qualification

## Corrected candidate qualification

Source **`4ad0a52354514a99a55f59d18f81c0d24f6f33f6`** passed all four Observatory jobs in [run 47754381992](https://github.com/Spawn-Backrooms/spawn/actions/runs/47754381992): delivery, atlas, journey and catalog. The corrected [raw catalog receipt](4ad0a52/catalog-browser.json), all eleven unedited screenshots and [retention manifest](4ad0a52/retention.json) are retained byte-for-byte. All **232 input hashes** match that source; the artifact archive matches its GitHub SHA-256 digest.

All **16 repository checks passed** on this source. The [check snapshot](4ad0a52/repository-checks.json) retains the initial general-protocol job's two 5,000 ms timeouts and the successful same-source retry, including downstream checks. The protocol source and timeout settings were unchanged; the failed attempt remains linked rather than rewritten as a pass.

| Executed scope | Corrected result |
| --- | --- |
| Catalog functional groups | 21 passed; zero failed or fatal cases |
| Actual GLTFLoader parse, mount and render | 120 of 120 model/LOD combinations; 40 unique model identities |
| Short desktop proof layout | Image-to-caption gap 16 px; caption-to-footer gap 18 px; both exceed the required 8 px |
| Direct screenshot follow-up | Short desktop, explicit proof, graphics fallback and portrait reviewed; CATALOG-VISUAL-01 resolved in those views |
| Unhandled page errors / external service requests / mutating requests | Zero / zero / zero |
| Environment | Chromium 151.0.7922.34, Playwright 1.62.1, Node 24.22.3; SwiftShader software WebGL |

The [corrected short-desktop screenshot](4ad0a52/catalog-short-desktop.png) and [independent visual follow-up](4ad0a52/visual-review.json) show separate proof, caption and viewer-status regions. The source fix gives the image and caption separate bounded rows. The browser regression waits for the proof image to decode and measures containment and spacing, so the original overlap is now covered by a concrete assertion.

The previously retained atlas and journey receipts below keep their original `d294dce` source identity. Their **35 atlas and 54 journey input hashes** also match `4ad0a52`; the corrected source's atlas and journey jobs passed again. The [qualification review](../catalog-review/qualification-review.json) records these source relationships without relabeling historical evidence.

## Initial candidate execution and visual finding

Source **`d294dce59d954369d8fb7a9dbf06cb35e9d7ce72`** passed [Observatory run 47753375429](https://github.com/Spawn-Backrooms/spawn/actions/runs/47753375429). All **16 repository checks** passed, including DCO, source delivery, atlas, journey and catalog browser jobs.

The [raw catalog receipt](d294dce/catalog-browser.json), all eleven unedited screenshots and [retention manifest](d294dce/retention.json) are retained byte-for-byte. All **232 input hashes** match that source. The three artifact archives were independently checked against their GitHub SHA-256 digests before extraction.

| Executed scope | Result |
| --- | --- |
| Catalog functional groups | 21 passed; zero failed or fatal cases |
| Actual GLTFLoader parse, mount and render | All 120 exact model/LOD combinations; 40 unique model identities |
| Current atlas regression | 14 passed; [raw receipt](../atlas-browser/d294dce/atlas-browser.json), all nine captures and 35 matching input hashes retained |
| Current creative journey regression | 20 passed; 81 replay checkpoints; [raw receipt](../journey-browser/d294dce/journey-browser.json), eight captures, fixture export and 54 matching inputs retained |
| Source/distribution gate | 273 passing checks; exact per-group counts in [the source receipt](../package-validation.json) |
| Environment | Chromium 151.0.7922.34, Playwright 1.62.1, Node 24.22.3; software WebGL |
| Viewports | 1440 × 1000 desktop; 390 × 844 portrait with touch/reduced motion emulation; 1440 × 720 short desktop |
| Unhandled page errors / external service requests / mutating requests | Zero / zero / zero |

The 120 model/LOD records are a census within the first functional group, not 120 additional functional groups. Each record checks actual mounted root/source/LOD identities, attachments, a subsequent frame, draw calls and rendered triangles. Other groups exercise source-linked navigation, downloads, keyboard/history, wireframe/cutaway/view controls, proof-only mode, rejected parsing, graphics initialization/context loss, delayed parsing, hidden-page cleanup, stale requests, corrupt data, Retry, resource disposal and viewport reachability.

**The initial automated pass did not establish a clean visual result.** Independent inspection of all eleven catalog screenshots found **CATALOG-VISUAL-01**: at 1440 × 720 the proof explanation overlapped the viewer status. The [original short-desktop screenshot](d294dce/catalog-short-desktop.png) and [independent visual receipt](d294dce/visual-review.json) preserve that finding. The subsequent source correction, measured spacing assertion and scoped visual follow-up are documented above. The prior result is retained without rewriting it as final visual acceptance.

The [atlas/journey visual review](d294dce/atlas-journey-visual-review.json) found no blocking regression in seven scoped captures. It retains minor portrait-navigation and typography observations. Screenshot inspection is distinct from execution, formal accessibility or final architectural approval.

## Scope

The model library remains authored candidates. These runs qualify the stated software WebGL and viewport behavior, not physical-device/hardware-GPU performance, final references/materials, KTX2, animated rigs, bespoke blueprint interiors, named campus ownership, native installation or execution authority. All earlier local launch failures and source-review receipts remain historical records with their original input hashes.

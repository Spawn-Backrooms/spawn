# GRAIN browser performance and lighting correction

## Status and evidence scope

**Historical correction record.** This record retains the failed real-browser run and subsequent performance and lighting corrections. Source `2d2138a8afdfc8ecb1f029aaacc512f348a61786` subsequently passed all 18 browser groups; its full receipt is retained in [the baseline evidence](browser-presentation-evidence/before/reference-browser.json). Later World/Room presentation trials and their measured results are recorded in [browser-presentation.md](browser-presentation.md). These later results do not change the failed historical outcome. The lighting correction intentionally changes browser illumination and pixels; it must not be described as pixel-equivalent to the previous browser output. This record grants no visual acceptance or production approval.

The rendered-scene identity remains:

```text
renderInputDigest
ebe3ae3c1232ba716904a6068d9ab77d6eaca88041b6a62a93797901969c0433
```

The corrections change browser runtime inputs and therefore require a fresh browser-input digest and fresh browser evidence. Existing render evidence remains bound to the unchanged scene, models, cameras and render pipeline. It must not be relabeled as proof of the corrected browser's behavior or of the browser lighting correction.

## Retained failed browser run

The failing source was commit [`cc666626bcefee2d4d140722479410842a47ea39`](https://github.com/Spawn-Backrooms/spawn/commit/cc666626bcefee2d4d140722479410842a47ea39), tested in [workflow run 47926340460, job 147002599983](https://github.com/Spawn-Backrooms/spawn/actions/runs/47926340460/job/147002599983). The run executed the actual reference browser qualification, including WebGL GPU-completion fences.

| Observed failure | Retained result |
| --- | --- |
| Room candidate screenshot | The Room GPU fence completed after a recorded 35,489 ms wait. The subsequent full-page screenshot exceeded its unchanged 25,000 ms limit; the capture record reported 25,002 ms. The four-fixed-camera group failed. |
| Native cached Back | The cached-return group failed when the shared 90,000 ms render/GPU-readiness deadline expired. This was an actual restoration qualification failure, not a passed cached-return observation. |
| Complete workflow | The job reached its 20-minute cutoff and was canceled. The run did not complete all required qualification groups. |

The [uploaded failed-run artifact](https://github.com/Spawn-Backrooms/spawn/actions/runs/47926340460/artifacts/16109766009) is retained with this exact archive hash:

```text
SHA-256
7b5662b54e48d215ea54a351296e3ea34162c0d8241c250e068462c07144b6cc
```

The screenshot timeout happened after the recorded fence completed. That establishes the failure sequence; it does not, by itself, establish which later browser or GPU operation consumed the screenshot deadline. The performance correction addresses confirmed unnecessary work in the runtime without treating that causal explanation as already proven.

## Discovered embedded lighting and browser fidelity defect

Inspection of actual World and Room browser captures showed a broad green cast across the concrete, unlike the neutral CPU proofs. The runtime lighting inventory contained **43 active point lights**, rather than only the six warm practicals declared by the comparison scene:

| Point-light source | Count before correction | Corrected browser participation |
| --- | ---: | --- |
| Declared warm comparison practicals | 6 | All six remain active at their declared positions, colors, distances and intensities. |
| Embedded green lights inherited through the 14 original-master placements | 37 | Excluded from browser illumination on the cloned placements only. |
| Total active point lights | 43 | Exactly six declared comparison practicals. |

The corrected browser intentionally uses the declared comparison lighting to control illumination. It disables the inherited light role only on placement clones; the original GLB bytes, original light nodes, source materials and green emissive surfaces remain unchanged. Thus visible green architectural details remain part of the preserved models while their embedded point lights no longer wash the surrounding browser scene green.

The CPU importer does **not** strip these embedded lights. CPU and browser light-unit handling differ, and the neutral CPU proof does not establish equivalent illumination in WebGL. Excluding the 37 embedded browser lights is an intentional lighting and reference-fidelity correction, distinct from the contribution-preserving shader and caching optimizations below. Its resulting appearance requires new actual-browser inspection.

## Runtime correction

The changes are confined to the comparison runtime in `reference/scene.js` and its new `reference/practical-light-shader.js` dependency. The latter has an Apache-2.0 source header and uses the existing vendored Three implementation.

1. **One initial animation-frame render.** Initialization previously queued a render through camera/size setup and also rendered synchronously. The corrected initialization uses the queued render path, avoiding the duplicate initial submission.
2. **Idempotent size and layer updates.** An unchanged rounded canvas size, pixel ratio or layer visibility no longer schedules a new frame or resets the drawing buffer. Actual size or pixel-ratio changes still render. A hidden-to-visible transition still requests a frame so reopening the comparison can recover its display.
3. **Reuse of an unchanged directional shadow map.** Automatic shadow updates were already disabled. The runtime now compares the effective key-light position, target, shadow frustum, map size and bias settings before invalidating the map. World and Room can reuse the same map because their casting geometry and key-shadow configuration are unchanged. A transition to a different shadow configuration still updates it.
4. **Skip the point-light BRDF when its contribution is zero.** Three's existing point-light attenuation determines `directLight.visible`. The new helper guards only the point-light `RE_Direct` call with that existing value. Its attenuation, active-light BRDF, shadow handling, spot/directional lighting and indirect lighting remain intact. The helper caches runtime clones of standard/physical materials, preserving authored properties, texture identities, prior hooks and program-cache identity while leaving original materials untouched. Unexpected shader sections, calls or includes fail closed inside the scene lifecycle.

The four performance changes preserve the contributions of participating lights. Separately, the cloned-placement light exclusion described above intentionally changes which lights participate. Runtime evidence exposes optimized-material and compiled-shader counts, resize changes, shadow-configuration changes, exactly six active point lights and 37 excluded embedded lights. These make the corrected work and light inventory observable in subsequent browser evidence; counters alone do not establish faster completed frames or acceptable appearance.

## Preserved inputs and qualification requirements

These corrections change no scene JSON, instance placement, source geometry, original architectural master, approved reference image, material parameter, camera, route or exported proof image. The scene's declared lighting specification and all six declared practical-light distances/intensities remain unchanged. The four CPU proof receipts retain their existing exact render-input and camera bindings. Shadow-map resolution/filtering, reflection inputs and viewport quality also remain unchanged.

The browser's effective illumination and pixels intentionally change because cloned embedded lights are excluded. Preservation of source assets, emissive materials and CPU receipts does not imply preservation of the earlier green-cast browser lighting or pixel output.

The existing qualification requirements remain in force: all required functional/evidence groups, exact source and input bindings, a completed GPU frame, native cached Back and separate reload, layer/reset/keyboard behavior, fallbacks, corruption refusal, screenshot evidence and context cleanup. The shared 90-second render/GPU deadline, 25-second screenshot limit and 20-minute job budget have not been expanded to accommodate the failing run. Existing Observatory, catalog, atlas and journey gates remain required.

## Focused validation and remaining gate

Five new tests in `scripts/check-reference-lighting.test.mjs` pass, bringing the focused suite from 43 to **48 tests**. The new tests verify the guard against the actual vendored shader; byte preservation of all other lighting sections; rejection of ambiguous or changed shader structures; cached clone/property/texture/hook preservation; unchanged nonstandard materials; and refusal of missing or duplicate lighting includes. They can be run directly with:

```sh
node --test scripts/check-reference-lighting.test.mjs
```

These tests validate the contribution-preserving shader behavior. They do not establish visual acceptance of the separate embedded-light exclusion and do not substitute for the pending real-browser run. The corrected runtime must complete the unchanged browser qualification and retain its source identity, active/excluded light inventory, screenshots, GPU waits, capture timings and cleanup results before a technical browser pass can be recorded. Performance gains must be measured. New World, Room, Interior and Neutral browser captures must be inspected for the intended neutral concrete, readable warm interiors and preserved green emissive details; pixel equivalence to the previous green-cast browser output is not an acceptance claim. Owner visual acceptance remains a separate decision.

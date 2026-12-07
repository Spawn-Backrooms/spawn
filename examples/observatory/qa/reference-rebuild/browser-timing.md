# Reference browser timing and retained failures

The comparison source, approved references and rendering inputs remain immutable across this harness correction. The correction strengthens the meaning of a completed frame before the browser captures it or performs the next scene transition.

## Observed results

The initial source `530d937eb6a9cb757ab6dbf34ea165d351049fdf` completed all 17 then-existing groups in [run 47875723284](https://github.com/Spawn-Backrooms/spawn/actions/runs/47875723284).

The layout follow-up `3471bede66c58b7caa682ff8a0c29c65cc71775b` added the centering check. Both attempts of [run 47879156861](https://github.com/Spawn-Backrooms/spawn/actions/runs/47879156861) failed qualification:

| Attempt | Groups | Artifact | Archive SHA-256 |
| --- | --- | --- | --- |
| 1 | 15 passed, 3 failed | `16087293168` | `8a1ee1b6062edb072e1ab9ff5c45d7200b4bf7e07028b910067efedc688b13f1` |
| 2 | 14 passed, 4 failed | `16088027772` | `c1143355759adba5bb50aaf9270383b4adbdc570e8de514abd83169243a61218` |

Both attempts reached the 25-second screenshot deadline in the fixed-camera, cached-Back and reload groups. Attempt 2 also reached the click-completion deadline while selecting Compare. The click took effect, but its completion was delayed. The failed camera groups stopped at the World capture; the failed lifecycle groups did not reach their proof-mode return checks. Diagnostic captures do not replace those missing executions.

Centering passed twice: the available width was 1,374 pixels, the stage/canvas was 1,280 by 720, and both margins were exactly 47 pixels. The four other Observatory jobs, repository checks and DCO passed on that source.

## What the diagnosis establishes

Fonts had loaded before each failed capture. Immediate diagnostic recaptures succeeded. The first failure occurred with only the desktop context open; the viewer has no perpetual render loop. The exact Playwright 1.62.1 implementation uses capture-beyond-viewport for full-page Chromium screenshots without resizing the viewport. Those observations do not establish a particular infrastructure or GPU root cause.

The renderer's frame counter marks submitted draw commands. It does not attest GPU completion. The harness also issued consecutive mode changes before explicitly waiting for each resulting frame, and failed lifecycle cases retained their contexts until outer cleanup. These are concrete sequencing and resource-isolation gaps in the harness.

## Corrected qualification contract

- The existing 90-second render-readiness deadline covers both the submitted-frame conditions and completion of a fence on the actual visible WebGL2 context. Polling is nonblocking. Context loss, a failed fence, or an expired deadline remains a failure. A newly submitted frame requires a new completion fence.
- Mode transitions await matching state and a completed 3D frame, or loaded comparison images when the selected mode uses images.
- The screenshot and interaction deadlines remain 25 seconds. Capture and GPU-wait durations are recorded separately. A timed-out capture is not converted into a passing capture by retrying it.
- Each check closes the browser contexts it created after preserving its failure diagnostic. This contains secondary resource pressure and restores the previous active page for later diagnostics.
- All 18 groups, four camera views, required screenshots, genuine cached-Back events, separate reloads, image identities, corruption checks and camera/geometry assertions remain required.

The current acceptance result is the independently executed `reference-browser` job on the PR's source head, with exact render/browser digests in its JSON. Earlier failures stay failures. This software-WebGL qualification does not grant interactive-performance, hardware-GPU, physical-device or visual-fidelity acceptance.

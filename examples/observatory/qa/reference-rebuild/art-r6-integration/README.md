# GRAIN R6 integrated family comparison

This packet carries the mint fixture and endpoint treatment from art-pass-06 into
the shared CPU and browser comparison. The distant left hub gains unequal, wider
vertical service housings; the right gains broad low canopies. The comparison
remains a candidate: owner visual acceptance, production approval, installation,
and adoption as the catalog or family standard remain pending.

## Source reconciliation

The patch was pinned to `cf9d22ba28093ef4081d74fa7e280e0752dd3ab3` on
`feat/spawn-observatory`. Fetch and a later remote-head check both found that same
commit; rebasing `review/grain-art-pass-06` onto it reported up to date. The
original patch packet at `23ac21e21e46674bd06a746b26a9a5f5a06a779e` is retained
byte-for-byte in [art-pass-06](../art-pass-06/). This work uses its own branch,
`feat/observatory-grain-family-comparison`, with a signed integration commit
directly above the observed Observatory base. The original review branch is
untouched.

[Source reconciliation](source-reconciliation.json) records the full pins.
[Preservation](preservation.json) compares 196 protected files with the base,
including delivered catalog assets, original masters, source GRAIN and kit GLBs,
approved references, stone maps and the retained R5 authoring file. The existing
97 instance placements, routes, sockets, six light definitions and four cameras
are unchanged. The historical catalog generator and its source pins are intact.

## Shared authored additions

| Element | Integrated treatment |
| --- | --- |
| Distant left | Two unequal vertical service installations with substantial metal casings and rain caps |
| Distant right | Two shallow canopies, with ribs, edge beams and explicit supports |
| Roof geometry | Four selected existing placements; 37 additive boxes / 444 triangles |
| Work endpoints | 54 unique authored in/out anchors across 30 routes; graphite connectors with mint bands |
| Fixture surfaces | Only the two named practical/status materials on authored GRAIN and kit copies; 148 CPU source material slots |
| Practical lights | The existing six colors, with intensity scaled by 0.58 |

The [recipe](../../../source/reference-r3/art-silhouettes-r6.json) and shared
geometry helper are source-pinned. CPU and browser consume the same explicit
box and closed-cylinder geometry. Camera changes and placement shifts are not
used to create the stronger silhouette contrast. The browser's Work control
also governs fitting visibility and shadows.

Browser mint is an untone-mapped basic material. CPU mint is ray-gated emission
that remains visible to camera, reflection and transmission rays but does not
cast diffuse mint illumination onto the stone. CPU AgX remains active. These
are separately inspected render paths, not a claim of identical displayed
pixels. Source stone bytes and material identities are preserved; rendered
surface brightness can change with the intended practical-light adjustment.

## Evidence

- [Visual review](visual-review.md) records actual inspected images, comparison
  findings, rejected diagnostic and unresolved reference-fidelity gaps.
- [Assembly probe](assembly-probe.json) records actual Blender geometry, source
  material assignments and light values; its exact
  [probe method](assembly-probe-method.py) is retained with original execution
  paths for audit.
- [Layout audit](layout-audit.json), [method](audit-silhouettes.py) and
  [projection](projection.json) cover selected additive geometry, conservative
  original-master bounds and fixed-camera headroom.
- [Route bindings](route-bindings.json) check all 60 work endpoints against the
  actual exported socket ancestors and instance placement transforms.
- The [final proof directory](../../../web/reference/proofs/) contains all four
  CPU JPEGs and source-bound receipts. [Render execution](render-execution.json), compressed logs and the
  [freeze result](freeze-verification.json) are retained alongside them.
- [Verification](verification.json) records 77 passing Node reference tests,
  six passing Python source tests and the complete passing delivery check.
  Actual-browser qualification is recorded separately after execution.

The first eight-sample World diagnostic is retained under
[trials/first-silhouette](trials/first-silhouette/). Its narrow risers read as
antennas and its tops were too close to the fixed frame edge. The selected
revision widens and lowers the casings and strengthens the shallow canopy
sections. The original preview's bounding-box roof positioning is replaced
with explicit support coordinates to avoid the original master crowns.

The layout audit covers 518 primitive-versus-master AABB pairs, nine declared
support contacts and a connected support graph. It is not a full-scene triangle
collision test or structural-load qualification. All existing master geometry
remains intact.

## Reproduction and gates

Use the pinned dependencies and reconstruction commands in the
[source README](../../../source/reference-r3/README.md). Generate the shared
scene, then render the fixed World, Room, Interior and Neutral views with
Blender 4.3.2 / Cycles CPU at 1920 × 1080. Keep World, Room and Neutral at 64
samples and Interior at 256; keep denoising disabled. Every final receipt
checks its inputs again after rendering.

From `examples/observatory`:

```sh
node scripts/freeze-reference-package.mjs
npm run test:reference
python3 scripts/check-reference-art-source.test.py
npm run check
node scripts/check-reference-browser.mjs
```

The browser command requires the documented Playwright module and Chromium
environment variables. Its 19 groups include actual geometry, fitting anchors,
mint draws, source light colors, Work toggles, all four fixed views and the
existing navigation, failure, fallback and accessibility cases. Existing
timeouts, render settings and acceptance tolerances remain unchanged. Local
software Chromium evidence does not establish hardware GPU or physical-device
performance.

Package success does not record owner acceptance. The delivered catalog is not
regenerated and GRAIN is not installed as the library standard by this patch.

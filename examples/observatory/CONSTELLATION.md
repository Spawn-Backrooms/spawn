# F01 Constellation

Run `npm start` from `examples/observatory` with Node.js 24. Open [the world](http://127.0.0.1:4173/constellation.html), [Film & visual art](http://127.0.0.1:4173/constellation.html#campus/visual) or [GRAIN-02](http://127.0.0.1:4173/constellation.html#room/GRAIN-02). The existing four-building view and archived Blender checkpoints remain available.

Select a campus and a Backroom. **Work** shows the room's intended workflow, participants, inputs and deliverable where the public atlas supplies them. **Connections** follows requests in either direction. For example, GRAIN-02 can send restoration material to SPLICE-01 for shot planning. **Details** includes site identity, exterior spans, entrance registration and authored artifact records. The authored inventory stays separate from lighting and connection previews. Use **Directory** for an unobstructed list, **/** for search, **F** for a new fit and **Esc** to move up one level.

## Engraved room names

Select **Engraving** below a room or open [DRUMHOUR-55](http://127.0.0.1:4173/constellation.html#engraving/DRUMHOUR-55). Orbit to see the cut edges. The previous and next arrows keep the same close framing on each plaque. **Room** or **Esc** returns to the full shell. To compare against the underlying model from the same camera, open Preview settings and toggle **Engraved names**. Zoomed-out world views omit subpixel lettering.

One removable insert carries each exact registry ID, including the space and mixed case in `The Backrooms`. The [facade survey](web/constellation/engraving-survey.json) records 105 existing plates and six usable lintels at CHAR-67, COUNTERFOIL-29, LOTMARK-31, SIEVE-50, KEDAI-35 and BLINDSTAIR-42. Rectangles refer to the full 480-pixel orthographic elevation, with a one-pixel extension to measure TOPLINE-30's oblique right return. The [fitted geometry](web/constellation/engravings.json) uses the original, detail and overview surfaces. Each seat has 533 depth samples on the matching full Tripo mesh. Sampled clearance does not certify contact at every edge.

The approved images guide placement and contrast. The specific typeface, stone grain and depth are design choices. Inter outlines from the bundled [licensed font](web/constellation/fonts/inter-LICENSE.txt) form actual openings with bevels, solid counters and dark floors 4.2–7.5 mm below the face at site scale. Four countersunk corner fasteners and a neutral mineral texture are shared details. The source shell, baked lettering, dimensions, entrance, site transform and independent lights remain intact.

### Blender handoff

Run the following in `examples/observatory` after installing the package dependencies. Use a fresh output directory. The first two commands produce the full F01 layer. The third produces a plate for a single untransformed GLB.

```sh
node scripts/constellation-engraving-export.mjs "$BUILD/F01-Engraved-Names.glb"
blender --offline-mode -b --factory-startup --disable-autoexec --python-exit-code 1 -P scripts/constellation-engraving-blend.py -- "$BUILD/F01-Engraved-Names.glb" "$BUILD/F01-Engraved-Names.blend"
node scripts/constellation-engraving-export.mjs "$BUILD/DRUMHOUR.glb" --local DRUMHOUR-55
```

In the registered original-shell F01 scene use **File → Append → F01-Engraved-Names.blend → Collection → F01 | Engraved names**. Keep the collection at the world origin. The file contains 11 campus subcollections and 111 independent meshes with a packed texture. Use the world GLB or the Blender collection once, since importing both duplicates the same layer. Local exports retain the source room origin and need the same parent transform as their shell.

Rebuilding the seats requires the private original delivery and the matching studio assets. With NumPy, SciPy, Pillow, FontTools, Brotli, Shapely 2.1+ and a C++17 compiler available, run the following. The intermediate master depth grids stay outside the public checkout.

```sh
node scripts/constellation-engraving-depth.mjs "$DELIVERY" "$BUILD/plate-depth.json"
OPENBLAS_NUM_THREADS=1 python3 scripts/constellation-engravings.py "$STUDIO/assets" "$BUILD/plate-depth.json" --check
node --test scripts/constellation-engraving.test.mjs
```

## Preview glass, lights and signals

Open [VARIANT-89 to CURBSIDE-88](http://127.0.0.1:4173/constellation.html#trace/VARIANT-89/CURBSIDE-88) or choose **Connections → Trace** on any declared request. Select **Error** for the receiver to stop the pulse. **Inactive** darkens the lighting and leaves an idle cable. Return both endpoints to **Active** to resume. The top controls apply to the current room, pair, campus or whole world. A trace follows the direction of the selected request, even when there is a reciprocal request.

**Preview** hides or shows the additions in place. The sliders button controls glazing, lights, physical connectors, pulses and speed (0.25× to 2×). **Reset preview** restores the demonstration mix. Motion starts paused when the browser requests reduced motion. The simulation lives in this tab until reload. It sends no jobs, changes no project records and represents no measured throughput or service health.

| Layer | How to inspect it | Coverage and limits |
| --- | --- | --- |
| Glazing | Open a room or campus. Orbit and toggle **Reflective glazing**. | [116 panes on 107 shells](web/constellation/glass.json) follow surveyed openings, including curved fronts. Reflections use a studio environment. NIGHTJAR-48, PORTAGE-79, ELSEWHERE-16 and RAVEL-12 have no clear bay to glaze without obscuring solid walls or a doorway. |
| Lighting | Inspect [GRAIN-02](http://127.0.0.1:4173/constellation.html#room/GRAIN-02) through all three states. | [382 likely fixtures](web/constellation/lights.json) span 108 rooms. They come from base-colour marks and triangle positions. RAVEL-12, BLINDSTAIR-42 and CRISPER-54 lack a reliable painted fixture. The renderer adds window-head strips where applicable and point lights in close views. When dimming, a temporary texture suppresses painted mint highlights. Switch Preview off to restore the original display materials. |
| Proposed connections | In the world, start with 18 routes. Toggle **Show all world conduits** for the entire network. A campus shows local pairs. | [111 roof contacts](web/constellation/sockets.json) anchor [90 routed conduits](web/constellation/routing.js) for 101 directed requests. Eleven reciprocal pairs share a cable. The Backrooms, CHAR-67 and AL1C3-00 have no declared request. Routes avoid other room envelopes. Structural support, crossings with service hardware and installability remain unverified. |
| Existing infrastructure | In the world, enable **Pulse existing trunk lines**. Use map layers to control service and work visibility. | [68 original Blender paths](web/constellation/paths.json) retain 30 work paths, 11 service ties and 27 economy paths. The extra animation follows the work and service centerlines only. The direction reflects spline order. The original receivers remain independent of proposed room connections. |

The glass, fixtures, sockets and pulses are viewer additions. The source meshes, doors, materials, scale and placement matrices stay intact. Keep display settings separate from any future telemetry adapter.

## Source of truth

| Layer | Authority | Scope |
| --- | --- | --- |
| Sites and support geometry | [F01 assembly at 157da29](https://github.com/Spawn-Backrooms/spawn/tree/157da29cba07633a50347ab257922b6da6f66921/examples/observatory/authoring/shells-f01) | 11 campuses, 111 sites, 30 work paths, 27 economy paths and 11 service ties |
| Room shapes | [Original Tripo delivery register](authoring/shells-f01/tripo-originals.csv) and [viewer matrices](web/constellation/placements.json) | Positive uniform scale, rotation and translation. Preserve source proportions, handedness, facade and detached structures. No doorway cuts, fillers or interior replacements. |
| Work and records | [Registry](web/constellation/registry.json) with source hashes | 100 blueprints, 8 native targets, 3 other rooms, 325 stages, 101 declared requests and 537 artifact records |
| Public service lookup | Optional private-package directory snapshot | Capture date and exact native room ID required. Inbox and service matches are distinct. Omitted results convey no availability determination. |
| Project evidence | [Read-only projection](web/constellation/observations.js) | A user-initiated, same-origin HTTPS project snapshot can show current checkpoint evidence and retained reviewed returns at the source. |

The world is an inspection surface. Separate the authored routes, the optional dashed requests and any observed work. A return at the source cannot establish a named recipient or an active pair. Selecting a room never starts a job, sends a message or opens a payment flow.

The registered formation is preserved even where a landing misses the original sill. CASTING-80 has a measured 1.076 m offset and FIELDNOTE-26 has no confirmed offset. Preserve those differences for review before traversal work. Exterior spans are measured in the model's local axes at the registered scale. They include protrusions and cannot establish interior clearance.

## Distribution

The clean checkout contains the geometry-only room overview, generated structure mesh, registry, renderer, fonts and visibility kernel. The viewer uses Three.js r180 with a hardware WebGPU adapter when available, WebGL 2 otherwise, and the directory when graphics are unavailable. The [Rust kernel](scripts/constellation-visibility/README.md) runs as WebAssembly with an equivalent JavaScript fallback.

The separate studio package keeps texture-bearing assets outside the repository. The world loads eleven campus models totaling 9,527,088 bytes. Campus inspection prioritizes up to eight close models, with two transfers at a time. Close models retain the three material maps at 1K and approximately 72,000 triangles each. Surface details and small protrusions can soften. Preserve the original GLBs as masters. Never copy project snapshots, owner data or credentials into a static package.

1. Build the close models with [the Blender detail builder](scripts/constellation-detail/build_detail.py) from the verified originals and their registered reduction donors.
2. Follow [the overview builder](scripts/constellation-assets/README.md) with the same private asset root. The roster is the `rooms` array from the registry. Keep the textured outputs in the studio's `assets` directory. Only the untextured result belongs in the public viewer.
3. Run `node scripts/constellation-release.mjs "$STUDIO"`. It validates all 111 model identities, their GLB byte hashes and their campus membership, and checks the original GLBs when the delivery folders are adjacent. It stages a standalone frontend in the studio directory. An optional `assets/directory.json` holds a dated public routing lookup. [The reader](web/constellation/directory.js) matches each listing by native ID and exact room name.
4. Run `HOST=127.0.0.1 node "$STUDIO/serve.mjs"` and open [the local studio](http://127.0.0.1:3000/). Keep the asset directory private. There is no automatic upload or CDN publish.

## Optional studio props

See the [furnishing checkpoint](FURNISHINGS.md) for current coverage, private viewer instructions and [remaining work by room](FURNISHING-OPEN.csv).

A studio can add static equipment to a selected room by bundling its reviewed GLBs beside `assets/props/placements.json`. The public viewer ships without this bundle. A room-only view attaches its instances beneath the existing shell placement. Leaving that room releases the instances and their GPU resources. Campus, pair and engraving views keep their existing presentation.

```json
{
  "version": 1,
  "assets": {
    "parcel-trial": {
      "file": "parcel-trial.glb",
      "bytes": 1234,
      "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    }
  },
  "instances": [
    {
      "id": "parcel-trial-on-tray",
      "roomId": "PARCEL-90",
      "assetId": "parcel-trial",
      "matrix": [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]
    }
  ]
}
```

The example uses a placeholder digest, byte count and identity matrix. Supply the actual binary metadata and a measured **asset-to-raw-shell** transform. The matrix uses glTF's right-handed Y-up axes and column-major order. It preserves the asset's internal node transforms. The shell parent supplies the registered site transform, including its scale. To fit a metre-authored prop using a world-space transform, compute `inverse(siteMatrix) × propWorldMatrix`. Register each instance under an exact room ID, including the space and capitalization of `The Backrooms`. Reuse asset IDs for repeated geometry and give each instance a unique ID.

Package each prop as a static GLB with embedded buffers and images. Use a local filename consisting of letters, digits, periods, underscores and hyphens. Keep only that manifest and its listed GLBs in the props directory. The studio release checks their digests and references before enabling the layer. Opening the public viewer or a studio built without a prop bundle makes zero prop requests. A failed prop transfer leaves the room available. Reselect the room after correcting or restoring an asset to retry.

## Connect project observations

Mount the viewer and its relative resources at the signed-in SPAWN origin over HTTPS. **Catalog → Check project access** reads the current session from `/api/v1/auth/session`, validates the local public atlas and reads `/api/v1/projects/{project_id}/backrooms/bull-coverage` with that session. The client accepts a complete owner-scoped ordinary-room census matching the pinned definition hashes and request vocabulary. Ambiguous room instances cannot bind a checkpoint. Access failures, incomplete evidence and unknown formats leave catalog mode available. There is no polling or local storage. Clear the snapshot explicitly, by leaving the tab, or after five minutes.

Production hosting, authorization, capacity and physical-device testing remain separate acceptance work. Use [#830](https://github.com/Spawn-Backrooms/spawn/issues/830) for service and projection coverage and [#1272](https://github.com/Spawn-Backrooms/spawn/issues/1272) for viewer and journey qualification.

## Reproduce the checks

```sh
python3 scripts/constellation-registry.py --check
python3 scripts/constellation-placements.py --check
npm test
node --test scripts/constellation-visibility/visibility.test.mjs
npm run check
```

With the private delivery root available, add `--models "$DELIVERY"` to the placement check to recompute extrema directly from the original GLBs. Rebuild support geometry by opening the pinned master with Blender in background mode, running `scripts/constellation-structure.py -- "$BUILD"`, then running `node scripts/constellation-structure.mjs "$BUILD"` after `npm ci`.

With Playwright and Chromium available, run `node scripts/check-constellation-browser.mjs` against the local checkout server. Supply `http://127.0.0.1:3000/` to exercise the private package. Set `CHROMIUM_PATH` if using a system browser and `SOFTWARE_GL=1` for a software-only smoke test. The replay checks all 11 campus lists, all 111 room selections, both endpoints of every request, stage counts, trace controls, preview reset and a return visit. Studio mode also requires 111 distinct close-view downloads and no initial detail transfers. It issues no project requests.


To reproduce the display registers from the private studio assets, use the same detail files and the checked-in facade measurements.

```sh
OPENBLAS_NUM_THREADS=1 python3 scripts/constellation-glass.py "$STUDIO/assets" --check
python3 scripts/constellation-lights.py --assets "$STUDIO/assets" --output "$BUILD/lights.json"
cmp "$BUILD/lights.json" web/constellation/lights.json
blender --offline-mode -b --factory-startup --disable-autoexec -t 1 --python-exit-code 1 -P scripts/constellation-sockets.py -- --assets "$STUDIO/assets" --check
blender -b authoring/shells-f01/Observatory-Review.blend --offline-mode --disable-autoexec --python-exit-code 1 -P scripts/constellation-paths.py -- --check
```

### Interior studies

In the private studio, select **View interior study** in an eligible room or navigate to `/#study/THUMBPRINT-81`. The button returns to the registered original. Changing rooms, opening an engraving or tracing a connection also leaves the study. The overview, lamp controls and campus placements use the original room registry.

The optional `assets/studies/placements.json` follows the prop format above. It also needs a `sourceHashes` object that maps each room ID to its original Tripo SHA-256. For each participating room, include exactly one instance with `kind` set to `interior`, its own asset and an identity transform. Set the remaining instances to `kind` equal to `prop`. Export both in the local, Y-up coordinates of the original room. Keep the scene scale and global transform on its existing parent.

The release validates these files and sets the studio flag. Opening a study loads only the selected set. Until the viewer has verified and parsed all its models, the original stays visible. An interrupted load releases staged resources. The public edition has no study files or transfers.

# F01 Constellation

Run `npm start` from `examples/observatory` with Node.js 24. Open [the world](http://127.0.0.1:4173/constellation.html), [Film & visual art](http://127.0.0.1:4173/constellation.html#campus/visual) or [GRAIN-02](http://127.0.0.1:4173/constellation.html#room/GRAIN-02). The existing four-building view and archived Blender checkpoints remain available.

Select a campus and a Backroom. **Work** shows the room's intended workflow, participants, inputs and deliverable where the public atlas supplies them. **Connections** follows requests in either direction. For example, GRAIN-02 can send restoration material to SPLICE-01 for shot planning. **Details** includes site identity, exterior spans, entrance registration and authored artifact records. No new equipment is installed. Use **Directory** for an unobstructed list, **/** for search, **F** for a new fit and **Esc** to move up one level.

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

With Playwright and Chromium available, run `node scripts/check-constellation-browser.mjs` against the local checkout server. Supply `http://127.0.0.1:3000/` to exercise the private package. Set `CHROMIUM_PATH` if using a system browser and `SOFTWARE_GL=1` for a software-only smoke test. The replay checks all 11 campus lists, all 111 room selections, both endpoints of every request, stage counts and a return visit. Studio mode also requires 111 distinct close-view downloads and no initial detail transfers. It issues no project requests.

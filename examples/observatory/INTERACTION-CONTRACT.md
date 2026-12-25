# SPAWN Observatory — interaction contract

## Purpose and evidence

The user approved continuing from the four architectural masters into an interactive world view. The source of geometry is the previously delivered `cluster-02.glb`, the four source masters, and their manifests. The geometry is an authored reconstruction of the user's visual direction; dimensions use authoring meters and are not measured real buildings. No production telemetry, wallet, identity, transaction, or job execution is connected.

The central task is to inspect how distinct architectural spaces connect. Three.js owns one WebGL canvas because actual depth, room interiors, occlusion, and attached ports matter. DOM/SVG alone would not expose the authored geometry. DOM controls and summaries provide exact reading and keyboard access. A static poster appears during loading only. If WebGL fails, a Canvas2D diagram owns the focal view, combining an orthographic architectural render with projected curves, building hulls, and port anchors. Neither fallback is visible while WebGL owns the scene.

## Renderer and frames

| Layer | Frame | Owner | Check |
| --- | --- | --- | --- |
| Source geometry | Blender Z up, front −Y | Source asset build | Existing asset validation |
| Browser geometry | glTF Y up, front +Z | Export and GLTFLoader | `(x,y,z) → (x,z,−y)` |
| Ports and curves | glTF world coordinates | Asset preparation | Anchors measured against source nodes |
| Labels and picking | Camera projection to viewport pixels | Scene module | Labels and hit targets share object identity |
| Text and controls | CSS pixels | DOM shell and app state | Responsive and keyboard checks |

One renderer and one camera are active. Default view is an elevated perspective of the complete cluster. Other named states are front, top, and selected-building focus. Camera transitions triggered by the keyboard or reduced-motion preference are immediate. There is no idle auto-orbit. Reset restores the whole cluster. Model height, world orientation, and relative placement remain consistent.

The scene resolves readiness after asset loading and initial render preparation. It caps pixel ratio for mobile/GPU cost, resizes with its host, and disposes controls, geometry, materials, textures, image bitmaps, environment targets, and renderer on replacement. Context loss produces a visible recovery path. Screenshot export captures the scene with a label explaining its illustrative status.

## Encoding ledger

| State or datum | Visual channel | Meaning | Does not imply |
| --- | --- | --- | --- |
| Authored practical lighting | Green `#4CFFA9` | SPAWN material identity | Health, money, or job success |
| Work route | Green physical curve | Proposed OUT-to-IN connection | Observed delivery |
| Economic attachment | Natural copper cable bundle | Proposed ECON-to-ECON relationship | Value, transfer volume, balance, or custody |
| Selection | Green outline/marker and active UI | User's current building/port | Alert or economic importance |
| Demo marker | One marker on one work curve | Illustrative handoff at a known timeline position | One real job, rate, or throughput |
| Hidden layer | Removed route/annotation layer | User's filter | Deleted source data |

The demo lasts 24 seconds. App time is the only clock; the scene receives normalized time. Work route 1 is active from .08 to .28, route 2 from .28 to .50, and route 3 from .58 to .80. Motion follows the original cubic controls. Marker size and speed are schematic, not quantitative. Paused and scrubbed states show the same position for the same time. Playback stops at the end and when the document becomes hidden. Reduced motion uses explicit steps instead of traveling particles.

## Interaction state machine

| State | Entered by | Response | Exit |
| --- | --- | --- | --- |
| Loading | Initial load or retry | Poster, progress, usable explanatory shell | Successful initial render or visible error |
| Overview | Load or reset | Complete cluster and selected-building summary | Selection, view change, navigation |
| Selected | Building button, label, scene pick, 1–4 | Inspector, selected marker, synchronized list | Another building |
| Port inspection | IN/OUT/ECON/GOV button or marker | Relevant port position and connection summary | Another port/building |
| Focused | Focus or F | Fit selected building | Reset, view choice, orbit |
| Playing | Play | Illustrative timeline and route marker | Pause, scrub, document hidden, end |
| Diagram fallback | WebGL or model failure | Interactive orthographic render, projected routes, selection, port inspection, pan/zoom, focus/reset, playback, export, retry | Successful 3D retry |

Drag rotates; wheel/pinch zooms; right drag/two-finger pan moves the view. Explicit zoom, reset, focus, named views, and a building list are drag alternatives. The canvas owns these gestures only inside its viewport. There is no device camera, microphone, XR, location, notification, or account permission request.

Desktop uses an immersive scene with a small building navigator and side inspector. Portrait preserves the scene and moves inspection into a closable sheet. Target size is at least 40–44 CSS pixels. Focus is visible; semantic buttons and inputs remain keyboard accessible. Escape closes the inspector/help dialog. Selection, camera preset, and layer state may be restored through validated URL parameters; invalid values fall back to defaults. No private or financial state enters the URL.

## Performance and fallback

The web asset preserves source triangle count; compression and texture encoding are recorded separately. Static buffers are uploaded once. Playback changes only marker transforms; it does not rebuild geometry. Picking is limited to the small building set and throttled for pointer movement. The target is responsive 30 fps playback and idle-on-demand rendering, not a guarantee on every GPU. Desktop/mobile measurements are reported only when actually observed.

One context avoids multiple-scene memory pressure. The large architectural asset and transparent glazing remain the principal GPU costs. No cross-device battery or thermal claims are made. A local poster supports incomplete loading. The interactive Canvas2D fallback uses one canvas, hull-based picking, projected cubic curves, and DOM labels. It supports the same inspection and demo state while replacing 3D orbit with flat pan/zoom; front/top presets are unavailable. Diagram connections are overlays and do not reproduce 3D occlusion. If the fallback itself fails, the poster and DOM summaries remain. There is no live data freshness promise, reconnection stream, or offline service worker in this prototype. First load requires connectivity; retry is explicit after failure.

## Verification gates

- Check JavaScript syntax and all local asset/import references.
- Verify optimized geometry, scope identities, port coordinates, material emission, and declared counts.
- Inspect desktop and portrait compositions using the supported browser preview.
- Exercise building/port selection, route filters, camera presets/reset/focus/zoom, demo play/pause/scrub/end, screenshot export, help, and retry/fallback.
- Confirm no blank WebGL canvas or duplicated poster when ready.
- Review reduced-motion and keyboard handling; record any browser/device verification limits.

## API references

- [Three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html)
- [Three.js OrbitControls](https://threejs.org/docs/pages/OrbitControls.html)

The shipped runtime is pinned to Three.js r180 and includes its local license. No external CDN is required by the viewer.

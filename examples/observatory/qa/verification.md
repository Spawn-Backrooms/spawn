# Verification — SPAWN Observatory

Date: 2026-12-06. This record distinguishes source validation from observed browser behavior.

## Validated assets

`asset-validation.json` records preservation of all 624,394 triangles, 16 anchors, building identities, connection names, base material colors, practical light definitions, and losslessly encoded texture pixels. The bundled decoder also decoded all 178 compressed buffer views byte-identically to the encoder-version decoder across 33,016,136 decoded bytes.

`static-validation.json` records unique HTML IDs, complete local HTML assets, resolved local module imports, and all required application control IDs. All three application modules and the asset-preparation script pass Node syntax checking.

## Observed browser results

The supported cloud browser explicitly reports `GL_VENDOR = Disabled, GL_RENDERER = Disabled`. The primary renderer correctly enters the visible diagram fallback. The 3D renderer's appearance, camera behavior, and GPU performance could not be directly verified in this browser.

The **actual Canvas2D fallback**, with the actual model render and projected connections, was checked at a 1363 × 936 desktop viewport and a 390 × 844 embedded portrait viewport. The portrait check exercises responsive layout in the same browser; it is not a physical mobile-device test.

| Check | Observed result |
| --- | --- |
| Initial load | Architectural diagram and connection layers appear; the poster and loading overlay disappear |
| Building selection | Clicking the PYRAMID model and using keyboard `1` synchronize labels, list, inspector, and URL |
| Port inspection | DOME ECON shows its authored coordinates and three economic attachments; IN shows two incoming work routes |
| Ports filter | Unchecking Ports removes port labels; changing buildings preserves the unchecked state |
| Economic layer | Unchecking Economy removes global copper links while retaining the model's physical copper fittings |
| Timeline scrub | Setting `.42` displays `00:10 / 00:24` and Editorial handoff with the route marker |
| Playback | Play becomes Pause; elapsed time advances; playback reaches `Sequence complete` at `00:24 / 00:24` and stops |
| Restart | Returns to Ready to trace at `00:00 / 00:24` |
| Focus/reset | Building focus and whole-cluster reset work in desktop and portrait layouts |
| Image export | Browser download completed; PNG verified at 1017 × 756 and 535,056 bytes with nonblank image data |
| Help | Opens as a modal dialog with navigation and encoding instructions and closes correctly |
| Portrait inspector | Opens for selected building; Escape closes it and restores focus to Inspect |
| Portrait composition | Four building IDs remain on one line; diagram notice is outside the model; controls remain accessible |
| Reload | Selected building and layer state restore from validated URL parameters; final initial paint is nonblank |

## Corrections made from inspection

| Before | After | Why |
| --- | --- | --- |
| Scrubbing read the range after pausing had reset it | Capture input value first | Scrubbing reaches the requested point |
| Port selection implicitly enabled port visibility | Explicit filter state controls visibility | Building selection preserves layer choices |
| Play icon stayed unchanged during playback | Icon switches to Pause | Visible feedback matches action and accessible label |
| Initial Canvas2D resize could clear the completed draw | Decode image before readiness; synchronously repaint true resizes | Ready means the scene has been painted |
| Portrait building names wrapped | Full-width two-column selector and nonwrapping IDs | All model identities remain readable |
| Portrait fallback notice covered the model | Compact notice beside camera controls | Architecture stays visible |
| Mobile close left focus on a hidden inspector control | Escape restores Inspect focus | Keyboard navigation remains predictable |

## Limits

- Primary WebGL rendering is implemented and syntax/asset checked, but was not interactively verified on a WebGL-capable browser in this environment.
- Reduced-motion behavior, visibility pausing, cleanup, and error recovery were reviewed in code. Browser preference emulation, actual context restoration, offline networking, and physical touch gestures were not separately exercised.
- No frame-rate or thermal performance guarantee is made. Rendering statistics report CPU submission timing, not measured GPU frame time.
- Playback and economic attachments remain illustrative. No live agents, permissions, balances, or payment execution are connected.

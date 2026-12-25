# Full-resolution trial with retained bicubic filtering

This is the technically passing browser trial from `93a0572cdf5562eb1c248cab9017be6a91ab040a`. It recovered detail compared with the half-resolution trial, but independent inspection still found mildly frosted transmission in the authored clear panes. It is historical evidence, not the selected final browser result.

- [Workflow run](https://github.com/Spawn-Backrooms/spawn/actions/runs/47986058780)
- [Original artifact with all 14 PNGs](https://github.com/Spawn-Backrooms/spawn/actions/runs/47986058780/artifacts/16135662155)
- Artifact ZIP: 10,688,730 bytes; SHA-256 `bba1c0c82700c76a7f8d9505dbd7630f5e5fdd74741a621ba697131c0848cd28`.
- Unmodified receipt SHA-256: `46e88ab02bb9122fd0875d826d4804847a430fc31b90fb78c37ec72f1ee02958`.
- Render input: `8ed963c96327865f7c5bab320a588051b2e0193598079228cda5f7a22b4fd08e`.
- Browser input: `13497e828f9355e2f39daa163dc79333103ca414301bfc3e098e7ecf1c4c152b`.

All five Observatory jobs passed. The reference runner passed 18 groups with zero failures, cleanup errors, page errors or outbound service requests. All 14 actual PNG byte lengths and hashes matched the receipt. Chromium 151.0.7922.34 ran WebGL2 through ANGLE/SwiftShader with Node v24.22.3. The actual run took 617.078 seconds, with maximum readiness 34.806 seconds and maximum screenshot capture 527 milliseconds. Time limits were unchanged. These measurements do not establish hardware-GPU or physical-device performance.

Actual post-draw observations verified that both authored glass materials retained roughness 0.035, transmission 1, IOR 1.46 and zero volumetric thickness. The Room/Neutral transmission sampler measured 1280 × 720, matching the viewport. In the narrower Room comparison, it measured 676 × 380 inside the 676 × 423 canvas. The observed values and frame identities are in the receipt, rather than inferred solely from the renderer property.

## Independent visual finding

Full resolution restored shelf compartments, tabletop shapes and furniture silhouettes relative to the half-resolution trial. The remaining uniform softness still made panes read mildly frosted. Native-size inspection found soft archive case boundaries, a softened lantern chair back/arms, and softened partition/monitor/desk edges behind the GRAIN side pane beside the crisp open central bay. This is a spatial filtering finding, not a demand for the nearly invisible alpha treatment or pixel identity of the previous version.

Interior remained unobstructed and byte-identical to the preceding R5 trial. Service recesses, frame/sill construction, camera positions and connections remained sound. No new large emitter disk or sphere appeared in the four views. The next bounded correction targets the extra transmission-filter convolution only for the newly authored near-clear thin glass, retaining reflection, tint, source values, geometry, fixed cameras and original-master shaders.

All actual PNGs are additionally retained in the private review source. This result records neither owner visual acceptance nor production approval or installation.

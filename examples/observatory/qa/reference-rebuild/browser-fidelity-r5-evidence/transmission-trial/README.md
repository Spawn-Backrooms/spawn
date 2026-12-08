# Rejected half-resolution transmission trial

This is the actual technically passing, visually rejected browser trial from implementation commit `8846afb0ed1744e806c5e89f8c67bad90086b364`. It is retained as historical evidence, not the selected browser result.

- [Workflow run](https://github.com/Spawn-Backrooms/spawn/actions/runs/47983224726)
- [Original artifact containing all 14 PNGs](https://github.com/Spawn-Backrooms/spawn/actions/runs/47983224726/artifacts/16134066353)
- Artifact ZIP: 10,678,349 bytes; SHA-256 `4ca556fe8b9aea49cc52b50d0bc0e2cf3f07c8985ca74ab5fc4d00199837de3b`.
- Exact JSON receipt SHA-256: `847a74b18eedfc4be7c3c87edcfc194812b37c8a7459f251e95169eb20de7bd8`.
- Render input: `8ed963c96327865f7c5bab320a588051b2e0193598079228cda5f7a22b4fd08e`.
- Browser input: `0cf1050e0f96c6e66093f42f4120caff17d62cc977be73fc7653581d0022c00c`.

All 18 functional/integrity groups passed with zero failures, cleanup errors, page errors or outbound service requests. All 14 downloaded PNG byte lengths and SHA-256 hashes were verified against the unmodified receipt. The run used Chromium 151.0.7922.34 with ANGLE/SwiftShader and Node v24.22.3. It took 508.364 seconds; the maximum readiness wait was 20.205 seconds and maximum screenshot capture was 558 milliseconds. These are actual software-rendered measurements, not hardware or physical-device evidence.

## Why this trial was rejected

Independent inspection of the four actual fixed-camera captures found a clear-glazing regression. World and Room archive shelves and lantern furniture blurred into broad blocks behind transmitted panes. Neutral retained a clear central open GRAIN bay, but its side review station and adjacent lantern interiors lost readable edges. Interior itself remained unobstructed. Deeper service cavities and preserved camera bindings did not compensate for the loss of visible occupied-room detail.

The exported material retains transmission 1, roughness 0.035 and IOR 1.46. The runtime used `transmissionResolutionScale = 0.5`; the pinned Three shader also uses a minimum effective roughness and bicubic mip sampling. A full-resolution transmission comparison is required before attributing the visual loss to either factor or selecting a correction. This trial does not establish that authored material changes are necessary.

The public receipt preserves the exact original test result. All actual PNGs are additionally retained in the private review source. Owner visual acceptance, production approval and installation remain unrecorded.

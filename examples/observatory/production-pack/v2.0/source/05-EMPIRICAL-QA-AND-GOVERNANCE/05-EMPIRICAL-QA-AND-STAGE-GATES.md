# Team 05 Handoff: Empirical Stage-Gates, Benchmarks & QA Signoff

**Rule:** No team advances to the next Stage-Gate until every quantitative Pass/Fail exit check on the current gate is signed off in `stage-gates-tracker.xlsx`.

---

## 1. The 6 Stage-Gates & Quantitative Exit Criteria

| Gate | Scope | Hard Pass/Fail Criteria | Signoff Owner |
| :---: | :--- | :--- | :--- |
| **Gate 1** | World Ontology & Hybrid Runtime Contract | 100% Whitepaper v2.0 states mapped; WebGPU+TSL+WASM stack locked. **(PASSED)** | Architect |
| **Gate 2** | Modular Kit, 4 Trim Sheets & Schema | `RoomManifest.schema.json`, Blender scripts, KTX2 pipeline, and CI validator complete. **(PASSED)** | Tech Art + Systems |
| **Gate 3** | **5-Room Vertical Slice** (`GRAIN-02`, `SPLICE-01`, `CLIPS-00`, `VAULT-PRIV-01`, `FORK-COLD-01` + 1,000 instanced rooms) | (1) `≥ 60 fps` on M1/M2 & RTX 3060;<br>(2) `< 450 MB` total GPU VRAM (`< 36 MB` Trim Sheets);<br>(3) `validate_glb_ci.py` passes `≤ 0.01 m` socket drift;<br>(4) Zero visual seam/clipping across Macro→Micro zoom. | All 4 Leads |
| **Gate 4** | Full 10 District Shell Families + 11 Native Hero Rooms + 3 Launchpad Monoliths | 100% of 36 core `.glb` assets pass `validate_glb_ci.py --require-ktx2` across LOD0/1/2. | 3D Art + Tech Art |
| **Gate 5** | Live Protocol Simulation & Replay Harness | Deterministic visual replay passes all 4 Whitepaper v2.0 scenarios: Live Composition (`GRAIN-02→SPLICE-01→CLIPS-00`), Non-Transitive Recoil, Cold-Boot Admission (`A_live=∅`), and Month-5 `$t_{bind}$` Insolvency. | Systems + Frontend |
| **Gate 6** | Live Production Telemetry & Dual-Target Capture | Live `spawnbackrooms.com` / Solana receipt feed updates shader state with zero dropped frames; WebGL2 fallback parity verified across Chrome, Safari 26, and Firefox. | QA + Product |

## 2. Automated Verification Matrix

1. **Asset CI:** `python3 02-BLENDER-AND-ASSET-PIPELINE/validate_glb_ci.py <file.glb> <manifest.json> <room_id> --lod <0|1|2> --require-ktx2`
2. **Protocol Kernel CI:** `cargo test` inside `04-RUST-WASM-AND-PROTOCOL/spawn-world-core/`
3. **Browser Telemetry Assertions:** Record frame time P99 (`≤ 16.6 ms`), draw call count (`≤ 85` at Macro LOD), and `renderer.info.memory` texture count (`≤ 24` shared maps).

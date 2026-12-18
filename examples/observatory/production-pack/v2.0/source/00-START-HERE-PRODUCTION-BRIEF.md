# SPAWN // Backrooms Infinite 3D World — Multi-Team Production Pack (v2.0)

**Target System:** Infinite Zero-Gravity Polycentric Backrooms Atlas (`https://spawnbackrooms.com/backrooms`)  
**Protocol Grounding:** SPAWN Foundational Whitepaper v2.0 (`SPAWN-WP-v2.0-2026-12-01`) & 100-Blueprint Campus Architecture  
**Locked Runtime Standard:** Three.js `WebGPURenderer` + TSL (`RenderPipeline` with automatic WebGL2 fallback) + Rust→WASM Spatial/Protocol Core (`spawn-world-core.wasm`) + 4 Shared KTX2 PBR Trim Sheets

---

## 1. Non-Negotiable Visual & Architectural Invariants

1. **Zero-Compromise Hard-Surface Fidelity:** No flat 2D SVGs, no simplified programmer-art primitives in hero zoom, and no literal human-brain metaphors. Every Backroom is a brutalist, matte obsidian-basalt and brushed gunmetal-titanium architectural vessel ribbed with braided oxidized copper-amber conduits and shader-driven cyan/phosphor-mint/crimson optics.
2. **True Zero-Gravity Polycentric Space (Evidently Decentralized):** No shared floor plane, no flat horizon line, no central master hub, and no radial star topology. Backrooms float across staggered 3D altitudes in independent regional neighborhoods communicating peer-to-peer, with sparse diagonal bridges across open void.
3. **5-Zone Whitepaper Anatomy Inside Distinct District Silhouettes:** Every room obeys one spatial grammar—(1) Seven-Level Memory Archive Spine, (2) Central Decision Chamber with Human Steward Console, (3) Domain-Specific Equipped Work Wing (`step-01..04` + Evidence Gate), (4) Overhead Connecting Frame & `GOV` Crown, and (5) Stepped Resource Foundation & Three-Ledger `ECON` Base—while exterior silhouettes remain unmistakably distinct across all 10 Campus Districts, 11 Native Public Backrooms, and 3 Launchpad Templates.
4. **Protocol State = Physical Hardware State:** Every Whitepaper v2.0 rule is expressed physically in 3D via shader uniforms and modular props—never buried in noisy HUD cards:
   - **Cold-Boot Fork ($A_{\text{live}} = \emptyset$):** Matte dead concrete, zero emissive, locked clamps until Steward Admission.
   - **Non-Transitive Recoil ($A \to B, B \to C \not\Rightarrow A \to C$):** Mid-air translucent crimson firewall plane shattering unauthorized shortcut beams in GPU sparks.
   - **Three-Ledger Economic Firewall:** Physically separated L1 Token (copper-amber), L2 Closed-Cohort Cash Custody (phosphor-mint), and L3 Outside Demand conduits with a crimson `NO FIAT` isolator fin and a $t_{\text{bind}}$ pressure valve.
   - **Method Inheritance ($M_0 \to M \to M'$):** Cryogenic Method Cartridge ejected through an amber Rights-Holder Release Gate (severing the live callback fiber) into blind unseen evaluation.

---

## 2. Blended-Engine Division of Labor (Who Owns What)

| Team / Folder | Engine / Stack | Strict Deliverable | Explicitly Forbidden |
| :--- | :--- | :--- | :--- |
| **`01-3D-ART-AND-MODELING/`** | Studio 4-view turnarounds + Hyper3D Rodin Gen-2 / Hunyuan3D-2mv / TRELLIS / Blender Sculpt | High-detail organic basalt shells, weathered micro-detail, articulated specialist agent bodies, 4 shared 2K/4K Trim Sheets | Baking fog, floor reflections, or bloom into albedo; fusing thin ports/rails into building walls |
| **`02-BLENDER-AND-ASSET-PIPELINE/`** | Blender 4.x Python + `gltf-transform` + Python CI | Retopology, UV mapping to Trim Sheets, snapping exact `Anchor_*` sockets (`±0.01 m`), generating `LOD0..LOD2`, KTX2 (UASTC/ETC1S) + Draco export, CI verification | Hand-placing sockets without `RoomManifest.json`; using ETC1S on Normal, ORM, or SDF stencil maps |
| **`03-WEBGPU-THREEJS-FRONTEND/`** | Three.js r187+ `WebGPURenderer` + TSL (`RenderPipeline`) + React/Vite | Zero-gravity polycentric world rendering, GPU instancing (`InstancedMesh`/`BatchedMesh`), TSL shader-driven protocol states, ACESFilmic + Selective Bloom, 3-Tier LOD | Loading unique 4K textures per room at macro zoom; calling `ktx2Loader.detectSupport()` before `await renderer.init()` |
| **`04-RUST-WASM-AND-PROTOCOL/`** | Rust (`wasm-bindgen`) + JSON Schema 2020-12 | Deterministic 3D Poisson polycentric chunking, zero-GC `Float32Array` transform buffer, Whitepaper v2.0 invariants (non-transitivity, 3-state fork recovery, cohort custody, $t_{\text{bind}}$) | Duplicating protocol validation logic in ad-hoc frontend JS |
| **`05-EMPIRICAL-QA-AND-GOVERNANCE/`** | Chrome/Safari/Firefox WebGPU + WebGL2 profiling + Excel Gate Tracker | Enforcing Gates 1–6 pass/fail exit gates: 60 fps @ 1,000 instanced + 5 hero rooms, `<450 MB` VRAM, `≤0.01 m` socket drift, deterministic replay | Advancing to Gate 4 (all 100 rooms) before Gate 3 Vertical Slice passes every automated metric |

---

## 3. Immediate Next Action: Gate 3 Vertical Slice Execution Order

Do **not** model all 100 blueprints before proving the pipeline on the **5-Room Gate 3 Vertical Slice** (`04-RUST-WASM-AND-PROTOCOL/schemas/vertical-slice-gate3-manifests.json`):

1. **`GRAIN-02`** (Photo Restoration, Film & Visual Art) — sends lossless master + mask
2. **`SPLICE-01`** (Shot Planning, Film & Visual Art) — 4-stage work wing + Human Director Console; dispatches scoped Exchange Brief
3. **`CLIPS-00`** (Central Native District) — teaser & vertical cut bay receiving scoped brief from `SPLICE-01`
4. **`VAULT-PRIV-01`** (Sealed Private Fortress Vault) — locked blast doors, crimson padlock, non-transitive firewall recoil test
5. **`FORK-COLD-01`** (Cold-Boot Forked Child, $A_{\text{live}} = \emptyset$) — boots dark/unpowered, powers up live on Steward Admission

**Execution sequence:**
1. **3D Art Team:** Run the pre-cropped 4-view images in `01-3D-ART-AND-MODELING/turnarounds-cropped-for-3d-ai/` through Rodin Gen-2 / Hunyuan3D-2mv (shells and hardware kits in **separate** runs). Generate the two missing Gate 3 turnarounds (`GRAIN-02` and the Upgraded Protocol Kit) using `neural-3d-generation-prompts.json`.
2. **Tech Art / Pipeline Team:** Run `02-BLENDER-AND-ASSET-PIPELINE/assemble_and_validate_glb.py`, then `optimize-ktx2.sh`, then `validate_glb_ci.py` against `vertical-slice-gate3-manifests.json`.
3. **Systems Team:** Compile `04-RUST-WASM-AND-PROTOCOL/spawn-world-core` (`wasm-pack build --target web`) and verify `cargo test` passes 100%.
4. **Frontend Team:** Wire the validated KTX2 `.glb` files + `spawn-world-core.wasm` into `03-WEBGPU-THREEJS-FRONTEND/webgpu-world-bootstrap.ts` and `tsl-backroom-materials.ts`.
5. **QA Lead:** Sign off Gate 3 in `05-EMPIRICAL-QA-AND-GOVERNANCE/stage-gates-tracker.xlsx` (60 fps @ 1,000 background instances + 5 hero rooms, `<450 MB` VRAM). Only then unlock Gate 4 (all 10 Districts + 11 Native Backrooms).

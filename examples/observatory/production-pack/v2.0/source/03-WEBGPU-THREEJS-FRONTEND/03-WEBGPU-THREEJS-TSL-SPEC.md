# Team 03 Handoff: Three.js `WebGPURenderer`, TSL Shaders & Infinite World Engine

**Audience:** Senior WebGL/WebGPU Graphics Engineers, React/TypeScript Frontend Engineers  
**Target Stack:** React 18 + Vite + TypeScript + Three.js (`r187+`, `three/webgpu` & `three/tsl`) + `@solana/web3.js` + `spawn-world-core.wasm`

---

## 1. Frontier Rendering Architecture (Why WebGPU + TSL)

- **Single Shader Source, Dual Backend:** Every dynamic material is authored in **TSL (Three.js Shading Language)** via `MeshStandardNodeMaterial`. Three.js automatically compiles to **WGSL** on WebGPU browsers (Chrome, Edge, Safari 26+, Firefox) and falls back cleanly to **GLSL** on legacy WebGL2 devices.
- **Critical KTX2 Initialization Order:** You **must** `await renderer.init()` *before* calling `ktx2Loader.detectSupport(renderer)`. Calling `detectSupport` early fails to detect WebGPU compressed formats (BC7/ASTC) and silently bloats VRAM by 6×.
- **Zero-GC WASM Buffer Bridge:** `spawn-world-core.wasm` writes all 1,000+ visible room `4×4` matrices and per-instance state vectors (`powerState`, `shutterOpen`, `econPressure`, `firewallHit`) directly into linear WASM memory (`Float32Array` view), uploaded once per dirty chunk to `InstancedMesh.instanceMatrix` and `InstancedBufferAttribute`.

## 2. 3-Tier Distance LOD Zoom Contract

| Zoom Tier | Camera Distance | Rendered Geometry | Interactive Capabilities |
| :--- | :---: | :--- | :--- |
| **LOD2 (Macro Polycentric Abyss)** | `> 65 m` | `THREE.InstancedMesh` / `THREE.BatchedMesh` silhouettes (`≤3k tris`), rooftop `GOV` beacons, cluster optical arcs, catenary copper cables | Fly/orbit across 1,000+ staggered zero-G Backrooms at 60 fps |
| **LOD1 (Mid District Volume)** | `18 m – 65 m` | Full 4-port exchange hardware (`IN`/`OUT`/`ECON`/`GOV`), crimson firewall emitters, live Exchange Brief Capsules | Click any room to lock camera, inspect 4-port receipts, trigger firewall recoil |
| **LOD0 (Micro Cutaway Interior)** | `< 18 m` | Retracted `BlastShutter_Front` (owned/public rooms), live 5-zone interior, 4-step Stage Track, Human Steward Console, animated specialist bots | Inspect live public room stage activity, flip Steward Admit (`A_live = ∅ → Active`), inspect Three-Ledger `ECON` valves |

## 3. Performance & Visual Quality Guardrails

- **Tone Mapping:** `THREE.ACESFilmicToneMapping`, `toneMappingExposure = 1.18`.
- **Post-Processing:** `THREE.RenderPipeline` (WebGPU) with `pass(scene, camera)` + selective `bloom(scenePassColor, 0.42, 0.55, 0.85)` so only emissives (`> 0.85` luminance) bloom cleanly without washing out matte basalt concrete.
- **Hard Frame Budget:** `≤ 16.6 ms` (60 fps) on Apple M1/M2/M3 and mid-tier RTX 3060 GPUs with `1,000` instanced background rooms + `5` LOD0 hero rooms active simultaneously.

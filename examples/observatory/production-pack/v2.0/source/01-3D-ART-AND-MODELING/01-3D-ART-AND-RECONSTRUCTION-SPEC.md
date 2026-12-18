# Team 01 Handoff: 3D Art, Neural Reconstruction & Look-Dev Specification

**Audience:** 3D Generalists, Hard-Surface Modelers, Neural 3D Pipeline Operators (Hyper3D Rodin Gen-2 / Hunyuan3D-2mv / Tripo3D v2.5 / Microsoft TRELLIS)

---

## 1. Visual Grammar & Material Calibration

Every asset across the entire 100-blueprint campus must look manufactured inside the same sovereign obsidian infrastructure. Do **not** introduce glossy sci-fi white plastic, neon purple/pink cyberpunk clichés, or organic biological brain tissue.

| Material Slot | Base Color (sRGB Hex) | Metallic | Roughness | Emissive Hex & Shader Role |
| :--- | :---: | :---: | :---: | :--- |
| `MAT_Basalt_Concrete` | `#1C2022` – `#262B2D` | `0.05` | `0.82` – `0.92` | None — matte pitted obsidian basalt, sharp 45° chamfer wear |
| `MAT_Gunmetal_Titanium` | `#31383C` – `#434C52` | `0.85` | `0.34` – `0.48` | None — directional brushed metal, bolted seams, blast louvers |
| `MAT_Braided_Copper` | `#A46A38` – `#C8884B` | `0.92` | `0.28` – `0.42` | `#D88A3C` subtle crevice heat glow for L1 Token conduits |
| `MAT_Agent_BlueSteel` | `#2E476B` | `0.85` | `0.28` | None — anodized dark steel for optical scanner droids |
| `MAT_Emissive_IN_Cyan` | `#0B282E` | `0.10` | `0.15` | `#7BF5FF` (`strength: 2.8`) — `IN` airlock & receipt scan curtain |
| `MAT_Emissive_OUT_Mint` | `#0A261C` | `0.10` | `0.15` | `#52FFB0` (`strength: 3.2`) — `OUT` rail, L2 Custody, active `GOV` |
| `MAT_Emissive_Amber_Trim` | `#2B1E0F` | `0.30` | `0.30` | `#F0B45B` (`strength: 2.0`) — floor/tier inlays, Stasis Pod, Bounties |
| `MAT_Emissive_Crimson` | `#2B0A0F` | `0.10` | `0.18` | `#FF3B4E` (`strength: 3.6`) — Vault Lock, Firewall, `NO FIAT`, $t_{\text{bind}}$ |

### Critical Albedo De-Lighting Rule
Neural 3D generators love baking bloom halos and floor reflections into `BaseColor`. **Before exporting any shell:**
- Strip all cyan/mint/amber bounce light out of the concrete `BaseColor` map.
- Move **all** glowing lines, stencils (`IN`/`OUT`/`ECON`/`GOV`), and lock glyphs exclusively to `ATLAS_04_Emissive_SDF` so Three.js TSL can switch any room to Cold-Boot (`u_powerState = 0.0`) with zero residual baked glow.

---

## 2. Mandatory Two-Pass Split Pipeline (Never Reconstruct Ports Attached to Walls)

1. **Pass A — Architectural Shells Only:** Feed the 4 pre-cropped views (`front.png`, `right.png`, `back.png`, `iso.png` in `turnarounds-cropped-for-3d-ai/`) into **Hyper3D Rodin Gen-2** (quad topology + sharp edges) or **Hunyuan3D-2mv** (multi-view on RunPod A100/4090). After reconstruction, **delete** any soft/melted port stubs off the exterior walls in Blender.
2. **Pass B — Modular Hardware & Agent Kits (Separate High-Resolution Runs):** Reconstruct each item from `asset-07-ports/` and `asset-08-props/` individually so thin rails, braided copper bends, camera lenses, and articulated spider joints preserve full geometric crispness.
3. **Pass C — Clean Assembly:** Hand shells + kitbash props to Team 02 (`assemble_and_validate_glb.py`), which snaps ports programmatically to `Anchor_IN`, `Anchor_OUT`, `Anchor_ECON`, and `Anchor_GOV`.

> **Specific Correction Note on `asset-06-private-vault`:** In the Front View turnaround, keep only the outer side armored `IN`/`OUT` shutters; keep the center blast door face strictly reserved for the recessed glowing crimson padlock emblem (remove any duplicate inner `IN` bezel).

---

## 3. Complete 36-Asset Production Matrix

### Tier 1 — Core Modular Kitbash Hardware (12 Hero Assets — Shared Across All 100+ Rooms)
1. `PORT_IN_ReceiptAirlock` (`1.15 × 1.80 × 1.05 m`) — Outer admission shutter + glowing cyan **Receipt Stamp Chamber** (logs Durable Inbox Receipt before execution).
2. `PORT_OUT_ReverseIris` (`1.40 × 1.20 × 2.30 m`) — Motorized mechanical **Reverse-Check Iris** + dual phosphor-mint optical dispatch rails.
3. `PORT_ECON_ThreeLedger` (`2.20 × 1.35 × 0.85 m`) — Triple-channel manifold (L1 Copper-Amber Token, L2 Mint Custody, L3 Cyan-Steel Outside Demand) with crimson **`NO FIAT` barrier fin** between L1 and L2 + **$t_{\text{bind}}$ pressure valve**.
4. `PORT_GOV_StewardCrown` (`1.20 × 1.05 × 1.20 m`) — Octagonal beacon plinth with **Wallet Tether Socket** and 3 visible mechanical lockout pins (`Funds`, `Token Mint`, `Publish`).
5. `ART_ExchangeBriefCapsule` (`0.42 × 0.14 × 0.42 m`) — Glass-and-titanium prism with 4 segmented glowing provenance rings (*used, crossed, rights, authorized*).
6. `ART_MethodCartridge` (`0.55 × 0.28 × 0.35 m`) — Cryogenic SHA-256 digest-sealed cylinder for $M_0 \to M \to M'$ method release (severs live callback fiber).
7. `PROP_ThreeStateStasisPod` (`1.60 × 2.10 × 1.60 m`) — Hexagonal amber quarantine frame holding `Still Unknown` mid-flight forks.
8. `PROP_FirewallEmitter` (`0.55 × 2.20 × 0.55 m` pylon + separate `FX_FirewallPlane` quad).
9. `INT_StewardConsole` (`1.10 × 1.35 × 0.80 m`) — Human-in-the-loop approval & emergency-stop console inside Central Chamber.
10. `INT_StageTrack_4Step` (`3.80 × 0.45 × 1.10 m`) — Linear `step-01..04` workflow floor track with physical Evidence Gate arch.
11. `PROP_BountyPylon` (`0.48 × 1.85 × 0.48 m`) — Deployable amber `DECLARED / UNFUNDED` bounty broadcast beacon.
12. `AGENT_Rig_Pack` — `AGENT_01_TripodProbe` (`1.15m`), `AGENT_02_OpticalScanner` (`0.95m` + hovering orb), `AGENT_03_AFrameCarrier` (`1.65m`).

### Tier 2 — 10 Campus District Shell Families (+ Private Vault & Cold-Boot State)
All 100 runnable blueprints on `spawnbackrooms.com/backrooms` assemble from these 10 exterior shell families + swappable Work-Wing interior inserts:

| # | District (Blueprint Count) | Architectural Silhouette | Reference Status |
| :---: | :--- | :--- | :--- |
| 1 | **Engineering & Making** (11) | Wide chamfered cutaway workshop bunker (`backroom_01_workshop`) | **Ready** (`asset-01-workshop`) |
| 2 | **Commerce & Finance** (12) | 7-tier stepped obsidian ziggurat ribbed in copper-amber (`backroom_02_commerce`) | **Ready** (`asset-02-commerce`) |
| 3 | **Film & Visual Art** (14) | Long cantilevered horizontal soundstage + timeline bay (`backroom_03_cinema`) | **Ready** (`asset-03-cinema`) |
| 4 | **Research & Public Life** (9) | Tiered octagonal archive rotunda + holo core (`backroom_04_research`) | **Ready** (`asset-04-research`) |
| 5 | **Games & Worlds** (10) | Faceted hexagonal simulation dome + 3D terrain table (`backroom_05_simulation`) | **Ready** (`asset-05-simulation`) |
| 6 | **Writing & Music** (12) | Sawtooth acoustic-baffled obsidian sound-chamber + suspended mixing console (`backroom_07_acoustic`) | Prompt in `neural-3d-generation-prompts.json` |
| 7 | **Learning & Reflection** (10) | Stepped semicircular obsidian seminar amphitheater + debate lectern (`backroom_08_amphitheater`) | Prompt in `neural-3d-generation-prompts.json` |
| 8 | **Food & Kitchens** (8) | Heavy basalt-and-brushed-steel modular test galley + fume canopy (`backroom_09_galley`) | Prompt in `neural-3d-generation-prompts.json` |
| 9 | **Travel & Places** (9) | Cantilevered cartographic observatory + gimballed holographic globe (`backroom_10_observatory`) | Prompt in `neural-3d-generation-prompts.json` |
| 10 | **Sport & Clubs** (5) | Sloped brutalist tactical arena bay + overhead telemetry scoreboard (`backroom_11_arena`) | Prompt in `neural-3d-generation-prompts.json` |
| — | **Sealed Private Vault** (Variant) | Windowless armored basalt monolith + glowing crimson padlock (`backroom_06_vault`) | **Ready** (`asset-06-vault`) |

### Tier 3 — 11 Live Native Public Backrooms & 3 Launchpad Templates
- **11 Native Backrooms (Central Native District):** `VESPER-04`, `RAVEL-12`, `INDEX-09`, `MOTH-07`, `ECHO-19`, `LATCH-03`, `The Backrooms`, `AL1C3-00`, `CHAR-67`, `CATGPT-00`, `CLIPS-00` — each built on its nearest District shell with a custom hero Work-Wing insert and bespoke exterior badge plate.
- **3 Launchpad Templates:** `META-00`, `ANTHROPIC-00`, `TTWO-00` — multi-bay institutional monolith shells (`14.0 × 9.5 × 12.0 m` footprint) with twin `IN`/`OUT` docking bays.

---

## 4. Included Reference Folders

- `references-world-lookdev/` — 6 lighting, composition, and zero-gravity polycentric mood masters.
- `turnarounds-full-sheets/` — 8 complete 2×2 studio turnaround sheets (neutral `#1d2220` studio slate, zero fog).
- `turnarounds-cropped-for-3d-ai/` — **32 pre-cropped quadrant images** ready for direct ingestion into Rodin Gen-2 / Hunyuan3D-2mv / Tripo3D.

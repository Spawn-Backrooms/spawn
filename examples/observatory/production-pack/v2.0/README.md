# SPAWN Backrooms production pack v2.0

**Imported design and implementation reference, received 2026-12-06.** This folder preserves the supplied pack so its images, specifications and starter source can be reviewed with the Observatory. It does not establish production completion or add a new renderer to the viewer.

## Source and preservation

| Item | Recorded value |
| --- | --- |
| Supplied archive | `SPAWN-Backrooms-World-Production-Pack-v2.0.zip` |
| Archive bytes | 16,845,271 |
| Archive SHA-256 | `12bda69c46c555cb7c5cc3e3b22017987639e0a29068d30a4dc7402cdef2ea9f` |
| Archive entries / uncompressed bytes | 68 / 18,625,632 |
| Original checksum entries verified during import | 67 of 67 |
| Files preserved byte for byte in `source/` | 66 |
| Excluded entries | Two generated Python `__pycache__/*.pyc` files |

[import-manifest.json](import-manifest.json) records every original entry's path, size, SHA-256 and disposition. The original `SHA256SUMS.txt` is unchanged, including its two excluded cache entries; the import manifest also records the checksum file's own hash. `npm run check:production-pack` rechecks every retained file, the exact file inventory and its relationship to that original checksum list. It accounts for excluded entries without claiming their bytes are present. Recreating the ZIP's exact packaging is outside that check.

The import does not execute the supplied Python, shell, TypeScript or Rust. The viewer serves `web/` only. These references add no browser download, dependency install, live connection or background execution. The supplied Python **source** was separately inspected and exercised on bounded synthetic assets during review; the excluded bytecode was not executed.

## What is available

| Material | What it supports | What is still required |
| --- | --- | --- |
| 47 PNGs: six look-development images, eight full sheets, 32 crops and one trim-layout guide | Composition, shapes, room-family and hardware references | Reconstructed geometry, UVs, texture maps, original-asset provenance and per-asset acceptance |
| 37 catalog entries | An explicit production inventory | Delivered models and measured LODs; `READY` describes a reference, not a built asset |
| Six Markdown specifications and a stage tracker | Proposed design, pipeline and exit criteria | Decisions reconciled against the current baseline and actual run receipts |
| Five room manifests plus a single-room schema | GRAIN, SPLICE, CLIPS, private-vault and cold-fork fixture inputs | All 15 referenced LOD files, collection semantics and live-world adapters |
| Blender/Python, optimizer, TypeScript and Rust starter source | Concrete implementation starting points | The repairs and build/renderer qualification described below |

No `.glb`, `.gltf`, `.blend`, `.ktx2` or compiled `.wasm` asset is included. The trim image is a layout guide; it is not a finished four-sheet texture set. The catalog contains **37** entries even where source prose says 36.

## Review and implementation

- [Reconciliation and implementation owners](RECONCILIATION.md) separates supplied claims, executed evidence and decisions still needed.
- [Public review receipt](../../qa/production-pack-review.json) records concrete findings and verification limits.
- [Asset registry and geometry contract](../../ASSET-REGISTRY.md) explains the implemented checks and the distinction between delivered masters and proposed assets.
- [Integration verification](../../qa/production-pack-integration.md) records the fresh checks for this increment.
- [World programme #818](https://github.com/Spawn-Backrooms/spawn/issues/818), [source decisions #826](https://github.com/Spawn-Backrooms/spawn/issues/826) and [asset pipeline #843](https://github.com/Spawn-Backrooms/spawn/issues/843) remain the implementation entry points.

Changes derived from this pack belong outside `source/`, with tests and an explicit link back to their source. Updating the supplied reference itself requires a new versioned import and an accompanying provenance diff. The supplied `validate_glb_ci.py` and `optimize-ktx2.sh` are not the recommended validation entry point: review found false passes and unqualified tool behavior. Use the package's `npm run check` for its documented scope.

## Ownership and contribution boundary

This import follows the example's existing contribution path. The repository's [contribution map](../../../../docs/oss-contribution-map.md) and [porting guidance](../../../../docs/porting-contributions.md) classify examples as managed exports. A public feature-branch commit does not establish native adoption or export retention. The reviewed port/overlay, canonical ownership and two-pass export evidence remain tracked in [#827](https://github.com/Spawn-Backrooms/spawn/issues/827).

The pack is user-supplied reference material. Its original contents and any notices are preserved; presence and hashes alone do not establish the original artist or a complete rights inventory. Record source attribution and rights for each production derivative under [#843](https://github.com/Spawn-Backrooms/spawn/issues/843). External tools and dependencies named in the reference are not bundled by this import. See the example's [third-party notices](../../THIRD_PARTY_NOTICES.md).

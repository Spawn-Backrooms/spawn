# Asset registry and geometry contract

[authoring/asset-registry.json](authoring/asset-registry.json) identifies what the example actually delivers and what the v2.0 production pack proposes. It is an architectural asset contract. It does not define deployed room identity, service availability, permissions, live jobs, balances or settlement.

## Two independent inventories

These two inventories retain the original master delivery and production-pack import. Newly authored models now live in a third, versioned [candidate catalog](web/assets/catalog-v1/catalog.json): 37 source-derived candidates plus three explicit derivatives, with 120 measured GLBs. [ASSET-PRODUCTION.md](ASSET-PRODUCTION.md) describes their source mappings, exports and separate acceptance. The historical proposal statuses below remain unchanged so source provenance is recoverable.

`deliveredAssets` binds four existing masters to exact roots in the unchanged, hash-verified GLB. Each binding names its expected IN, OUT, ECON and GOV anchors, authored scene-world coordinates and actual triangle total. Their subtrees contain 606,922 triangles; the sibling `ILLUSTRATIVE_CONNECTIONS` subtree contributes the remaining 17,472. The registry records the published source revision and whole-model delivery digest. Current totals remain 624,394 triangles and 16 anchors in 21,328,124 bytes.

`proposedAssets` mirrors all 37 source CSV entries with a namespaced proposal ID, original asset ID, category, district label, source gate, reference status and proposed LOD budgets. Every proposal has `deliveryStatus: "not-supplied"`. A catalog's `READY_asset-*` or `BASE_asset-*` field describes a source reference; it does not establish geometry, a running service or authority. The five source room fixtures are checked separately and reference 15 currently unavailable LOD paths.

`modelDelivery` refers to the existing verified model-parts manifest. `referenceImport` refers to the v2.0 source inventory. A new delivered derivative requires a reviewed registry/provenance change and its own artifact hashes; renaming a proposal or changing a source gate cannot make it delivered.

## Validation API

The dependency-free Node entry point [scripts/validate-room-asset.mjs](scripts/validate-room-asset.mjs) uses the example's committed Three.js math module:

```js
import { validateRoomAsset } from './scripts/validate-room-asset.mjs';

const result = validateRoomAsset(glbBytes, {
  rootNode: 'Root_EXAMPLE',
  coordinateSpace: 'root-local',
  tolerance: 0.01,
  maxTriangles: 80000,
  anchors: [
    { name: 'Anchor_IN', expectedPosition: [-4, 2, 0] },
    { name: 'Anchor_OUT', expectedPosition: [4, 2, 0] },
    { name: 'Anchor_ECON', expectedPosition: [0, 0.5, 4] },
    { name: 'Anchor_GOV', expectedPosition: [0, 5, 0] },
  ],
  requiredStructureNames: ['Shell_Exterior', 'Interior_Static'],
});

if (!result.ok) console.error(result.diagnostics);
```

This is an example authoring contract, not the coordinates or cap for the retained masters. The production registry uses those masters' actual data. The result contains `ok`, structured `diagnostics`, measured `metrics` and an explicit `scope`. Validation fails fast; a diagnostic is not an exhaustive error list.

| Input | Meaning |
| --- | --- |
| `rootNode` | Exact unique active-scene node name or explicit node index. |
| `sceneIndex` | Optional explicit scene; otherwise the authored default scene, then scene zero. |
| `coordinateSpace` | Required `scene-world` or `root-local`. Scene-world includes every ancestor and the root transform. Root-local excludes the selected root's transform and its ancestors, retaining descendant transforms. |
| `tolerance` | Required finite positive Euclidean anchor-distance tolerance in glTF units. This registry uses Y-up, right-handed metre units. |
| `maxTriangles` | Required positive safe integer; counts repeated mesh nodes separately within the selected subtree. |
| `anchors` | Nonempty explicit bindings. Each uses `name` or `node` and a three-number finite `expectedPosition`. Resolved anchors must be unique descendants of the selected root. |
| `requiredStructureNames` | Optional unique required names within the subtree. This checks presence and unambiguous identity, not mesh quality, watertightness or collision behavior. |

The checker validates GLB headers, complete aligned chunks, strict UTF-8 JSON and finite numbers; buffer/view/accessor ranges; active-scene hierarchy, cycles and parent ambiguity; matrix/TRS composition; root-scoped anchors; triangle-list cardinality and triangle-strip/fan accounting. Explicit local matrices must have finite TRS decomposition and reconstruct within the component-relative tolerance before the loader-consistent transform is used. This rejects unsupported local shear and singular matrix encoding; valid TRS ancestors may still compose into world-space shear. A room must have triangle geometry. Unsupported sparse accessors, external buffers, Draco primitives and GPU-instancing nodes fail explicitly. Meshopt ranges, declared decoded sizes and virtual fallback storage are checked; decompression is outside this API.

Texture/KTX2 payload validity, index-value bounds, degenerate geometry, skins/morphs/animation, complete glTF conformance, material appearance, GPU behavior, accessibility, provenance and domain authority are outside this geometry profile. `requiredStructureNames` must be populated for a new room's agreed structural contract. The current four-master registry does not retroactively impose the proposed pack's shell/interior/shutter naming convention.

## Commands and CI

From `examples/observatory`:

```sh
npm run check:production-pack
npm test
npm run check
```

`check:production-pack` rehashes all preserved source files, rejects missing/extra files, path escapes and symlinks, checks CSV-to-registry projection, accounts for missing source LODs, verifies model-part reassembly and validates all four geometry bindings. `npm test` runs the meaningful malformed-asset, transform, scene, inventory and HTTP/asset regression cases. `npm run check` combines these checks with the existing actual Meshopt decode, preservation checks, module syntax and local asset delivery tests. They run without installing dependencies or executing the pack's starter code.

No pass message asserts a production gate, a newly qualified renderer or live economics. The current check receipt and its limits are recorded in [production-pack integration verification](qa/production-pack-integration.md).

## Continuing asset production

Preserve the immutable reference import and produce derivatives outside `production-pack/v2.0/source/`. Each derivative needs its own source mapping, version, geometry/root/socket contract, measured LOD budgets, material/texture policy, rights/provenance, tool versions, output hashes and visual acceptance. Texture/codec qualification and repairs to the supplied Blender/export optimizer remain [#843](https://github.com/Spawn-Backrooms/spawn/issues/843) / [#810](https://github.com/Spawn-Backrooms/spawn/issues/810) work. New live entities and state belong to [#828](https://github.com/Spawn-Backrooms/spawn/issues/828), separate from this asset registry.

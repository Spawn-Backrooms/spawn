# Constellation visibility

The browser calls `nativeVisibility()` once per viewer. Pass one `Float32Array` of triples per frame, in stable room order. Each triple contains projected bounding-sphere radius in pixels, frustum visibility (0 or 1), and camera distance in metres. Pass the selected room index or −1. The returned `Uint8Array` is independent of later frames. A change in roster length clears tier history.

| Tier | Rule |
| --- | --- |
| 0 · culled | Outside the frustum, invalid projection or distance, or below the overview threshold. |
| 1 · overview | Enter at 0.6 px and retain down to 0.4 px. |
| 2 · campus | Enter at 18 px or larger and 180 m or closer. An incumbent can remain at 14 px and 210 m. At most eight rooms receive this tier. |
| 3 · focus | Only the selected room, when visible with a finite positive radius and finite nonnegative distance. It uses its own slot. |

Campus candidates rank by `radius / (1 + distance / 240)`. Incumbents get a 12.5% bonus to stabilize the chosen set. Ties follow roster order. Both implementations scan each room once and keep eight ranking slots. The viewer can use these tiers to budget its own loading queue.

From this directory, rebuild with a Rust toolchain that includes `wasm32-unknown-unknown`. The checked-in binary was compiled with Rust 1.85.1. The kernel uses the core library and has no third-party dependencies or runtime imports.

```sh
./build.sh
node --test visibility.test.mjs
```

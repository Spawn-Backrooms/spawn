# Third-party notices — SPAWN Observatory

The authored viewer, procedural modeling code, architectural models and renders
are contributed under the repository's [Apache-2.0 license](../../LICENSE).
The files listed below retain their own notices and terms.

## Browser runtime distributed in this example

| Component | Version and source | Included notice | Adaptation |
| --- | --- | --- | --- |
| Three.js core, WebGPU renderer, OrbitControls, GLTFLoader, RoomEnvironment, BufferGeometryUtils | `three@0.180.0`, [Three.js r180](https://github.com/mrdoob/three/tree/r180) | [MIT license](web/vendor/THREE-LICENSE.txt) | Three.js and geometry utility imports use adjacent vendored modules. The WebGPU build imports the same unminified core as the WebGL build. |
| Meshoptimizer decoder | 0.22, distributed in the pinned Three.js package at `examples/jsm/libs/meshopt_decoder.module.js` | [MIT license](web/vendor/MESHOPT-LICENSE.txt), copyright 2016–2024 Arseny Kapoulkine | Decoder content is unchanged |
| Inter variable Latin | `@fontsource-variable/inter@5.3.1` | [SIL OFL 1.1](web/constellation/fonts/inter-LICENSE.txt) | Latin normal WOFF2 |
| IBM Plex Mono Latin | `@fontsource/ibm-plex-mono@5.3.2` | [SIL OFL 1.1](web/constellation/fonts/plex-LICENSE.txt) | Latin medium WOFF2 |

The Meshoptimizer notice was retrieved from the upstream
[v0.22 license](https://github.com/zeux/meshoptimizer/blob/v0.22/LICENSE.md).
Its SHA-256 is `d1bc307ff896c7fc65e3ff4823cc478194f7a5bc6436f99534ebede4d9e2017a`.
A preserved copy in `third_party/meshoptimizer-0.22-LICENSE.txt` lets the vendoring
script reproduce the runtime folder without fetching a license at build time.

`npm run vendor:check` compares the committed runtime bytes with the pinned npm
package after the documented import adaptations. It includes both license files.
The decoder version differs from the asset compression tool's version; the
delivered model is explicitly decoded and checked with this actual browser
decoder by `npm run check`.

## Authoring input

The included `authoring/asset_work/fonts/DejaVuSansMono.ttf` retains its complete
[DejaVu / Bitstream Vera notice](authoring/asset_work/fonts/DejaVu-LICENSE.txt).
Retain that notice when redistributing the font or the authoring source pack.
The font is an authoring input, not a browser-loaded web font.

The supplied architectural concept PNG is preserved as an input to the SPAWN
modeling work and is also used on modeled interior displays. Its bytes and the
other source inputs are recorded in `authoring/source-inputs.json`; the modeled
interpretation and inferred geometry are explained in `ASSET-AUTHORING.md`.
No third-party model or stock-texture library is bundled.

## Additional user-supplied production reference

`production-pack/v2.0/source/` preserves the supplied SPAWN Backrooms World
Production Pack v2.0. Its [import manifest](production-pack/v2.0/import-manifest.json)
records all original paths, sizes, hashes and two excluded Python cache files.
The images, workbook and starter code are reference inputs and are not loaded
or executed by the viewer. Original contents and notices are unchanged.

The source archive does not supply an asset-by-asset artist and rights inventory.
Production derivatives must record their source attribution and rights alongside
their output hashes under [asset pipeline #843](https://github.com/Spawn-Backrooms/spawn/issues/843).
This inventory is provenance evidence, not a separate certification of third-party
rights. Three.js, Rust/wasm-bindgen, Blender, glTF Transform and KTX tools named by
the reference retain their own terms; this import does not distribute their
packages or binaries or add them to the viewer's dependency graph.

## Historical user-supplied canvas

`design-inputs/network-canvas.html` preserves the earlier supplied network-canvas
demonstration as source evidence. Its provenance and exact digest are recorded
in `design-inputs/README.md` and the coverage source pins. It is outside `web/`
and is not loaded or executed by the viewer or by validation. Its external
Three.js r162 import-map references remain original source text; this import
does not distribute those external packages or add them to the runtime.

## Pinned development tools

These packages are used to prepare assets and are not dynamically downloaded by
the running viewer. Their packages retain their upstream license files when
installed with `npm ci --ignore-scripts`; transitive versions and package license
metadata are recorded in `package-lock.json`.

| Direct package | Version | License |
| --- | --- | --- |
| `three` | 0.180.0 | MIT |
| `@gltf-transform/core` | 4.2.1 | MIT |
| `@gltf-transform/extensions` | 4.2.1 | MIT |
| `@gltf-transform/functions` | 4.2.1 | MIT |
| `meshoptimizer` | 0.24.0 | MIT |
| `sharp` | 0.35.6 | Apache-2.0 |

Blender is an external authoring tool and is not included in this distribution.

## Isolated texture qualification specimen

`web/texture-specimen/vendor/` contains the matching **Three.js 0.180.0**
KTX2 addon and its bundled decoder dependencies for one isolated workshop
specimen. The existing shared `web/vendor/` and its consumers are unchanged.
No npm version or lockfile is changed by this integration.

| Component | Pinned source | Included notice |
| --- | --- | --- |
| KTX2Loader, WorkerPool, ColorSpaces | Existing `three@0.180.0` package; two bare imports point to the shared pinned Three runtime | `web/texture-specimen/vendor/THREE-LICENSE.txt` (MIT) |
| Basis Universal JavaScript/WASM transcoder | Version 1.50 as bundled by Three r180; exact module hashes retained | `web/texture-specimen/vendor/BASIS-UNIVERSAL-LICENSE.txt` (Apache-2.0) |
| ktx-parse | Version 1.1 as bundled by Three r180 | `web/texture-specimen/vendor/KTX-PARSE-LICENSE.txt` (MIT) |
| zstddec and embedded Zstandard | Exact Three r180 bundled bytes | `web/texture-specimen/vendor/ZSTDDEC-LICENSE.txt` (MIT and BSD-3-Clause) |

[`provenance.json`](web/texture-specimen/vendor/provenance.json) records upstream
URLs, versions, import adaptations, byte lengths and hashes. The isolated
[`vendor-decoder.mjs`](authoring/texture_specimen/vendor-decoder.mjs) checks every
file and license against the existing package and retained upstream notices.
The original license sources are retained under
`authoring/texture_specimen/third_party/` for reproducible vendoring.

The procedural texture recipe, PNG masters, material graphs and copied workshop
specimen are contributed under this repository's Apache-2.0 license. No stock
textures or external artist assets are used. **KTX-Software 4.4.2** is an external
authoring tool downloaded and verified by the optional scratch bootstrap; its
archive, executable and packaged library are pinned in
[`encoder-toolchain.json`](authoring/texture_specimen/encoder-toolchain.json).
The encoder binaries are not redistributed in this example.

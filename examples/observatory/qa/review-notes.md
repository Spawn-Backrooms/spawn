# Static integration review

Reviewed the application state, Three.js scene API, HTML controls, asset contract, and current README. The concrete integration findings below are addressed in the current source. These are code-level observations; browser interactions and environment limitations belong in `verification.md`.

| Before | After | Why |
| --- | --- | --- |
| Scrubbing read the range input after `pausePlayback()` rendered the old timeline value. | The handler saves `nextTime` before pausing, then applies it. | Scrubbing retains the requested position. |
| `selectPort()` enabled the ports layer as a side effect of building selection. | `selectPort()` changes selection only; the app explicitly reveals ports through layer state. | Ports remain hidden when the checkbox is unchecked. |
| The visual play glyph stayed unchanged during playback. | `renderPlayback()` selects `#i-pause` or `#i-play`. | Visual and accessible playback states agree. |
| The zoom buttons passed reversed signs. | Zoom in uses `-1`; zoom out uses `1`. | Buttons match the scene's exponential distance convention. |
| Mobile Escape closed the details sheet without restoring focus. | Escape requests focus restoration when the inspector was open. | Keyboard focus leaves hidden controls. |
| Named views framed the selected building. | Named views frame the complete cluster; Focus is separate. | Presets match the interface and README. |
| Texture disposal did not explicitly close loaded image bitmaps. | Scene disposal closes unique image bitmaps after releasing textures. | Replacement/retry releases decoded image resources. |
| `world.json` described an earlier three-stage timeline. | The contract and preparation script now match the app's seven stage boundaries and three route windows. | Exported metadata describes the delivered playback. |

## State and lifecycle observations

- Application time remains the single playback clock. Renderer modules receive normalized time.
- Playback begins paused, stops at the end, and pauses when the document is hidden.
- Reduced-motion playback advances through explicit stages. Keyboard camera commands request immediate changes.
- URL restoration validates building IDs, port names, named views, and layer keys before applying them.
- The primary scene and diagram are replacement renderers. The app preserves building, port, layer, and timeline state through fallback and retry.
- Initial port visibility is false. Explicit port inspection turns that layer on through application state.

## Asset and documentation checks

README geometry and preservation figures agree with `asset-validation.json`: 624,394 triangles, 21,328,124 output bytes versus 53,755,620 source bytes, 16 anchors, approximately 0.103 mm maximum measured building-bounds difference, and approximately 0.287 mm theoretical 3D quantization rounding bound. Five texture images retain identical decoded RGBA pixels. The README correctly separates preserved GLB material/light values from the viewer's display adjustments.

The bundled Meshopt decoder was checked against the actual delivered GLB. All 178 compressed buffer views decoded successfully and agreed byte-for-byte with the encoder package's decoder over 33,016,136 decoded bytes. This validates the tested asset/decoder pair, not every possible encoding produced by newer package versions.

Metadata alignment did not rebuild or recompress the GLB.

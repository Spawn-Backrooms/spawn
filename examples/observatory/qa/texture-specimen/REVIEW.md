# Qualification scope and limits

This specimen exercises one copied `backroom_01_workshop` asset through three retained geometry LODs and two texture delivery variants. Four procedural material sets—concrete, copper, green and panel—provide fourteen maps. They are reproducible qualification materials. They do not constitute the finished production trim library, an approved art-direction result, or acceptance of GRAIN and the surrounding cluster.

## Source preservation and coverage

The isolated validator pins the original catalog and three GLBs, preserves their complete BIN chunks, and permits only the declared material bindings and texture metadata. Original material definitions remain intact; five appended clones supply the textured bindings. `Buttress_-1`, `Buttress_1` and `Foundation_Chamfered` remain factor-only because they lack UV0. Ink and white lettering also remain factor-only. No new UV layout, tangent bake, or complete texture coverage of every surface is claimed.

The editable `.blend` is a reimported LOD0 inspection copy with packed PNG images and material graphs. It is reopened in a separate Blender 4.3.2 process. Its packed image bytes and color-space settings are checked against the exported masters. The texture recipe and procedural source remain editable, and the `.blend` is not used to re-export the geometry.

## What the comparisons establish

Each PNG/KTX2 pair uses the same LOD, camera, bounds, lighting, exposure and renderer settings. The fixture imposes a deterministic draw order from the preserved mesh traversal so asynchronous texture loading cannot change the order of nearly overlapping opaque surfaces. The inspected trial images had closely matching silhouettes and material distributions; the retained failed trial also exposed why a whole-image average alone was insufficient.

The fixed oblique view is tested at two distances, approximately 16.072 m and 25.715 m. These comparisons do not establish appearance from every side, close interior views, moving-camera stability, or automatic LOD transition quality. Measured warm frame times include a synchronous `gl.finish`; they are not sustained frame-rate or supported-device budget claims.

Actual decoder and GPU sampling checks exercise sRGB color and emission, linear normal and ORM channels, and nonemissive copper. All nine KTX2 mip levels are structurally checked and supplied to the loader. Direct pixel comparisons sample levels 0, 1, 4 and 8. Base-level codec tolerances, constant-color preservation and the coarsest mip's independently computed mean are explicit gates; the matched model comparisons cover the selected minified views. Pixel equality at every mip and distance is not claimed.

The exported panel RGBA image is also used by separate `MeshBasicMaterial` alpha coupons. OPAQUE, MASK and BLEND tests check transparent endpoints, cutoff behavior and partial-alpha interpolation in a linear RGBA8 render target. The workshop GLBs themselves remain OPAQUE. The coupons do not qualify imported glTF MASK/BLEND materials, transparent geometry sorting, overlapping layers or minified cutout coverage.

## Environment and measurement limits

The exercised local environment is Chromium WebGL2 on SwiftShader. The actual transcoded format and compressed mip byte lengths are recorded, and the runtime requires a supported compressed target rather than relying on the `isCompressedTexture` class flag. A fallback to an uncompressed target cannot silently count as compressed delivery.

Hardware GPUs, physical devices, other transcode targets and sustained performance remain unqualified. Upload bytes are computed from actual transcoded mip buffers or RGBA8 mip dimensions; they are not measured driver-resident VRAM. Download bytes are reported separately. A roughly fourfold difference in texture upload allocation must not be described as a fourfold download reduction.

## Retained corrections

The first browser trial is a failed diagnostic run. Its near LOD0 maximum channel difference was 66 against the fixed limit of 64; a concurrent authoring-source edit also failed the final input-freeze check. On the same payloads, a targeted probe with deterministic draw ordering reduced that maximum to 25, preserving the original tolerance and source geometry.

An independent lossless encoder probe found a second issue: Lanczos4 filtering biased a sharp emissive pattern's coarsest mip to `[25,102,65,255]`, compared with the source's linear-light mean `[21,92,58,255]`. Box filtering reproduced the independently calculated mean exactly. The final encoder settings use box filtering; the recipe's existing image-error tolerances were not relaxed. Additional mean and constant-color mip checks guard this behavior.

A simultaneous authoring/browser attempt exceeded the encoder's existing 180-second process limit. Its failed receipt is retained. Subsequent full encoding and browser runs execute sequentially to avoid competing for software-rendering CPU resources; the timeout is unchanged.

Final disposition must use the completed receipt whose input hashes match the delivered source. Successful subcases of an earlier failed trial do not confer overall qualification or production approval.

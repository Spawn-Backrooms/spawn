# Registered Observatory and original SPLICE study

Open `Observatory-first-pass.blend` in Blender 4.3.2 for the complete registered world. Its saved active camera is `REVIEW_CAMERA_world`. The two additional saved cameras show GRAIN in its neighborhood and the fitted workbench inside GRAIN. The 97 registered placements retain their transforms and the world contains 2,523 native objects.

Open `master-studies/SPLICE-01/SPLICE-01-original-master.blend` for the two-scene study. The first scene shows the original SPLICE master. The second includes the removable continuity apparatus. The common mesh in the two scenes stays editable. The study and world each open independently.

Both Blender files retain the original polygon geometry, normals, UVs, material slot order, camera optics, object hierarchy and placement. Their editable shader graphs include color or scalar fallbacks where local image data belongs. The world uses Blender’s built-in typeface on labels whose owner-held master used packed fonts. The fallback surfaces and lettering change the rendered appearance. Every referenced image, including the material samples, display content and world reflection image, stays with the owner. The original SPLICE file contained one unused dome-glass material that Blender dropped on saving. Every original polygon material assignment remains present.

## Verify locally

From this directory, use a Blender 4.3.2 executable on your path. The checker reopens the model and checks mesh buffers, material slot names, Bézier and polyline coordinates, editable text content, object visibility and transforms, cameras, lights, scene membership, and portable dependencies.

```sh
blender --offline-mode -b --factory-startup --disable-autoexec Observatory-first-pass.blend --python-exit-code 2 --python native_checkpoint.py -- verify --bindings world-bindings.json
blender --offline-mode -b --factory-startup --disable-autoexec master-studies/SPLICE-01/SPLICE-01-original-master.blend --python-exit-code 2 --python native_checkpoint.py -- verify --bindings master-studies/SPLICE-01/splice-bindings.json
```

## Rebind owner-held surfaces

Set `SPAWN_OWNER_BUILD` to the local directory containing the original furnished Observatory and original SPLICE study. The examples check the source checksum, load the originally bound local image and font datablocks and verify the restored shader links. Without an output argument the check runs in memory.

```sh
blender --offline-mode -b --factory-startup --disable-autoexec Observatory-first-pass.blend --python-exit-code 2 --python native_checkpoint.py -- rebind --bindings world-bindings.json --owner-local-donor "$SPAWN_OWNER_BUILD/Observatory-first-pass.blend"
blender --offline-mode -b --factory-startup --disable-autoexec master-studies/SPLICE-01/SPLICE-01-original-master.blend --python-exit-code 2 --python native_checkpoint.py -- rebind --bindings master-studies/SPLICE-01/splice-bindings.json --owner-local-donor "$SPAWN_OWNER_BUILD/master-studies/SPLICE-01/SPLICE-01-original-master.blend"
```

To save a rebound copy, add `--output /absolute/path/to/private-folder/new-copy.blend`. That copy contains the owner’s embedded materials and belongs in private local storage. The command requires a new output filename.

The binding JSON files store native datablock and socket identities, numerical geometry checksums, input sizes, color spaces and SHA-256 fingerprints. The checkpoint’s registered integration uses the repository’s `examples/observatory/web/reference/scene-r3.json` spatial identifiers. The repeated SPLICE mesh in the separate world and study allows independent native editing in either file.

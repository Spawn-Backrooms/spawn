# Room, campus and library authoring files

Open a room under `rooms/` or `featured/` in Blender 4.3.2. Its saved cameras, editable meshes, UVs, architectural parts, equipment, light rigs and material nodes are included. Start with Solid viewport shading to inspect the geometry. Image-dependent shaders have empty image slots until the owner attaches the private materials. Fonts originally provided by external files display with Blender’s built-in font.

The eleven `review-scenes/` files open the same models through relative Blender library links and retain their campus review cameras. Keep the directory hierarchy intact when moving the checkpoint. `equipment-library/` contains the standalone equipment asset library. `workflow/` holds the workflow records, source-carrier models and ten room-specific native carrier scenes. The Asset Browser collections retain their source IDs and bindings. Their custom preview slots are empty.

The dedicated portrait presentation scenes, source image datablocks, packed source imagery, external font payloads, file thumbnails and collection previews were removed. Source-facing cameras and their numeric registration coordinates remain editable. Separate private source archives hold the complete authored studies and visual references. Dependence on a source photograph for a particular material or composition is recorded in the native metadata and `manifest.json`.

## Verify a checkout

Run the following in this checkpoint directory. The manifest records both the private owner-file SHA-256 and public native SHA-256 for each file. The validation file records a native source comparison for every scene and library.

```sh
python3 verify.py
```

## Reattach private materials

Use the exact original owner file named by the selected manifest record. The helper checks both file hashes, appends only the referenced image and font datablocks and verifies their packed content hashes. It writes to a new private file outside this directory. It retains the public working scene layout, so the separate reference presentation scene stays in the private original.

```sh
blender --offline-mode -b --factory-startup --disable-autoexec --python-exit-code 1 \
  -P tools/restore_bindings.py -- \
  --checkpoint . --scene featured/GRAIN-02/GRAIN-02.blend \
  --owner-file "$PRIVATE_RELEASE/featured/GRAIN-02/GRAIN-02.blend" \
  --out "$PRIVATE_OUTPUT/GRAIN-02-rebound.blend"
```

The release test reopens the privately restored GRAIN scene and checks each of its 29 image, camera-background and font bindings against the archived bytes. For a campus review, restore each linked room in a separate private copy of this same directory layout.

## Rebuild from the private release

Use Blender 4.3.2, Python 3 and the `zstd` executable. Run the commands from this checkpoint directory. Set PRIVATE_RELEASE to the extracted owner archive, PUBLIC_OUTPUT to a fresh output directory, and PRIVATE_SCRATCH to a separate working directory. Supply an independent output tree, a private scratch folder, and the original first-pass release. The builder processes rooms and libraries first, then loads the campus links against the sanitized room files. It fails on an unexpected cache-bearing modifier, sequencer content, baked mesh colors, or unsupported media representation.

```sh
mkdir -p "$PUBLIC_OUTPUT/tools" "$PUBLIC_OUTPUT/equipment-library" "$PUBLIC_OUTPUT/workflow"
cp README.md "$PUBLIC_OUTPUT/README.md"
cp tools/*.py "$PUBLIC_OUTPUT/tools/"
cp equipment-library/blender_assets.cats.txt "$PUBLIC_OUTPUT/equipment-library/"
cp workflow/blender_assets.cats.txt "$PUBLIC_OUTPUT/workflow/"
blender --offline-mode -b --factory-startup --disable-autoexec --python-exit-code 1 \
  -P tools/build_checkpoint.py -- --source "$PRIVATE_RELEASE" --output "$PUBLIC_OUTPUT" \
  --work "$PRIVATE_SCRATCH/work" --receipts "$PRIVATE_SCRATCH/build-rows"
blender --offline-mode -b --factory-startup --disable-autoexec --python-exit-code 1 \
  -P tools/verify_checkpoint.py -- --source "$PRIVATE_RELEASE" --checkpoint "$PUBLIC_OUTPUT" \
  --receipts "$PRIVATE_SCRATCH/verified-rows"
python3 tools/finalize_checkpoint.py --checkpoint "$PUBLIC_OUTPUT" \
  --receipts "$PRIVATE_SCRATCH/build-rows" --verified "$PRIVATE_SCRATCH/verified-rows"
```

Blender writes fresh binary headers on conversion. Rebuild equivalence is checked from geometry, UVs, object transforms, camera parameters, collection records, shader connections, and locally resolved library links.

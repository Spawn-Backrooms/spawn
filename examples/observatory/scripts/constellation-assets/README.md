# Constellation overview assets

Build eleven compact browser GLBs, one per campus, and a single untextured geometry fallback. A room is one direct scene child with an identity transform. Its positions use the original Tripo GLB’s right-handed, Y-up model coordinates. Site placement belongs to the viewer. Read the exact room identifier from `node.userData.roomId` in Three.js. Three.js can replace spaces in display names.

## Inputs

- A roster array with each room’s exact `id` and `site`, such as `F01-07-02`.
- The verified original close-view exports and `rooms.json` from the [constellation detail builder](../constellation-detail/build_detail.py).
- The operator’s directory of original Tripo files, arranged as `<ID>/Tripo-model/<ID>.glb`. Each original and close-view GLB must match its recorded SHA-256.

The generator reads room membership from the roster. It obtains all geometry and color from the verified source reduction, independently checks its local bounds and the albedo checksum, and applies the original GLB node translation before simplification. All generated outputs belong in separate asset directories.

## Build and verify

Use Node.js 24, the exact local dependencies in `package.json`, a C++17 compiler, Python 3.11 or newer, NumPy, SciPy and Pillow. If the pinned Node libraries are already installed elsewhere, set `CONSTELLATION_NODE_MODULES` to that installation’s `node_modules` directory. The builder makes no network requests.

```sh
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 UV_THREADPOOL_SIZE=1 \
  python3 build.py --roster "$ROSTER" --inputs "$DETAIL_ASSETS" \
  --originals "$ORIGINAL_MODELS" --out "$ATLAS_ASSETS" \
  --untextured "$FALLBACK_ASSETS" --work "$BUILD_CACHE" --jobs 2

python3 verify.py --assets "$ATLAS_ASSETS" \
  --untextured "$FALLBACK_ASSETS/overview-geometry.glb" \
  --report "$BUILD_CACHE/overview-verification.json"
```

Verification reads `rooms.json` beside `overview-index.json`. Use the same asset root for `--inputs` and `--out` to keep all runtime manifests together. For a trial, `--ids CATGPT-00 GRAIN-02` selects a subset. Give trial runs distinct output and fallback directories.

## Geometry and appearance

Meshoptimizer reduces the original shell toward 1,800 triangles. The mesh keeps its source origin and orientation. Decimation can shorten narrow pipes and other small protrusions; the private index records the original and reduced bounding boxes. Hard corners retain separate normals. Xatlas unwraps the reduced surface. The baker samples its corresponding high-detail surface with a triangle search, interpolates the original albedo at the matching UVs, and filters the result to one 256 × 256 JPEG per room. Textured GLBs use the original stone color with a neutral roughness approximation for overview distances. Close-view assets carry the original packed PBR maps.

`overview-index.json` maps exact room IDs to node names and filenames and records a SHA-256 and size for each campus GLB. The fallback contains the same position, normal and index data, with no UVs, images, colors or materials. Each GLB is self-contained and uses `KHR_mesh_quantization` for normalized vertex normals.

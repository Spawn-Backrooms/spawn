# Reproduce a shell section

Each room has a `section.svg` drawing and a `section.json` measurement receipt. The left panel cuts horizontally through the longest measured clear run. The right panel cuts front to back at that run’s position across the room. Both panels use the same metre scale. Mint indicates the sampled run. Pale solid lines show where the cut crosses the real mesh.

The front and rear width measurements cover the full-height footprint at 5% and 95% of the overall depth. The receipt also records widths at the absolute front and rear extremes, which can fall on a single fitting. The lane edge positions measure from the frontmost exterior. A clear span at the selected height describes that sampled line. Walking access and load capacity require separate checks.

## Rebuild from the public Blender libraries

Use Blender 4.3.2 with its bundled Python and NumPy. Run the following command from `shells-f01/finish` after checking out the matching linked master and libraries. Each room’s receipt is stored at `sections/ROOM/section.json`.

```sh
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 blender --offline-mode --factory-startup --disable-autoexec -b -t 1 --python-exit-code 1 \
  -P section-tools/replay_public.py -- \
  --public .. --receipts sections --output rebuilt-sections --rooms PORTAGE-79 DYELOT-92
```

Omit `--rooms` to rebuild every entry in `placements.json`. The tool checks the public library hash and the room’s registered site, extracts the collection in Blender, intersects its transformed triangles with both section planes and redraws the contours. It checks the installed bounds, intersection counts and final SVG hash. The tool orders independent paths using their hashes so that Blender collection ordering cannot alter the drawing.

The compact receipt includes the metric plane positions and sampled depth from the depth survey. Replaying the public drawing recomputes the section geometry. It reuses the published survey measurements for the labels.

## Build from an installed shell survey

When the full installation and matching depth survey are available locally, use the companion `cuts.py` command. `--root` points to the folder containing `roster.json`, `proxies` and `measurements`. `--install` selects a placement manifest with the current proxy hashes and scales.

```sh
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 blender --offline-mode --factory-startup --disable-autoexec -b -t 1 --python-exit-code 1 \
  -P section-tools/cuts.py -- \
  --root installed-shells --install installed-shells/assembly/Observatory-Shells.install.json \
  --output regenerated --rooms PORTAGE-79 DYELOT-92
```

This command verifies every requested room binding before writing. Omit `--rooms` for the entire roster. The generator writes each SVG and its receipt in the directory named for its exact room ID.

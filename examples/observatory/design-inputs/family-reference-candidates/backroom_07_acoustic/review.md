# Acoustic schematic author review

**Disposition: ready for independent review, not independently approved.** Shapes, palette and occupied view were redrawn from public catalog inputs; the original team's binary exports were not available. New geometry and SVGs are source-derived proposals and use no external models, photos or private room content.

| Check | Author review evidence |
|---|---|
| Shape distinction | Front/rear read as a bank of five sawtooth roof rakes; side elevation shows the closed isolation cheek and roof ribs. The catalog hero shows a continuous sound chamber and generic desk; this schematic keeps the family motif but exposes two separate occupied work areas. |
| Cutaway | The first centroid-ordered proof showed an incorrect floor occlusion over the BEND desk. The final view uses BSP plane clipping; inspected final section and desk close-ups expose both waveform strips, two chapter folios, people, fins and the privacy wing. |
| BEND-19 | The close view shows separate aligned waveforms, note/pulse ticks, faders, input stand and archive drawer. Frequency response, actual audio affordances and learner permission are not tested. |
| DOGEAR-13 | Protected-line rail remains visually independent of both chapter folios. The private rationale folio is on the desk behind a sightline wing. No claims about redaction, application privacy or publication rights. |
| Materials and structure | Felt fins read separately against neutral concrete. The service detail shows the reveal/carrier geometry. Copper stays matte and nonemissive. Mint is reserved for accent cues, not stone illumination or operational proof. Roof support and physical clearance are not engineered. |
| Source bindings | Source records for both blueprints and all seven stages are copied without edits. Four exact catalog port frames keep their model coordinate basis and root, with proposed carriers visualized around unchanged attachment positions. |

## Owner choices, then specialist checks

- Should the default be dual-seat coexistence or a swappable audio/editorial insert? The proposed shell supports either, but the current drawings show both at once.
- Confirm the seam between open reveal and isolation walls, and whether the manuscript rationale should move to an entirely separate alcove.
- Ask independent reviewer to inspect silhouettes and sightlines at exact draft SHA before acceptance, then check task screens, circulation, shell engineering/audio performance and measured device budgets separately.

## Rebuild and reopen

Run these from this packet directory in a checkout of the recorded Observatory base:

```sh
python3 prepare-requirements.py
python3 acoustic.py
blender --background --threads 2 --python-exit-code 1 --python acoustic.py -- --blend
blender --background backroom_07_acoustic.blend --python-exit-code 1 --python verify-blend.py
```

The two Python generators use only stdlib outside Blender. Blender 4.3.2 makes editable meshes, materials, two cameras and an Occupied cutaway view layer. SVGs are vector-projected from the shared parametric meshes with occlusion splitting. Inkscape rasterizes each SVG for the montage; no rendered image is substituted into either the SVG sources or the Blender scene. The JPG is only a review aid. No reproducible Blender-byte identity is promised across Blender sessions.

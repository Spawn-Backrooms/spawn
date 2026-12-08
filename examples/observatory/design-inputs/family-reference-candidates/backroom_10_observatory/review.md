# Observatory — schematic review record

**Status:** author review complete; independent and owner acceptance pending. This is a replacement authored directly from [the pinned public inputs](requirements.json), not a reconstructed copy of the unavailable earlier packet. Baseline review scope: compare the new proposal with the catalog candidate and the inherited prompt/blueprint; no source meshes, approved plates, or production renders were copied into this packet. The parametric geometry and SVGs are new schematic material.

| Sheet | Observed design check |
| --- | --- |
| Front | Six joined raked glazing bays and external copper mullions read as a single panoramic face; checked again after removing a right-hand glass overhang. |
| Rear | Two rear supports retain readable upper connections to the visor wings. The upper opening is not represented as filled stone. |
| Side | Roof and glazing rakes are legible and distinct, with depth and height called separately. No structural load computation. |
| Top | The central rectangular GOV interruption remains visible. Nearby geometry drawn below is not part of the crown. |
| Isometric | A distinct visor, side cheeks, roof reveal and unchanged concrete/copper palette read at room scale. Indoor mint practicals are omitted in external vector sheets to avoid painter-order visibility errors. |
| Occupied cutaway | Both standing figures and workstations, central gimbal, rear records and rear service units are visible after fixing large floor-face overdraw. Figures are placeholders. |
| GOV detail | Upper pocket visually reveals the preserved frame. Nine numeric vertical rays above its centre and ±0.35 m offsets had no model hits. This is a local schematic check, not operational or structural clearance. |
| Workstations detail | Two route traces, drawer, venue points, separated correction tabs and notes baffle are modelled, not just named. Board content and privacy controls are illustrative, not functional. |

## Reproduce

Run from this packet directory with Blender 4.3.2 and Inkscape installed. Existing outputs in an accepted package should remain immutable; use a new copy when regenerating.

```sh
blender -b -t 1 --python-exit-code 1 --python build.py
for sheet in views/*.svg; do
  inkscape "$sheet" --export-width=920 --export-filename="${sheet%.svg}.png"
done
blender -b observatory-schematic.blend -t 1 --python-exit-code 1 --python verify.py
sha256sum -c SHA256SUMS
```

[Reopen receipt](verification.txt) · [SHA-256 inventory](SHA256SUMS)

Blender reopen verified exact envelope and root-parented frames, unit scale and identity rotation, exact source rows for both three-stage workflows, the presence of explicit empty dependencies where declared, seven source-file content pins, material emission exclusion, two gimbal axes, actual workstation mesh bindings and eight editable SVG/raster pairs. Clinical accessibility, thermal performance, collision through a hosted space, person assignment, trading, permissions, actual stage execution and asset approval were not tested.

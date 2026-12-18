# Galley schematic — author checks and open review

**Author check: candidate ready for independent schematic review.** Not an independent verdict and not an adoption, construction, accessibility, manufacturing or installation claim.

## Visual evidence checked

- **Front and isometric:** Existing [catalog hero](../../../web/assets/catalog-v1/backroom_09_galley/proof-hero.png) reads as a recessed shell with a single dominant hood slab. This proposal keeps the heavy open frontage but separates the low approach roof from a higher rear lantern and groups four differentiated thermal bays along the service spine.
- **Rear, side and top:** Rear louver cassettes and side reveals identify the extractor’s service side; the base is continuous under both roof heights. No certified load rating, airflow, or service-loop geometry is implied.
- **Occupied cutaway:** The staged people establish scale, not assignments. The distinct bakery desk, thermal line and blind-trial island remain legible with the cladding removed. Side walls partially hide far-right hardware in the oblique occupancy view; the evidence and hood details supply the closer check.
- **Hood detail:** Both diagonal members visibly meet the rear service spine above the extractor front; a central duct and mint task-light bar are distinct from the matte copper fascia. Ovens have distinct rims, handles, pans and timing cards.
- **Evidence detail:** DAYBREAK’s two countable yield trays and accepted-bake display are on their own worktop. All three EMBER pan/evidence bays are physically separated. A separate fifth callout marks the editor’s dissent and disclosure surfaces, not a fourth trial bay. The view does not represent actual sufficiency of privacy protections.
- **Materials:** Site mint appears as accents and task indicators instead of lighting the whole concrete shell. Natural copper and concrete have zero shader emission in Blender. Workbench provides direct material-color sketches, not measured light transport.

## Reproduction and checks

Run from this folder with Blender 4.3.2 and Python 3:

```sh
MESA_SHADER_CACHE_DISABLE=true blender -b -t 2 --python-exit-code 1 -P build.py -- "$PWD"
python3 sheets.py
blender -b galley.blend -t 2 --python-exit-code 1 -P audit-blend.py
python3 verify.py
```

[Saved scene audit](scene-audit.json) reopens the actual editable Blender file and checks all four immutable ports, the intact root, three independent trial bays, four thermal bays and nonemissive concrete/copper. The source pins and output inventory verify the scene files and all eight exact SVG/JPEG pairs. The latter contain editable labels/geometry dimensions with model-derived raster embeds, not independent vector drawings that could diverge from the model. Asset authoring and test-generated scale figures are original schematic work in this repository scope; no copied models, stock photograph, external shaders, or externally hosted image/font resources were introduced. The bake photo field is an illustrative placeholder.

**Independent reviewer:** Inspect the source and compare [original](../../../web/assets/catalog-v1/backroom_09_galley/proof-hero.png) against the [full shell](views/isometric.svg) and [occupied cut](views/occupied-cutaway.svg). Review callouts and port placement at the exact packet revision, particularly width of the service aisle, ease of inspecting the far end of the thermal bank, and whether anonymous trials should be fully enclosed. Owner review follows that check; the write-up itself is not independent approval.

# 08 / Amphitheater

**Replacement schematic proposal**, newly authored against integration base **34a793d0c86a8439881d630681f5a8f15e880fe1**. This is not a recovered copy of the earlier private packet or an approved turnaround. Source ID **backroom_08_amphitheater**; candidate join **catalog-v1/backroom_08_amphitheater**. [Source pins and exact blueprint/interface data](requirements.json).

The planning envelope is **8.80 m wide × 5.40 m high × 7.60 m deep**. Blender X = width, Z = height and Y = depth. The original glTF height is Y; the depth changes sign at axis conversion. LOD0/1/2 maximum future budgets are 50,000 / 11,000 / 2,000 triangles, not measured claims. The original root and all four port transforms are retained, without new permissions. Shutter/collider names are empty placeholders, not physical elements or controls.

## Proposed architecture

Four semicircular ranks bend around a central lectern, with a separate axial aisle through the bowl. The roof slopes from a low crown to wing buttresses, opening the assembly to the front. Recessed glazing is distinct from the structural reveals. Concrete and natural matte copper remain nonemissive. Slim mint lights and signal elements use **#4CFFA9**.

- **CONTRARY-33:** the disagreement table has separate assumption and reply panels, a separate acceptable-test board, and a minority-position retention panel.
- **PETTY-25:** screened opt-in case intake, independent opposing plea stations, participant and vote record surfaces, and separate ruling display and precedent drawers. The five hearing stages remain distinct from the five architectural zones. Dependencies are not inferred where the source omits them.

| Zone | Proposed arrangement |
| --- | --- |
| Memory | Minority retention panel and independent precedent drawers |
| Stewardship | Rear stewardship monitor to the shared moderated bowl |
| Work | Lectern, opposing work benches, two plea stations and audience |
| Exchange | Unchanged IN/OUT frames at the side bays |
| Resources | Rear maintenance access and retained floor-adjacent ECON frame |

## Inspect and edit

[Front](views/01-front.svg) · [Rear](views/02-rear.svg) · [East](views/03-side.svg) · [Roof](views/04-top.svg) · [Axonometric](views/05-isometric.svg) · [Occupied cutaway](views/06-occupied-cutaway.svg) · [Workfaces](views/07-workfaces.svg) · [Envelope and service](views/08-service-section.svg).

[Editable Blender](amphitheater.blend) · [Solids](model.py) · [Scene builder](source.py) · [Plate builder](draw.py). Reproduce the plates with **python3 draw.py** and build the scene with **blender -b --threads 1 --python-exit-code 1 --python source.py** in this directory.

## Open decisions

Confirm the amount of roof cover, tier count, cross-aisle position, and placement of the intake privacy screen. Seat clearance, egress, accessibility, practical-light engineering, permissions and acoustic validation are follow-on work.

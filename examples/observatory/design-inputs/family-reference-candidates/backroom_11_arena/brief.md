# A-11 · Arena: open court, two review stations

**Replacement schematic proposal.** The earlier packet bytes were unavailable. This packet is an original reconstruction from the pinned project handoff, not a recovery of that team's images or an approved architectural reference.

- **Source ID:** `backroom_11_arena` · **candidate join:** `catalog-v1/backroom_11_arena`
- **Authoring base:** `34a793d0c86a8439881d630681f5a8f15e880fe1`
- **Envelope:** **9.60 m X (width) × 5.00 m Z (height) × 7.20 m Y (depth)**, Blender Z-up, front −Y, bottom-centre origin. LOD0/1/2 planning limits are **50,000 / 11,000 / 2,000 triangles**, not measured release targets.
- **Pinned sources:** exact hashes and sizes in [requirements.json](requirements.json). All four export positions and rotations are copied from the delivered candidate, not resampled from the schematic.

## Inherited requirements

The source is a prompt-only sloped tactical court / clubhouse family; preserve the sloped canopy, truss, visible recessed telemetry, and the four kit interfaces. ROUNDBELL-75 requires timestamped practice cues, a distinct attendance record and athlete reflection. SIGHTLINE-73 requires a redacted bay atlas, substantiated obstruction comparison and a private ticket-holder packet. Both have three source workflow stages; five architectural zones are not workflow steps. No external release, entitlement, consent, role assignment or runtime permission is conferred by geometry.

## Proposed design

The **raked paired canopy** gives the Arena a long, forward-leaning elevation without making the family a spectator bowl. Open separation between the wings reads as an interior aperture rather than glass. Warm neutral concrete supports the roof; natural matte copper trusses, table rims and reveal trims are **nonemissive**. Only activity markers, court marks and a narrow canopy practical use SPAWN mint `#4CFFA9`.

The **telemetry well** has four independently editable rim pieces and a recessed, unobstructed surface. Its floor reads with touchlines and discrete tactical markers, including from the open front arrival band. A video review display and timecode/athlete reflection bench occupy the west edge; the attendance slate sits separately. To the east, a redaction map and comparison display remain visible outside the private nook. An offset two-wing screen breaks direct front and west visibility toward the separate holder desk without assuming software privacy. Rear equipment and records recesses remain distinguishable.

| Zone | Architectural proposal |
|---|---|
| Memory | Rear-west record lockers adjacent to the training bench |
| Stewardship | East-side holder nook, private packet display and archive slot |
| Work | Recessed pitch plus distinct training and venue-evidence benches |
| Exchange | Open front arrival band and retained IN / OUT dock markers |
| Resources | Rear-east service lockers and retained ECON position |

**Open decisions:** owner review of silhouette/roof split, seat-screen angles, amount of visible court light and landing/turning design. Engineering, workflow functionality, materials under site lighting, accessibility, GPU budgets and installation are outside this packet.

## Review the views

[Front](views/front.svg) · [Rear](views/rear.svg) · [West](views/side.svg) · [Top](views/top.svg) · [Isometric](views/isometric.svg) · [Occupied cutaway](views/cutaway.svg) · [Telemetry and private review detail](views/detail.svg). Every editable SVG has a same-name PNG preview.

**Editable package:** [arena.blend](arena.blend) and [parametric geometry / drawing generator](source/build_arena.py). From this packet directory, reproduce SVGs with `python3 source/build_arena.py` and rebuild the Blender scene with `blender -b --threads 1 --python-exit-code 1 --python source/build_arena.py -- --blend`. The same coordinates feed both outputs. The Blender collections `ROOF`, `STRUCTURE` and `PRIVATE` can be disabled to inspect the occupied cutaway; port frames are child empties of `Root_backroom_11_arena`.

**Qualification:** [review observations](review.md), [output and source hashes](qualification.json). This is a proposed family packet; no GRAIN, shared runtime, catalog or reference-approval state is changed.

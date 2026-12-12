# Observatory Blender checkpoint

Open [Observatory-first-pass.blend](Observatory-first-pass.blend) in Blender 4.3.2. It opens on the registered world camera. GRAIN-02 is furnished at `grain-restoration-primary`. The [placement register](world-placements.csv) lists all 97 registered structures and modules, grouped by their actual coordinates and ID prefixes. The scene retains 57 work and economy routes containing 1,383 points and GRAIN’s four ports.

![Geometry of the registered Observatory world](overview.png)

## Open a room or campus

The [room register](room-register.csv) gives a relative Blender file for each of the 111 rooms, its editorial campus, the hash of its original render-ready master and its measured camera alignment. Open a [campus review file](review-scenes/) and choose a room from Blender’s scene menu to inspect its saved portrait camera. Keep the relative directories together when moving a campus file.

The art roster has 11 campuses. The nine spatial groups in this assembly describe the geometry already placed. The roster provides campus membership, and the remaining 110 room studies use local coordinates pending site assignment. The original SPLICE architecture appears twice, at `original-splice-01` and `upper-right-splice`. The [furnished original-master study](master-studies/SPLICE-01/SPLICE-01-original-master.blend) preserves that architecture separately for comparison.

The [equipment library](equipment-library/SPAWN-room-equipment.blend) holds 469 reusable assemblies. The [workflow library](workflow/Workflow-artifacts.blend) contains 536 insertable assets for [537 workflow records](workflow/records.json). CHAR-67’s provenance card still lacks an identified physical carrier.

## Appearance and evidence

These editable public copies preserve the authored architecture, furnishings and cameras. Image textures, supplied portraits, photographic comparison boards and custom asset previews stay with the private render-ready handoff. Use solid shading to inspect public geometry. A file opened here can look different from the measured private render.

The companion handoff contains 111 source-resolution renders, alternate working views and 1,876 equipment views. The [checkpoint receipt](checkpoint.json) identifies the exact private archive and the original world by SHA-256. Where a reviewer has the authorized originals, the [room and library guide](ROOM-AUTHORING.md) and [world and SPLICE guide](REGISTERED-NATIVE.md) give the offline Blender commands for rebinding them.

The median entrance-center difference in the private source-facing views is **41.13 native pixels** across 109 identifiable entrances. The median room-sign difference is **55.07 pixels** across 111 rooms. An empty door-error field means the portrait lacks a uniquely identifiable exterior entrance. The [equipment exception register](unlocated-machines.csv) identifies the 31 named machines across 25 rooms whose locations still need evidence or an explicit art decision. The original world, the room studies and the runtime viewer have separate acceptance records.

The [independent inspection](independent-verification.json) covers 136 public Blender files and their original private file identities. It also records the 11 campus camera checks and the geometry-only preview comparison.

## Verify the checkout

From this directory, run the standard-library check with Python 3. It verifies every listed digest, the room and campus counts, the equipment exceptions, and the room-to-world bindings. When the repository’s registered scene manifest is present, it also checks the placement IDs and route counts.

```sh
python3 verify.py
```

An owner can also check the complete original handoff locally.

```sh
python3 verify.py --private-archive /path/to/SPAWN-Observatory-furnished-first-pass.zip
```

# Observatory F01 · team assembly

**Proposed placement for 111 Backrooms across 11 campuses.** Review the [campus fieldbook](team/Formation-fieldbook.pdf), [plan](layout/plan.png) and [elevation](layout/elevation.png) on GitHub. For direct editing, check out both folders below. The [Blender assembly](assembly/Observatory-Formation.blend) loads 110 rooms from the [existing editable checkpoint](../world-checkpoint-v1/README.md) and retains GRAIN-02 at its original site.

![Geometry-only overview of the eleven suspended campuses](views/world-hero.png)

[Oblique view](views/world-oblique.png) · [Reverse view](views/world-reverse.png) · [All camera images](views/) · [Room register](layout/sites.csv) · [Shared work tracker](team/Formation-handoff.xlsx)

## Get the working files

The branch is `feat/spawn-observatory` in [PR #802](https://github.com/Spawn-Backrooms/spawn/pull/802). From a fresh directory, Git can download just the two adjacent authoring folders.

```sh
git clone -c core.autocrlf=false --depth 1 --filter=blob:none --sparse --branch feat/spawn-observatory https://github.com/Spawn-Backrooms/spawn.git spawn-f01
cd spawn-f01
git sparse-checkout set examples/observatory/authoring/formation-f01 examples/observatory/authoring/world-checkpoint-v1
cd examples/observatory/authoring/formation-f01
python3 verify.py
```

In an existing checkout of that branch, keep both folders under `examples/observatory/authoring/`. Downloading the master alone leaves its room links unresolved.

- **Explore** the local `index.html` in a browser. Pick a campus and search by site or room. The pins show projected locations. Some positions are concealed by other geometry. Each room also has two independent model views.
- **Open** `assembly/Observatory-Formation.blend` in Blender 4.3.2. Use Solid shading for geometry review. The **F01 | Inspection cameras** collection includes the 11 campuses and three world angles.
- **Jump to a site** with the optional sidebar. Run the command below from this folder, open the 3D Viewport sidebar with N, then choose **F01**. Select a site and use **Campus camera**, **Room** or **Threshold**. This is a session tool and makes no startup or add-on changes.

```sh
blender --offline-mode --disable-autoexec assembly/Observatory-Formation.blend --python build/review.py
```

## Work together

Start with [#1268](https://github.com/Spawn-Backrooms/spawn/issues/1268). Compare Native, Film and Commerce at world scale. Look for a coherent silhouette in each campus, recognizable rooms near the entry and space between adjacent groups. Review the west Food and east Sport extensions explicitly. The long connections are for services. The 57 preserved work and economy routes do not establish a walking network.

| Workstream | Starting point | Evidence for the next reviewer |
| --- | --- | --- |
| [#1268 · Layout](https://github.com/Spawn-Backrooms/spawn/issues/1268) | [11 footprints and 111 room matrices](layout/formation.json) | Campus, site ID, camera, proposed change or acceptance, and reviewer |
| [#1269 · Installation](https://github.com/Spawn-Backrooms/spawn/issues/1269) | [Native readback](checks/public-assembly.json), [room links](checks/public-rooms.json), [service connections](layout/service-ties.json) | Source revision, room and site transforms, new contacts and a clean reopen |
| [#1270 · Travel](https://github.com/Spawn-Backrooms/spawn/issues/1270) | [Four entrance sections](team/Entrance-review.pdf) and [sampled approaches](checks/door-approaches.json) | Entrance decision, player dimensions, tested approach, crossing and return |
| [#1271 · Art and equipment](https://github.com/Spawn-Backrooms/spawn/issues/1271) | [Room actions](team/Formation-handoff.xlsx) and [unlocated devices](../world-checkpoint-v1/unlocated-machines.csv) | Room-specific art decision, machine IDs, evidence or explicit exception |
| [#1272 · Viewer](https://github.com/Spawn-Backrooms/spawn/issues/1272) | [Site register](layout/sites.csv) and [public camera records](views/verification.json) | Exact export revision, performance, room selection and 11 complete campus journeys |

Use the [review template](team/Review-record.md) in the corresponding issue or a focused follow-up PR. Include the commit, room, stable site ID, camera and evidence. For example, `F01-02-02` is SPLICE-01 in Film. Branch from the shared head for edits. Coordinate who edits the workbook and each binary file. Collect decisions on GitHub so parallel contributors do not overwrite one another's spreadsheets. The [offline checker](team/Review-check.html) reads an edited workbook locally. All 777 room decisions start open.

Room geometry is owned by its existing checkpoint file. Use the **Site handoffs** tab to locate it. Keep the pinned checkpoint intact for comparison. For a geometry change, work on a new revision of that room, then update its binding and evidence. Changes to the linked object list require a new selection manifest. Coordinate layout edits with the assembly owner. Moving an instance by itself leaves its bearings, lights, service ties and verification records at the old location.

## Scope and review limits

The assembly preserves the 97 registered placements, the original four GRAIN sockets and both earlier SPLICE identities. The furnished SPLICE room is a separate proposed placement. GRAIN remains in the registered scene. The other 110 rooms use relative links to the checkpoint. The site ledger records Blender XYZ in metres, Z up. Each `matrix` maps room-local points into the world. Local room file paths are relative to the checkpoint. The `library` and `library_sha256` fields identify the public links. The historical `sha256` values match the original master column in the checkpoint register.

COVERS-53 and ODDLIGHT-99 have original lining across the approach. PARALLAX-37 has a 0.191 m projection. GRAIN-02 retains its short doorstep. RAVEL-12 and BLINDSTAIR-42 use modeled doors where the source view is inconclusive. The [entrance measurements](checks/entrance-sections.json) and the approach probes describe the original F01 geometric study. Their source digest identifies that earlier assembly. The [public geometry check](checks/public-assembly.json) identifies this checkout separately. Neither is a traversal test. Joint detailing, 31 unlocated devices across 25 rooms, the separate CHAR-67 carrier, final art review and runtime integration remain open.

This public edition contains editable geometry and fresh geometry-only views. The camera renders use a fixed palette, with selected transparent panes omitted in the room studies to expose the work areas. The original linked geometry is intact. Source photographs, photographic textures, comparison boards and the private production archives stay outside this repository. Keep them out of issues, reviews and commits.

## Rebuild the proposal

Run `python3 build/compose.py` with NumPy to reproduce the site calculation and compare the ledger and CSV. The Blender command below loads the existing checkpoint and creates a separate assembly. It verifies room IDs, file digests and construction records. It leaves the published master intact.

```sh
blender -b --factory-startup --offline-mode --disable-autoexec --python-exit-code 2 -P build/rebuild.py
python3 build/normalize_library_paths.py assembly/Observatory-Formation-rebuilt.blend assembly/Observatory-Formation-portable.blend
```

The second command uses the zstd CLI and checks the exact 64-bit little-endian Blender 4.3.2 schema before clearing machine-local library caches. It preserves the usable relative paths. Compare object identities and placements across Blender saves. Binary hashes can change when Blender serializes a file again.

The [original checkpoint verifier](../world-checkpoint-v1/verify.py) checks the linked sources. The F01 verifier checks the released file hashes, all 111 site IDs, camera receipts and model image pairs. The [native camera renderer](build/render_public.py) and [room renderer](build/render_public_rooms.py) work from the image-free public files. Keep working outputs outside the frozen snapshot.

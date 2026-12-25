# Inspect the empty shells in Blender

The [room register](rooms.csv) maps each room to its F01 site. A **Yes** in *Public shell geometry* means this revision includes an editable Blender library. Other sites keep the original model. The [repair record](review/) documents 24 revised libraries. The [archived originals](review/baseline/) are outside the master. All 111 sites have linked replacements. The [visual review](fidelity/) lists remaining discrepancies.

## Get the matching files

Use the same commit for all three folders. For a new checkout, run the following commands.

```sh
git clone --depth 1 --filter=blob:none --sparse --branch feat/spawn-observatory https://github.com/Spawn-Backrooms/spawn.git spawn-shells
cd spawn-shells
git sparse-checkout set examples/observatory/authoring/shells-f01 examples/observatory/authoring/formation-f01 examples/observatory/authoring/world-checkpoint-v1
cd examples/observatory/authoring/shells-f01
python3 verify.py
```

## Open the current review

Open [Observatory-Review.blend](Observatory-Review.blend) in Blender 4.3.2 after checking out all three folders. Downloading only the master will leave its room libraries missing. Use Solid mode and the F01 inspection cameras. [Readback results](readback.json) record the exact file digest, active shells, original sites retained, relative links and placement errors measured on a fresh open.

## Rebuild the constellation

Use Python 3.11 or later and Blender 4.3.2. Run the following commands from `shells-f01`. Installing the optional `zstd` command reduces the size of the generated master.

```sh
python3 verify.py
python3 build.py
```

If Blender is outside your shell’s search path, pass its executable to `python3 build.py --blender /path/to/blender`. The build loads the original formation, replaces the selected room instances and writes a separate `Observatory-Shells.blend`. A second Blender process opens it and checks the 111 sites, the linked libraries, the transforms and the mesh bounds. Inspect `verification.json` for the individual results. To repeat only the reopen check, run `python3 build.py --verify-only`.

Keep the output beside `placements.json` so the linked paths resolve. Open the result in Solid mode. Use the F01 inspection cameras to compare campus silhouettes. For the original version, open `../formation-f01/assembly/Observatory-Formation.blend`. Save any local edits in a separately named copy before rebuilding.

## Check a support

The [support register](supports/) records the 55 previously flagged sites. Rebuilding the assembly replays the saved adapter geometry, including the single extension at PRESSBOX-74. The fresh Blender process checks contact witnesses against the original shoes and the transformed shell. Inspect `support_proof` in [readback.json](readback.json) alongside `bearing_extensions` and `direct_contacts` in the placement records. Near-envelope placements have no added structure. GRAIN-02 uses a separate [removable transfer frame](supports/foundation/). Its contact plan and verification are under `foundation_study`. The frame is a design proposal. The structure still needs engineering review.

## Inspect a single room

Open [DRUMHOUR-55](proxies/DRUMHOUR-55.blend) or any file under [proxies](proxies/) in Blender 4.3.2. Select the room and use **View → Frame Selected** in Solid mode. The reusable collection is named `Shell | ROOM-ID`. These files contain mesh geometry with no material maps. The shell’s native orientation and size are local to its library.

[placements.json](placements.json) records the exact collection-to-world transform for each replacement, including uniform scale. It also records the facade axis, the original components to hide and the library checksum. To reconstruct the placement manually, create a collection instance at the world root and assign its world matrix from `world_from_collection`. Each matrix is stored in row order. An additional site transform would move the room twice.

## Contribute a change

Keep the [base formation](../formation-f01/README.md) and [furnished checkpoint](../world-checkpoint-v1/README.md) intact. Work on a separate branch and create a new revision of the specific room. Include the site, room, commit and measured sections in [installation review](https://github.com/Spawn-Backrooms/spawn/issues/1269). A baseline hash mismatch after a local edit is expected until the revised geometry and placement are reviewed together.

The geometry libraries preserve the assembly proxies’ vertex positions and topology. Fine material detail, individual door alignment, physical connections and collision clearance need separate review. A successful file check does not qualify the room for play.

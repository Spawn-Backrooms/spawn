# Inspect the empty shells in Blender

The [room register](rooms.csv) maps each room to its F01 site. A **Yes** in *Public shell geometry* means this revision includes an editable Blender library. Other sites keep the original model. The *Working assembly* column tracks production and can be ahead of the public cut.

## Get the matching files

Use the same commit for all three folders. For a new checkout, run the following commands.

```sh
git clone --depth 1 --filter=blob:none --sparse --branch feat/spawn-observatory https://github.com/Spawn-Backrooms/spawn.git spawn-shells
cd spawn-shells
git sparse-checkout set examples/observatory/authoring/shells-f01 examples/observatory/authoring/formation-f01 examples/observatory/authoring/world-checkpoint-v1
cd examples/observatory/authoring/shells-f01
python3 verify.py
```

## Inspect a single room

Open [DRUMHOUR-55](proxies/DRUMHOUR-55.blend) or any file under [proxies](proxies/) in Blender 4.3.2. Select the room and use **View → Frame Selected** in Solid mode. The reusable collection is named `Shell | ROOM-ID`. These files contain mesh geometry with no material maps. The shell’s native orientation and size are local to its library.

[placements.json](placements.json) records the exact collection-to-world transform for each replacement, including uniform scale. It also records the facade axis, the original components to hide and the library checksum. To reconstruct the placement manually, create a collection instance at the world root and assign its world matrix from `world_from_collection`. Each matrix is stored in row order. An additional site transform would move the room twice.

## Contribute a change

Keep the [base formation](../formation-f01/README.md) and [furnished checkpoint](../world-checkpoint-v1/README.md) intact. Work on a separate branch and create a new revision of the specific room. Include the site, room, commit and measured sections in [installation review](https://github.com/Spawn-Backrooms/spawn/issues/1269). A baseline hash mismatch after a local edit is expected until the revised geometry and placement are reviewed together.

The geometry libraries preserve the assembly proxies’ vertex positions and topology. Fine material detail, individual door alignment, physical connections and collision clearance need separate review. A successful file check does not qualify the room for play.

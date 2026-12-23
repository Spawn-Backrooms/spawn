# Rebuilding the NIGHTSHIFT-22 workshop pack

All five models and their textures are original and made procedurally with
Blender 4.2 (headless). Textures are generated in the script and embedded in
the GLBs as PNG. No paid generation was used.

Run from this proposal's directory:

    blender --background --python build/build_nightshift.py   # ns_*.glb (written here)
    blender --background --python build/preview.py            # preview_front.png, preview_3q.png (Cycles)
    node ../../prepare.mjs .                                  # fill sha256, bytes, tris, size_m

build/layout.json lists where each model sits in the room's local frame
(metres, floor centre, +Z toward the entrance) and the room lights used for
the three-quarter preview.

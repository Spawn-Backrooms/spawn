# Rebuilding the studio lighting pack

All three models and their textures are original and made procedurally with
Blender's Python module (`pip install bpy==5.3.1 numpy pillow`, Python 3.13).
No Tripo or other paid generation was used.

Run from this proposal's directory:

```sh
python build/textures.py build/tex            # PNG textures
python build/build_lighting.py build/tex .     # sh_*.glb
python build/preview.py . build/layout.json    # preview_front.png, preview_3q.png (Cycles, 1280x800)
node ../../prepare.mjs .                       # fill sha256, bytes, tris, size_m
```

The committed previews were downscaled to 960x600 after rendering. The
generated `build/tex/` folder is not committed; the textures are embedded in
the GLBs.

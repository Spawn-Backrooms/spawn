"""Render editable, reference-free formation geometry using the saved native cameras.

Linux CPU studio rendering:
  LIBGL_ALWAYS_SOFTWARE=1 LP_NUM_THREADS=4 blender --offline-mode --disable-autoexec \
    --factory-startup -b assembly/Observatory-Formation.blend -t 4 --python-exit-code 2 \
    --python build/render_public.py -- --out views

For hosts without software OpenGL, use --engine cycles for a CPU path-traced
interpretation of the same constant material palette. A single saved camera can
also be rendered with --camera NAME --slug ID --size W H.
"""
import argparse
from collections import Counter
import hashlib
import json
import math
import os
from pathlib import Path
import sys
import struct
import time
import zlib

import bpy
from mathutils import Vector


PALETTE = {
    "natural stone": "C5C4BA", "cut stone": "D3D1C5", "secondary stone": "858B87",
    "dark graphite": "505A5E", "structural steel": "647077", "metal trim": "889195",
    "recess": "344049", "screen": "273945", "glass": "637B83", "copper": "BC825B",
    "mint": "4CFFA9", "warm practical": "D0B58A", "event marker": "A66E62",
}
BACKGROUND = "17202A"
VIEWS = {
    "world-hero": (1800, 1044), "world-oblique": (1500, 870), "world-reverse": (1500, 870),
    **{f"campus-{n:02}": (1200, 792) for n in range(1, 12)},
}


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def canonical_png(path):
    """Keep the original compressed RGB rows, standard color data and pixel size.

    Blender can attach the local source filename and acquisition time as text
    even when visible stamp drawing is off. Filename-independent PNGs also give
    stable hashes for rendering the same view from a relocated checkout.
    """
    raw = path.read_bytes()
    signature = b"\x89PNG\r\n\x1a\n"
    if not raw.startswith(signature):
        raise ValueError(f"Invalid PNG: {path.name}")
    result = bytearray(signature)
    position = len(signature)
    keep = {b"IHDR", b"IDAT", b"IEND", b"sRGB", b"gAMA", b"cHRM", b"pHYs"}
    while position < len(raw):
        length = struct.unpack_from(">I", raw, position)[0]
        kind = raw[position + 4:position + 8]
        end = position + length + 12
        if end > len(raw) or zlib.crc32(raw[position + 4:end - 4]) != struct.unpack_from(">I", raw, end - 4)[0]:
            raise ValueError(f"Damaged PNG chunk: {kind!r}")
        if kind in keep:
            result.extend(raw[position:end])
        position = end
    if bytes(result) != raw:
        temp = path.with_name(path.name + ".metadata-tmp")
        temp.write_bytes(result)
        temp.replace(path)


def write_json(path, data):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n")
    temp.replace(path)


def color(hex_code):
    def linear(i):
        value = int(hex_code[i:i + 2], 16) / 255
        return value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4
    return tuple(linear(i) for i in (0, 2, 4))


def category(name):
    n = name.casefold()
    def has(*tokens):
        return any(token in n for token in tokens)
    if has("mint", "4cffa9", "spawn_green", "work_spawn", "emerald", "work beam"):
        return "mint"
    if has("copper", "brass", "bronze", "econ_", "oxid", "rust"):
        return "copper"
    if has("referencestill", "artwork", "plate | image", "display", "screen", "interface raster", "lcd", "co-registered", "landscape"):
        return "screen"
    if has("gasket", "rubber", "recess", "rebate", "shadow", "void", "ink", "aperture"):
        return "recess"
    if has("glass", "glazing", "low iron", "low-iron", "transmission"):
        return "glass"
    if has("amber", "warm work", "tungsten", "soft ivory", "paper"):
        return "warm practical"
    if has("event", "cinnabar", "signal red"):
        return "event marker"
    if has("cast arris", "pale cast", "limewash", "cut edge"):
        return "cut stone"
    if has("concrete_dark", "service recess", "aggregate", "basalt", "mineral graphite", "floor_graphite", "dark concrete"):
        return "secondary stone"
    if has("machined graphite", "machined edge", "bare metal", "brushed", "alumin", "metal lip"):
        return "metal trim"
    if has("black", "graphite", "charcoal", "gunmetal", "slate", "anod", "bakelite"):
        return "dark graphite"
    if has("steel", "metal", "alloy", "pewter", "regulator", "iron", "phosphate"):
        return "structural steel"
    return "natural stone"


def validate_input():
    source_images = [im.name for im in bpy.data.images if im.type not in {"RENDER_RESULT", "COMPOSITING"}]
    if source_images:
        raise ValueError("Open the public, image-free formation assembly.")
    if len(bpy.data.movieclips):
        raise ValueError("The public assembly must contain no movie clips.")
    for camera in bpy.data.cameras:
        if any(slot.image is not None for slot in camera.background_images):
            raise ValueError("The public assembly must contain no camera background images.")


def camera_record(ob):
    data = ob.data
    return {
        "name": ob.name, "type": data.type,
        "matrix_world": [list(row) for row in ob.matrix_world], "lens_mm": data.lens,
        "sensor_fit": data.sensor_fit, "sensor_width_mm": data.sensor_width,
        "sensor_height_mm": data.sensor_height, "shift_xy": [data.shift_x, data.shift_y],
        "near_clip_m": data.clip_start, "far_clip_m": data.clip_end, "ortho_scale": data.ortho_scale,
    }


def file_inventory(source):
    base = source.parent
    result = []
    for lib in bpy.data.libraries:
        # Preserve the published relative library name even when a local test uses
        # a symlink to the previously published checkpoint at that location.
        logical_path = Path(os.path.abspath(bpy.path.abspath(lib.filepath, library=lib.parent)))
        if not logical_path.is_file() or getattr(lib, "is_missing", False):
            raise FileNotFoundError(f"Missing public scene dependency: {lib.name}")
        result.append({"file": os.path.relpath(logical_path, base).replace(os.sep, "/"), "sha256": sha(logical_path)})
    return sorted(result, key=lambda r: r["file"])


def color_materials(engine):
    counts = Counter()
    for material in bpy.data.materials:
        role = category(material.name)
        counts[role] += 1
        rgb = color(PALETTE[role])
        material.use_nodes = False
        material.diffuse_color = (*rgb, .38 if role == "glass" else 1)
        material.metallic = 0
        material.roughness = .78
        if engine == "cycles":
            material.use_nodes = True
            tree = material.node_tree
            tree.nodes.clear()
            out = tree.nodes.new("ShaderNodeOutputMaterial")
            shader = tree.nodes.new("ShaderNodeBsdfDiffuse")
            shader.inputs["Color"].default_value = (*rgb, 1)
            shader.inputs["Roughness"].default_value = .65
            if role == "glass":
                clear = tree.nodes.new("ShaderNodeBsdfTransparent")
                mix = tree.nodes.new("ShaderNodeMixShader")
                mix.inputs[0].default_value = .25
                tree.links.new(clear.outputs[0], mix.inputs[1])
                tree.links.new(shader.outputs[0], mix.inputs[2])
                shader = mix
            if role == "mint":
                emit = tree.nodes.new("ShaderNodeEmission")
                emit.inputs[0].default_value = (*rgb, 1)
                emit.inputs[1].default_value = 1.25
                shader = emit
            tree.links.new(shader.outputs[0], out.inputs["Surface"])
    # The alpha channel is used only for the designated glazing material. All
    # geometry and opaque mesh partitions keep their native visibility.
    if engine == "workbench":
        for ob in bpy.data.objects:
            if ob.type == "MESH" and any(s.material and category(s.material.name) == "glass" for s in ob.material_slots):
                ob.show_transparent = True
    return dict(sorted(counts.items()))


def studio(scene, engine, aa, threads):
    scene.use_nodes = False
    scene.render.use_compositing = False
    scene.render.use_sequencer = False
    scene.render.use_border = False
    scene.render.use_stamp = False
    scene.render.film_transparent = False
    scene.render.resolution_percentage = 100
    scene.render.pixel_aspect_x = scene.render.pixel_aspect_y = 1
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.image_settings.compression = 55
    scene.render.threads_mode = "FIXED"
    scene.render.threads = threads
    scene.render.dither_intensity = 0
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0
    scene.view_settings.gamma = 1
    world = bpy.data.worlds.new("Public geometry proof")
    scene.world = world
    world.color = color(BACKGROUND)
    if engine == "workbench":
        scene.render.engine = "BLENDER_WORKBENCH"
        scene.display.render_aa = aa
        sh = scene.display.shading
        sh.light = "STUDIO"
        sh.studio_light = "paint.sl"
        sh.studiolight_rotate_z = math.radians(25)
        sh.color_type = "MATERIAL"
        sh.background_type = "WORLD"
        sh.show_shadows = False
        sh.show_cavity = True
        sh.cavity_type = "SCREEN"
        sh.cavity_ridge_factor = .26
        sh.cavity_valley_factor = .46
        sh.show_object_outline = False
        sh.show_specular_highlight = False
        sh.show_backface_culling = False
        sh.show_xray = False
        return []
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 6
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.seed = 19
    scene.cycles.max_bounces = 2
    scene.cycles.transparent_max_bounces = 10
    scene.render.use_persistent_data = True
    world.use_nodes = True
    nodes = world.node_tree.nodes
    links = world.node_tree.links
    world.node_tree.nodes.clear()
    bg = nodes.new("ShaderNodeBackground")
    bg.inputs[0].default_value = (.45, .45, .45, 1)
    card = nodes.new("ShaderNodeBackground")
    card.inputs[0].default_value = (*color(BACKGROUND), 1)
    mix = nodes.new("ShaderNodeMixShader")
    path = nodes.new("ShaderNodeLightPath")
    out = nodes.new("ShaderNodeOutputWorld")
    links.new(path.outputs["Is Camera Ray"], mix.inputs[0])
    links.new(bg.outputs[0], mix.inputs[1])
    links.new(card.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], out.inputs["Surface"])
    for ob in bpy.data.objects:
        if ob.type == "LIGHT":
            ob.hide_render = True
    result = []
    for name, strength, direction in [("Key", 2.25, (-.72, .91, .75)), ("Fill", .62, (.82, .21, .48))]:
        light = bpy.data.lights.new(name, "SUN")
        light.energy = strength
        light.angle = math.radians(12)
        ob = bpy.data.objects.new(name, light)
        scene.collection.objects.link(ob)
        result.append((ob, Vector(direction)))
    return result


def main():
    arg = argparse.ArgumentParser()
    arg.add_argument("--out", required=True, type=Path)
    arg.add_argument("--engine", choices=("auto", "workbench", "cycles"), default="auto")
    arg.add_argument("--threads", type=int, default=4)
    arg.add_argument("--aa", choices=("FXAA", "5", "8", "11", "16"), default="5")
    arg.add_argument("--view", choices=VIEWS, action="append")
    arg.add_argument("--camera")
    arg.add_argument("--slug")
    arg.add_argument("--size", type=int, nargs=2, metavar=("W", "H"))
    arg.add_argument("--expected-sha256")
    args = arg.parse_args(sys.argv[sys.argv.index("--") + 1:])
    source = Path(bpy.data.filepath).resolve()
    if not source.is_file():
        raise ValueError("Open a saved, reference-free .blend first")
    if args.camera and (not args.slug or not args.size or args.view):
        arg.error("Single camera mode requires --slug and --size with no --view.")
    if args.slug and (Path(args.slug).name != args.slug or not args.slug):
        arg.error("Use a filename stem for --slug")
    if args.threads < 1 or (args.size and min(args.size) < 1):
        arg.error("Render dimensions and thread count must be positive.")
    root_hash = sha(source)
    if args.expected_sha256 and args.expected_sha256 != root_hash:
        raise ValueError("Public master hash differs from requested source")
    validate_input()
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    dependencies = file_inventory(source)
    dep_hash = hashlib.sha256(json.dumps(dependencies, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    scene = bpy.context.scene
    engine = args.engine
    if engine == "auto":
        engine = "workbench" if os.environ.get("LIBGL_ALWAYS_SOFTWARE", "").lower() in {"1", "true"} else "cycles"
    palette_use = color_materials(engine)
    sources = [(args.slug, args.camera, tuple(args.size))] if args.camera else [
        (slug, "F01 | " + slug, tuple(args.size) if args.size else VIEWS[slug]) for slug in args.view or VIEWS]
    for slug, name, size in sources:
        if scene.objects.get(name) is None or scene.objects[name].type != "CAMERA":
            raise KeyError(f"Saved camera not found: {name}")
    rig = studio(scene, engine, args.aa, args.threads)
    normalized = {"engine": scene.render.engine, "view_transform": "Standard", "look": "None",
                  "exposure_ev": 0, "background_srgb": BACKGROUND, "display_palette_srgb": PALETTE,
                  "software_opengl_requested": os.environ.get("LIBGL_ALWAYS_SOFTWARE", "").lower() in {"1", "true"},
                  "material_source": "Audited material names mapped to constant sRGB classes; no texture nodes or color attributes drive the image.",
                  "studio": "Paint, 25 degrees rotation, screen-space cavity" if engine == "workbench" else "Two camera-relative directional lights and constant neutral fill",
                  "antialiasing": args.aa if engine == "workbench" else "6 Cycles CPU samples",
                  "glass_material_opacity": .38 if engine == "workbench" else .25}
    records = []
    for slug, name, size in sources:
        camera = scene.objects[name]
        scene.camera = camera
        scene.render.resolution_x, scene.render.resolution_y = size
        for ob, direction in rig:
            world_dir = camera.matrix_world.to_quaternion() @ direction
            ob.rotation_euler = (-world_dir).to_track_quat("-Z", "Y").to_euler()
        bpy.context.view_layer.update()
        t = time.monotonic()
        pending = out / (slug + ".pending.png")
        target = out / (slug + ".png")
        scene.render.filepath = str(pending)
        print("PUBLIC CAMERA", slug, name, size, flush=True)
        bpy.ops.render.render(write_still=True)
        canonical_png(pending)
        pending.replace(target)
        record = {"name": slug, "file": target.name, "size_px": list(size), "png_sha256": sha(target),
                  "camera": camera_record(camera), "blender": bpy.app.version_string,
                  "source": source.name, "source_sha256": root_hash, "public_geometry_only": True,
                  "dependency_manifest_sha256": dep_hash, "engine": scene.render.engine,
                  "render_seconds": round(time.monotonic() - t, 2), "display_palette": normalized}
        write_json(out / (slug + ".json"), record)
        records.append({k: record[k] for k in ("name", "file", "size_px", "png_sha256", "render_seconds")})
    validate_input()
    if sha(source) != root_hash or file_inventory(source) != dependencies:
        raise RuntimeError("An input changed during the render")
    verification = {"format": "public-formation-camera-render/v1", "public_geometry_only": True,
                    "source": source.name, "source_sha256": root_hash, "blender": bpy.app.version_string,
                    "renderer_script_sha256": sha(Path(__file__)), "projection": "Unchanged native saved camera and optics.",
                    "source_image_count_at_input_and_render": 0, "vertex_color_shading": False,
                    "rgba_texture_shading": False, "raster_compositing": False, "input_files_unchanged": True,
                    "png_metadata": "Ancillary text and EXIF removed without changing compressed RGB rows.",
                    "display": normalized, "source_material_roles": palette_use, "dependencies": dependencies,
                    "dependency_manifest_sha256": dep_hash, "views": records}
    write_json(out / "verification.json", verification)
    print("PUBLIC GEOMETRY VERIFIED", len(records), root_hash, flush=True)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
# Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
"""Build one isolated texture specimen; never rewrite the delivered catalog.

The editable recipe and this procedural source generate the PNG masters. The
retained GLB BIN and geometry JSON are copied exactly; only permitted material
bindings are added. A separate validator and actual browser qualify the result.
"""
import argparse
import copy
import hashlib
import json
import math
from pathlib import Path
import platform
import shutil
import struct
import subprocess
import sys
import zlib

HERE = Path(__file__).resolve().parent
PACKAGE = HERE.parents[1]
REPOSITORY = PACKAGE.parents[1]
CATALOG = PACKAGE / "web/assets/catalog-v1"
SET_FOR_ROLE = {"stone": "concrete", "dark": "concrete", "copper": "copper", "green": "green", "screen": "panel"}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def identity(file, uri=None):
    data = Path(file).read_bytes()
    return {"uri": uri if uri is not None else Path(file).name, "bytes": len(data), "sha256": digest(data)}


def write_json(file, value):
    Path(file).write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def byte(value):
    return max(0, min(255, round(value)))


def noise(x, y, seed):
    # Integer arithmetic makes this authored noise independent of RNG libraries.
    n = ((x * 374761393 + y * 668265263 + seed * 2246822519) & 0xffffffff)
    n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
    return ((n ^ (n >> 16)) & 0xffff) / 32767.5 - 1


def maps(recipe, material):
    width, height = recipe["width"], recipe["height"]
    base = [int(material["baseColor"][i:i + 2], 16) for i in (1, 3, 5)]
    roles = ["baseColor", "normal", "orm"] + (["emissive"] if material.get("emissive") else [])
    pixels = {role: bytearray() for role in roles}
    for y in range(height):
        for x in range(width):
            u, v = x / width, y / height
            grain = noise(x, y, recipe["seed"])
            wave = math.sin(2 * math.pi * (8 * u + 3 * v))
            brush = math.sin(2 * math.pi * 32 * v)
            detail = brush if material["id"] == "copper" else wave
            tint = 1 + material["grain"] * (0.65 * detail + 0.35 * grain)
            alpha = (0 if x < width // 3 else 128 if x < 2 * width // 3 else 255) if material["id"] == "panel" else 255
            pixels["baseColor"].extend([*(byte(c * tint) for c in base), alpha])
            strength = material["normalStrength"]
            nx = strength * math.cos(2 * math.pi * 8 * u)
            ny = strength * math.sin(2 * math.pi * (32 if material["id"] == "copper" else 6) * v)
            length = math.sqrt(nx * nx + ny * ny + 1)
            pixels["normal"].extend([byte((nx / length * .5 + .5) * 255), byte((ny / length * .5 + .5) * 255), byte((1 / length * .5 + .5) * 255), 255])
            ao = 0.92 + 0.08 * (0.5 + 0.5 * math.cos(2 * math.pi * 4 * u) * math.sin(2 * math.pi * 4 * v))
            roughness = material["roughness"] + 0.06 * detail
            pixels["orm"].extend([byte(255 * ao), byte(255 * roughness), byte(255 * material["metallic"]), 255])
            if "emissive" in roles:
                if material["id"] == "green":
                    emissive = [76, 255, 169]
                else:
                    lit = (x % 64 in range(8, 12) or y % 64 in range(10, 13))
                    emissive = [76, 255, 169] if lit else [0, 0, 0]
                pixels["emissive"].extend([*emissive, 255])
    return pixels


def png_bytes(width, height, rgba, srgb):
    def chunk(kind, value):
        return struct.pack(">I", len(value)) + kind + value + struct.pack(">I", zlib.crc32(kind + value))
    rows = b"".join(b"\0" + rgba[y * width * 4:(y + 1) * width * 4] for y in range(height))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">2I5B", width, height, 8, 6, 0, 0, 0))
            + (chunk(b"sRGB", b"\0") if srgb else chunk(b"gAMA", struct.pack(">I", 100000)))
            + chunk(b"IDAT", zlib.compress(rows, level=9)) + chunk(b"IEND", b""))


def parse_glb(data):
    magic, version, length = struct.unpack_from("<3I", data)
    if (magic, version, length) != (0x46546c67, 2, len(data)):
        raise ValueError("Invalid source GLB")
    length = struct.unpack_from("<I", data, 12)[0]
    gltf = json.loads(data[20:20 + length])
    return gltf, data[20 + length:]  # Preserve the entire original BIN chunk/header.


def make_glb(gltf, bin_chunk):
    data = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode()
    data += b" " * (-len(data) % 4)
    return struct.pack("<3I", 0x46546c67, 2, 20 + len(data) + len(bin_chunk)) + struct.pack("<2I", len(data), 0x4e4f534a) + data + bin_chunk


def texture_clone(original, textures):
    material = copy.deepcopy(original)
    role = original["extras"]["catalog_material_role"]
    set_id = SET_FOR_ROLE[role]
    index = lambda key: next(i for i, item in enumerate(textures) if item["id"] == f"{set_id}.{key}")
    material["name"] += "_TEXTURE_SPECIMEN"
    material["extras"].update(texture_profile="isolated-texture-v1", texture_set=set_id, source_material=original["name"])
    material["pbrMetallicRoughness"] = {
        "baseColorFactor": [0.12, 0.12, 0.12, 1] if role == "dark" else [1, 1, 1, 1],
        "metallicFactor": 1, "roughnessFactor": 1,
        "baseColorTexture": {"index": index("baseColor")},
        "metallicRoughnessTexture": {"index": index("orm")},
    }
    material["normalTexture"] = {"index": index("normal"), "scale": 1}
    material["occlusionTexture"] = {"index": index("orm"), "strength": 1}
    material["alphaMode"] = "OPAQUE"
    material.pop("emissiveFactor", None)
    material.pop("extensions", None)
    if set_id in ("green", "panel"):
        material["emissiveFactor"] = [1, 1, 1]
        material["emissiveTexture"] = {"index": index("emissive")}
        if set_id == "green":
            material["extensions"] = {"KHR_materials_emissive_strength": {"emissiveStrength": 1.25}}
    return material


def copied_model(source, textures, variant):
    gltf, bin_chunk = parse_glb(source)
    original_materials = copy.deepcopy(gltf["materials"])
    clones = {}
    for i, material in enumerate(original_materials):
        if material["extras"]["catalog_material_role"] in SET_FOR_ROLE:
            clones[i] = len(gltf["materials"])
            gltf["materials"].append(texture_clone(material, textures))
    bindings = []
    for mesh_i, mesh in enumerate(gltf["meshes"]):
        nodes = [n["name"] for n in gltf["nodes"] if n.get("mesh") == mesh_i]
        for primitive_i, primitive in enumerate(mesh["primitives"]):
            source_material = primitive["material"]
            role = original_materials[source_material]["extras"]["catalog_material_role"]
            uv = "TEXCOORD_0" in primitive["attributes"]
            eligible = uv and role in SET_FOR_ROLE
            if eligible:
                primitive["material"] = clones[source_material]
            bindings.append({"mesh": mesh_i, "primitive": primitive_i, "nodes": nodes,
                             "sourceMaterial": source_material, "material": primitive["material"],
                             "textureSet": SET_FOR_ROLE[role] if eligible else None,
                             "reason": "usable-uv0" if eligible else "factor-only-lettering" if role in ("ink", "white") else "missing-uv0"})
    gltf["images"] = [{"uri": item[variant]["uri"], "mimeType": "image/png" if variant == "png" else "image/ktx2"} for item in textures]
    gltf["textures"] = [{"sampler": 0, **({"source": i} if variant == "png" else {"extensions": {"KHR_texture_basisu": {"source": i}}})} for i in range(len(textures))]
    gltf["samplers"] = [{"wrapS": 10497, "wrapT": 10497, "magFilter": 9729, "minFilter": 9987}]
    if variant == "ktx2":
        gltf["extensionsUsed"] = [*gltf.get("extensionsUsed", []), "KHR_texture_basisu"]
        gltf["extensionsRequired"] = ["KHR_texture_basisu"]
    return make_glb(gltf, bin_chunk), bindings


def run(command, log, timeout=180):
    with log.open("ab") as stream:
        stream.write(("$ " + " ".join(str(c) for c in command) + "\n").encode())
    try:
        result = subprocess.run([str(c) for c in command], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout, check=False)
    except subprocess.TimeoutExpired as error:
        with log.open("ab") as stream:
            partial = error.stdout or b""
            stream.write(partial if isinstance(partial, bytes) else partial.encode())
            stream.write(f"\nTIMEOUT after {timeout} seconds; child killed and reaped by subprocess.run.\n".encode())
        raise
    with log.open("ab") as stream:
        stream.write(result.stdout)
    if result.returncode:
        raise RuntimeError(f"{Path(command[0]).name} failed with exit {result.returncode}; see {log}")
    return result.stdout.decode(errors="replace").strip()


def build(args):
    if args.out.expanduser().is_symlink():
        raise ValueError("Build destination cannot be an existing symlink")
    destination = args.out.expanduser().resolve()
    if destination == REPOSITORY or REPOSITORY in destination.parents or destination in REPOSITORY.parents:
        raise ValueError("Build output must be outside this repository and its ancestors")
    if destination.exists() or destination.is_symlink() or not destination.parent.is_dir():
        raise ValueError("Build destination must be new, with an existing parent")
    encoder = args.ktx.expanduser().resolve(strict=True)
    toolchain = json.loads((HERE / "encoder-toolchain.json").read_text())
    # Pin the actual executable, not only the CLI's self-reported version.
    expected = toolchain["executable"]["sha256"]
    if digest(encoder.read_bytes()) != expected:
        raise ValueError("Encoder executable differs from the reviewed KTX-Software 4.4.2 pin")
    for library in toolchain["libraries"]:
        file = encoder.parent.parent / library["path"]
        if digest(file.read_bytes()) != library["sha256"] or file.stat().st_size != library["bytes"]:
            raise ValueError("The packaged encoder library differs from its reviewed pin")
        if (encoder.parent.parent / library["loaderPath"]).resolve() != file.resolve():
            raise ValueError("The encoder library loader path differs from the pinned library")
    blender = shutil.which(args.blender)
    if not blender or subprocess.check_output([blender, "--version"], text=True).splitlines()[0] != "Blender 4.3.2":
        raise ValueError("The editable specimen requires Blender 4.3.2")
    recipe = json.loads((HERE / "recipe.json").read_text())
    input_pins = {name: identity(HERE / name) for name in ("build.py", "editable.py", "recipe.json", "encoder-toolchain.json")}
    if recipe["width"] != 256 or recipe["height"] != 256:
        raise ValueError("This qualification profile is pinned to 256 x 256")
    catalog_bytes = (CATALOG / "catalog.json").read_bytes()
    asset = next(a for a in json.loads(catalog_bytes)["assets"] if a["sourceAssetId"] == recipe["sourceAssetId"])
    for source_file in [CATALOG / "catalog.json", *(CATALOG / lod["path"] for lod in asset["lods"])]:
        pinned = subprocess.check_output(["git", "show", f"{recipe['baseCommit']}:{source_file.relative_to(REPOSITORY).as_posix()}"], cwd=REPOSITORY)
        if source_file.read_bytes() != pinned:
            raise ValueError(f"Source differs from the reviewed base commit: {source_file.name}")
    destination.mkdir(mode=0o700)
    payload, editable = destination / "payload", destination / "editable"
    payload.mkdir()
    editable.mkdir()
    log = destination / "build.log"
    receipt = {"format": "observatory-texture-build/v1", "status": "building", "sourceCommit": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=REPOSITORY, text=True).strip(),
               "workingTreeChanged": bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=REPOSITORY, text=True).strip()),
               "python": platform.python_version(), "zlib": zlib.ZLIB_RUNTIME_VERSION, "blender": "4.3.2",
               "encoder": {**identity(encoder), "version": "4.4.2"}, "inputs": input_pins, "commands": [], "outputs": []}
    try:
        textures = []
        for material in recipe["sets"]:
            for role, rgba in maps(recipe, material).items():
                srgb = role in ("baseColor", "emissive")
                name = f"{material['id']}-{role}"
                files = {}
                for variant, extension in (("png", ".png"), ("ktx2", ".ktx2")):
                    files[variant] = payload / "textures" / variant / (name + extension)
                    files[variant].parent.mkdir(parents=True, exist_ok=True)
                files["png"].write_bytes(png_bytes(256, 256, rgba, srgb))
                flags = [*toolchain["canonicalCreateArguments"]["common"],
                         *toolchain["canonicalCreateArguments"]["color" if srgb else "data"]]
                if role == "normal":
                    flags.extend(toolchain["canonicalCreateArguments"]["normalAdditional"])
                run([encoder, *flags, files["png"], files["ktx2"]], log)
                validation = run([encoder, "validate", "--gltf-basisu", "--warnings-as-errors", "--format", "json", files["ktx2"]], log)
                receipt["commands"].append({"argv": ["ktx", *flags, files["png"].relative_to(payload).as_posix(), files["ktx2"].relative_to(payload).as_posix()],
                                            "validation": json.loads(validation), "exit": 0})
                textures.append({"id": f"{material['id']}.{role}", "set": material["id"], "role": role,
                                 "colorSpace": "srgb" if srgb else "linear", "width": 256, "height": 256, "mipLevels": 9,
                                 **{variant: identity(file, file.relative_to(payload).as_posix()) for variant, file in files.items()}})
        lods = []
        for lod in asset["lods"]:
            source_file = CATALOG / lod["path"]
            source_bytes = source_file.read_bytes()
            if digest(source_bytes) != lod["sha256"] or len(source_bytes) != lod["bytes"]:
                raise ValueError("Source GLB differs from the unchanged delivered catalog")
            variants = {}
            for variant in ("png", "ktx2"):
                data, bindings = copied_model(source_bytes, textures, variant)
                file = payload / f"{variant}-lod{lod['level']}.glb"
                file.write_bytes(data)
                variants[variant] = identity(file)
            lods.append({"level": lod["level"], "source": identity(source_file, "../catalog-v1/" + lod["path"]), "variants": variants, "bindings": bindings})
        if any(identity(HERE / name) != pin for name, pin in input_pins.items()):
            raise RuntimeError("Authoring input changed during the build; retain this attempt as failed")
        manifest = {"format": "observatory-texture-specimen/v1", "profile": "isolated-texture-v1", "status": "candidate", "productionApproved": False, "installed": False,
                    "source": {"assetId": asset["assetId"], "sourceAssetId": asset["sourceAssetId"], "baseCommit": recipe["baseCommit"],
                               "catalog": identity(CATALOG / "catalog.json", "../catalog-v1/catalog.json"), "blender": "4.3.2", "three": "0.180.0"},
                    "palette": recipe["palette"], "textures": textures, "lods": lods, "encoder": toolchain,
                    "authoring": {"recipe": identity(HERE / "recipe.json", "authoring/texture_specimen/recipe.json"),
                                  "generator": identity(HERE / "build.py", "authoring/texture_specimen/build.py"), "channels": recipe["channels"]},
                    "acceptance": recipe["acceptance"]}
        write_json(payload / "specimen.json", manifest)
        run([blender, "--background", "--factory-startup", "--python", HERE / "editable.py", "--", "--payload", payload, "--out", editable / "workshop-textures.blend"], log)
        run([blender, "--background", editable / "workshop-textures.blend", "--python", HERE / "editable.py", "--", "--verify", "--out", editable / "reopened.json"], log)
        if any(identity(HERE / name) != pin for name, pin in input_pins.items()):
            raise RuntimeError("Authoring input changed during editable-source verification")
        receipt["status"] = "exported-awaiting-independent-profile-and-browser-qualification"
        for file in sorted(destination.rglob("*")):
            if file.is_file() and file != log:
                receipt["outputs"].append(identity(file, file.relative_to(destination).as_posix()))
        write_json(destination / "build-receipt.json", receipt)
        print(f"Exported 14 PNG masters, 14 validated KTX2 payloads, 6 GLBs and reopened editable source: {destination}")
    except BaseException as error:
        receipt.update(status="failed", error=str(error))
        write_json(destination / "build-receipt.json", receipt)
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--ktx", type=Path, required=True)
    parser.add_argument("--blender", default="blender")
    build(parser.parse_args())

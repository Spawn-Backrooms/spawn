# Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
"""Focused preservation and authored-pixel checks; no encoder or Blender required."""
import argparse
import copy
import importlib.util
import json
import math
from pathlib import Path
import struct
import tempfile
import unittest
import zlib


HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("observatory_texture_build", HERE / "build.py")
build = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(build)
RECIPE = json.loads((HERE / "recipe.json").read_text())


def texture_records():
    records = []
    for material in RECIPE["sets"]:
        roles = ["baseColor", "normal", "orm"] + (["emissive"] if material.get("emissive") else [])
        for role in roles:
            records.append({
                "id": f"{material['id']}.{role}",
                "png": {"uri": f"textures/png/{material['id']}-{role}.png"},
                "ktx2": {"uri": f"textures/ktx2/{material['id']}-{role}.ktx2"},
            })
    return records


class OutputProtectionTests(unittest.TestCase):
    def arguments(self, destination, encoder=None):
        return argparse.Namespace(out=Path(destination), ktx=Path(encoder or "/nonexistent/unreviewed-encoder"), blender="blender")

    def test_repository_descendants_and_ancestors_rejected_before_tools(self):
        for destination in [build.REPOSITORY, build.REPOSITORY / "new-texture-output", *build.REPOSITORY.parents]:
            with self.subTest(destination=str(destination)), self.assertRaisesRegex(ValueError, "outside this repository"):
                build.build(self.arguments(destination))

    def test_occupied_directory_and_file_are_preserved(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary) / "occupied"
            directory.mkdir()
            marker = directory / "keep.txt"
            marker.write_bytes(b"pre-existing user output")
            for destination in [directory, marker]:
                with self.subTest(destination=str(destination)), self.assertRaisesRegex(ValueError, "must be new"):
                    build.build(self.arguments(destination))
            self.assertEqual(marker.read_bytes(), b"pre-existing user output")

    def test_leaf_symlink_rejected_even_when_target_is_external(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            target = directory / "target"
            target.mkdir()
            link = directory / "linked-output"
            link.symlink_to(target, target_is_directory=True)
            with self.assertRaisesRegex(ValueError, "existing symlink"):
                build.build(self.arguments(link))
            self.assertEqual(list(target.iterdir()), [])

    def test_parent_symlink_cannot_redirect_output_into_repository(self):
        with tempfile.TemporaryDirectory() as temporary:
            link = Path(temporary) / "repo-alias"
            link.symlink_to(build.REPOSITORY, target_is_directory=True)
            with self.assertRaisesRegex(ValueError, "outside this repository"):
                build.build(self.arguments(link / "new-texture-output"))

    def test_missing_parent_rejected_before_tools(self):
        with tempfile.TemporaryDirectory() as temporary:
            destination = Path(temporary) / "missing-parent" / "new-output"
            with self.assertRaisesRegex(ValueError, "existing parent"):
                build.build(self.arguments(destination))
            self.assertFalse(destination.parent.exists())

    def test_unreviewed_encoder_cannot_create_output(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            encoder = directory / "ktx"
            encoder.write_bytes(b"a different executable cannot use the reviewed version label")
            destination = directory / "new-output"
            with self.assertRaisesRegex(ValueError, "Encoder executable differs"):
                build.build(self.arguments(destination, encoder))
            self.assertFalse(destination.exists())


class ModelPreservationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        catalog = json.loads((build.CATALOG / "catalog.json").read_text())
        cls.asset = next(asset for asset in catalog["assets"] if asset["sourceAssetId"] == RECIPE["sourceAssetId"])
        cls.textures = texture_records()

    def test_every_lod_preserves_bin_and_all_nonmaterial_source_structure(self):
        for lod in self.asset["lods"]:
            original = (build.CATALOG / lod["path"]).read_bytes()
            source, original_bin = build.parse_glb(original)
            self.assertEqual(build.digest(original), lod["sha256"])
            self.assertGreater(len(original_bin), 8)
            for variant in ("png", "ktx2"):
                with self.subTest(lod=lod["level"], variant=variant):
                    result, bindings = build.copied_model(original, self.textures, variant)
                    actual, actual_bin = build.parse_glb(result)
                    self.assertEqual(actual_bin, original_bin)
                    self.assertEqual(actual["materials"][:len(source["materials"])], source["materials"])
                    restored = copy.deepcopy(actual)
                    restored["materials"] = source["materials"]
                    for mesh_index, mesh in enumerate(restored["meshes"]):
                        for primitive_index, primitive in enumerate(mesh["primitives"]):
                            primitive["material"] = source["meshes"][mesh_index]["primitives"][primitive_index]["material"]
                    for key in ("images", "textures", "samplers", "extensionsUsed", "extensionsRequired"):
                        if key in source:
                            restored[key] = source[key]
                        else:
                            restored.pop(key, None)
                    # Includes accessors, bounds, nodes, sockets, transforms, UVs,
                    # scene roots, extras, buffer views and every other source field.
                    self.assertEqual(restored, source)
                    self.assertEqual(len(bindings), sum(len(mesh["primitives"]) for mesh in source["meshes"]))

    def test_missing_uv_and_lettering_remain_factor_only_at_every_lod(self):
        expected_textured = {0: 107, 1: 88, 2: 47}
        for lod in self.asset["lods"]:
            original = (build.CATALOG / lod["path"]).read_bytes()
            source, _ = build.parse_glb(original)
            result, bindings = build.copied_model(original, self.textures, "ktx2")
            actual, _ = build.parse_glb(result)
            with self.subTest(lod=lod["level"]):
                self.assertEqual(sum(binding["textureSet"] is not None for binding in bindings), expected_textured[lod["level"]])
                self.assertEqual(sum(binding["reason"] == "missing-uv0" for binding in bindings), 3)
                for binding in bindings:
                    primitive = source["meshes"][binding["mesh"]]["primitives"][binding["primitive"]]
                    role = source["materials"][primitive["material"]]["extras"]["catalog_material_role"]
                    if "TEXCOORD_0" not in primitive["attributes"] or role in ("ink", "white"):
                        self.assertIsNone(binding["textureSet"])
                        self.assertEqual(binding["material"], primitive["material"])
                        self.assertEqual(actual["materials"][binding["material"]], source["materials"][primitive["material"]])

    def test_codec_binding_and_material_channels_are_explicit(self):
        original = (build.CATALOG / self.asset["lods"][0]["path"]).read_bytes()
        source, _ = build.parse_glb(original)
        ids = [texture["id"] for texture in self.textures]
        for variant in ("png", "ktx2"):
            result, _ = build.copied_model(original, self.textures, variant)
            actual, _ = build.parse_glb(result)
            with self.subTest(variant=variant):
                self.assertEqual(len(actual["images"]), 14)
                self.assertEqual(actual.get("extensionsUsed", []), source.get("extensionsUsed", []) + (["KHR_texture_basisu"] if variant == "ktx2" else []))
                self.assertEqual(actual.get("extensionsRequired", []), ["KHR_texture_basisu"] if variant == "ktx2" else source.get("extensionsRequired", []))
                self.assertEqual(actual["samplers"], [{"wrapS": 10497, "wrapT": 10497, "magFilter": 9729, "minFilter": 9987}])
                for index, texture in enumerate(actual["textures"]):
                    self.assertEqual(texture["sampler"], 0)
                    if variant == "ktx2":
                        self.assertNotIn("source", texture)
                        self.assertEqual(texture["extensions"]["KHR_texture_basisu"]["source"], index)
                        self.assertEqual(actual["extensionsRequired"], ["KHR_texture_basisu"])
                    else:
                        self.assertEqual(texture["source"], index)
                        self.assertNotIn("extensions", texture)
                    self.assertEqual(actual["images"][index]["uri"], self.textures[index][variant]["uri"])
                    self.assertEqual(actual["images"][index]["mimeType"], "image/png" if variant == "png" else "image/ktx2")
                clones = actual["materials"][len(source["materials"]):]
                self.assertEqual(len(clones), 5)
                for material in clones:
                    set_id = material["extras"]["texture_set"]
                    pbr = material["pbrMetallicRoughness"]
                    self.assertEqual(ids[pbr["baseColorTexture"]["index"]], set_id + ".baseColor")
                    self.assertEqual(ids[pbr["metallicRoughnessTexture"]["index"]], set_id + ".orm")
                    self.assertEqual(material["occlusionTexture"]["index"], pbr["metallicRoughnessTexture"]["index"])
                    self.assertEqual(ids[material["normalTexture"]["index"]], set_id + ".normal")
                    self.assertEqual(material["alphaMode"], "OPAQUE")
                    if set_id == "copper":
                        self.assertNotIn("emissiveTexture", material)
                        self.assertNotIn("emissiveFactor", material)
                        self.assertNotIn("KHR_materials_emissive_strength", material.get("extensions", {}))
                    if set_id == "green":
                        self.assertEqual(material["emissiveFactor"], [1, 1, 1])
                        self.assertEqual(ids[material["emissiveTexture"]["index"]], "green.emissive")


class AuthoredPixelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.maps = {material["id"]: build.maps(RECIPE, material) for material in RECIPE["sets"]}

    def test_canonical_green_and_nonemissive_copper(self):
        green = bytes([76, 255, 169, 255]) * (256 * 256)
        self.assertEqual(self.maps["green"]["baseColor"], green)
        self.assertEqual(self.maps["green"]["emissive"], green)
        self.assertNotIn("emissive", self.maps["copper"])
        self.assertEqual(set(self.maps["copper"]["baseColor"][3::4]), {255})

    def test_packed_orm_channels_preserve_the_authored_meanings(self):
        for material in RECIPE["sets"]:
            with self.subTest(material=material["id"]):
                pixels = self.maps[material["id"]]["orm"]
                occlusion, roughness, metallic, alpha = (pixels[channel::4] for channel in range(4))
                self.assertGreaterEqual(min(occlusion), 235)
                self.assertEqual(max(occlusion), 255)
                self.assertGreater(max(roughness), min(roughness))
                self.assertAlmostEqual(sum(roughness) / len(roughness), material["roughness"] * 255, delta=1)
                self.assertEqual(set(metallic), {round(material["metallic"] * 255)})
                self.assertEqual(set(alpha), {255})

    def test_normal_maps_have_unit_xyz_and_positive_z(self):
        for material, maps in self.maps.items():
            with self.subTest(material=material):
                pixels = maps["normal"]
                self.assertLess(min(pixels[0::4]), 128)
                self.assertGreater(max(pixels[0::4]), 128)
                self.assertLess(min(pixels[1::4]), 128)
                self.assertGreater(max(pixels[1::4]), 128)
                self.assertGreater(min(pixels[2::4]), 240)
                self.assertEqual(set(pixels[3::4]), {255})
                for offset in range(0, len(pixels), 4):
                    normal = [(pixels[offset + channel] / 255) * 2 - 1 for channel in range(3)]
                    self.assertAlmostEqual(math.sqrt(sum(value * value for value in normal)), 1, delta=0.008)

    def test_panel_alpha_thirds_and_green_emissive_marks(self):
        pixels = self.maps["panel"]["baseColor"]
        for y in (0, 127, 255):
            for x, alpha in [(0, 0), (84, 0), (85, 128), (169, 128), (170, 255), (255, 255)]:
                self.assertEqual(pixels[(y * 256 + x) * 4 + 3], alpha)
        emissive = self.maps["panel"]["emissive"]
        for x, y, expected in [(0, 0, [0, 0, 0, 255]), (8, 0, [76, 255, 169, 255]), (0, 10, [76, 255, 169, 255])]:
            offset = (y * 256 + x) * 4
            self.assertEqual(list(emissive[offset:offset + 4]), expected)

    def test_png_metadata_and_pixels_are_lossless_and_role_specific(self):
        for role in ("baseColor", "normal", "orm", "emissive"):
            srgb = role in ("baseColor", "emissive")
            rgba = self.maps["green"][role]
            png = build.png_bytes(256, 256, rgba, srgb)
            self.assertEqual(png[:8], b"\x89PNG\r\n\x1a\n")
            chunks, offset = {}, 8
            while offset < len(png):
                length, kind = struct.unpack_from(">I4s", png, offset)
                data = png[offset + 8:offset + 8 + length]
                crc = struct.unpack_from(">I", png, offset + 8 + length)[0]
                self.assertEqual(crc, zlib.crc32(kind + data))
                chunks[kind] = data
                offset += length + 12
            self.assertEqual(struct.unpack(">2I5B", chunks[b"IHDR"]), (256, 256, 8, 6, 0, 0, 0))
            self.assertEqual(offset, len(png))
            if srgb:
                self.assertEqual(chunks[b"sRGB"], b"\0")
                self.assertNotIn(b"gAMA", chunks)
            else:
                self.assertEqual(struct.unpack(">I", chunks[b"gAMA"])[0], 100000)
                self.assertNotIn(b"sRGB", chunks)
            rows = zlib.decompress(chunks[b"IDAT"])
            self.assertEqual(rows, b"".join(b"\0" + rgba[y * 1024:(y + 1) * 1024] for y in range(256)))


if __name__ == "__main__":
    unittest.main()

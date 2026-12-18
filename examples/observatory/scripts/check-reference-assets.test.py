"""Failure-oriented tests for the bounded reference export checker.

Fixtures are small authored GLBs, independent of Blender and committed assets.
The tests intentionally refresh declared hashes after structural corruption so
the semantic checks, rather than only the outer byte binding, must catch it.
"""
import base64
import copy
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest


CHECKER_PATH = Path(__file__).with_name("check-reference-assets.py")
SPEC = importlib.util.spec_from_file_location("reference_asset_checker", CHECKER_PATH)
CHECKER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CHECKER)
ROOTS = ["GRAIN_R3_restoration_room", "CLUSTER_R3_cantilever_archive", "CLUSTER_R3_service_spine",
         "CLUSTER_R3_offset_duplex", "CLUSTER_R3_review_lantern", "CLUSTER_R3_split_transfer_hall",
         "CLUSTER_R3_solid_utility_stack"]
VERSION = "authored-checker-fixture/v1"
GREEN = [0.07227185068231748, 1.0, 0.39675523072562685]
COPPER = [0.39675523072562685, 0.13563332965520566, 0.04817182422688942]
GLASS = [0.9215818562772946, 0.938685728457888, 0.9559733532492861]


def descriptor(data):
    return {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def glb(document, binary):
    content = json.dumps(document, separators=(",", ":")).encode()
    content += b" " * (-len(content) % 4)
    binary += b"\0" * (-len(binary) % 4)
    return (struct.pack("<III", 0x46546C67, 2, 28 + len(content) + len(binary))
            + struct.pack("<II", len(content), 0x4E4F534A) + content
            + struct.pack("<II", len(binary), 0x004E4942) + binary)


def model_fixture(roots):
    # One genuine triangle and an embedded 1x1 PNG are reused by the small
    # primitive/material fixtures. These are fixtures, not production geometry.
    png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=")
    binary = struct.pack("<9f3H", 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 2) + b"\0\0" + png
    materials = [
        {"name": "Glass_thin_transmission_slate", "pbrMetallicRoughness": {"baseColorFactor": GLASS + [1], "roughnessFactor": .035, "metallicFactor": 0},
         "extensions": {"KHR_materials_transmission": {"transmissionFactor": 1}, "KHR_materials_ior": {"ior": 1.46},
                        "KHR_materials_clearcoat": {"clearcoatFactor": .22, "clearcoatRoughnessFactor": .08}}},
        {"name": "Copper_natural_nonemissive", "pbrMetallicRoughness": {"baseColorFactor": COPPER + [1], "roughnessFactor": .38, "metallicFactor": .8}},
        {"name": "SPAWN_green_4CFFA9_practical", "pbrMetallicRoughness": {"baseColorFactor": GREEN + [1]}, "emissiveFactor": GREEN,
         "extensions": {"KHR_materials_emissive_strength": {"emissiveStrength": 2.1}}},
        {"name": "Screen_green_low_luminance", "pbrMetallicRoughness": {"baseColorFactor": GREEN + [1]}, "emissiveFactor": [v * .5 for v in GREEN]},
        {"name": "Fixture_embedded_texture", "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}},
    ]
    document = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": []}], "nodes": [],
                "buffers": [{"byteLength": len(binary)}],
                "bufferViews": [{"buffer": 0, "byteOffset": 0, "byteLength": 36}, {"buffer": 0, "byteOffset": 36, "byteLength": 6},
                                {"buffer": 0, "byteOffset": 44, "byteLength": len(png)}],
                "accessors": [{"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3"},
                              {"bufferView": 1, "componentType": 5123, "count": 3, "type": "SCALAR"}],
                "images": [{"bufferView": 2, "mimeType": "image/png"}], "textures": [{"source": 0}], "materials": materials,
                "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1, "material": i} for i in range(len(materials))]}]}
    metadata_roots = []
    for root_name in roots:
        root_index = len(document["nodes"])
        document["scenes"][0]["nodes"].append(root_index)
        root = {"name": root_name, "extras": {"asset_version": VERSION}, "children": [root_index + 1]}
        document["nodes"].extend([root, {"name": root_name + "_fixture_mesh", "mesh": 0}])
        anchors = {}
        roles = ["IN", "OUT", "ECON", "GOV"] if root_name == ROOTS[0] else ["IN", "OUT", "ECON"]
        for number, role in enumerate(roles):
            name = ("GRAIN_R3" if root_name == ROOTS[0] else root_name) + "_" + role
            position = [number + 1, 2, 3]
            root["children"].append(len(document["nodes"]))
            document["nodes"].append({"name": name, "translation": position, "extras": {"attachment_role": role}})
            anchors[name if root_name == ROOTS[0] else role] = position
        metadata_roots.append({"name": root_name, "anchors": anchors, "mesh_nodes": 1, "triangles": len(materials), "materials": [m["name"] for m in materials]})
    return document, binary, metadata_roots


class ReferenceAssetContractTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.builder = self.root / "build_assets.py"
        self.builder.write_text("# An independent fixture builder binding.\n")
        self.metadata_path = self.root / "asset-metadata.json"
        grain, grain_binary, grain_roots = model_fixture(ROOTS[:1])
        kit, kit_binary, kit_roots = model_fixture(ROOTS[1:])
        self.documents = {"grain-room-r3.glb": grain, "cluster-kit-r3.glb": kit}
        self.binaries = {"grain-room-r3.glb": grain_binary, "cluster-kit-r3.glb": kit_binary}
        self.metadata = {"schemaVersion": 1, "version": VERSION, "sourceFile": self.builder.name,
                         "axes": {"up": "+Y", "right": "+X", "front": "+Z", "units": "meters"},
                         "grain": grain_roots[0], "clusterRoots": kit_roots, "files": {}}
        self.write_bound_fixture()

    def write_bound_fixture(self):
        self.metadata["files"][self.builder.name] = descriptor(self.builder.read_bytes())
        for filename, document in self.documents.items():
            data = glb(document, self.binaries[filename])
            (self.root / filename).write_bytes(data)
            self.metadata["files"][filename] = descriptor(data)
        self.metadata_path.write_text(json.dumps(self.metadata))

    def validate(self):
        return CHECKER.validate_assets(self.root, self.metadata_path, self.builder)

    def test_deterministic_receipt_binds_actual_inputs_without_granting_approval(self):
        first = self.validate()
        self.assertEqual(first, self.validate())
        self.assertEqual(first["builderSHA256"], hashlib.sha256(self.builder.read_bytes()).hexdigest())
        self.assertEqual(first["metadataSHA256"], hashlib.sha256(self.metadata_path.read_bytes()).hexdigest())
        self.assertEqual([len(model["sockets"]) for model in first["models"]], [4, 18])
        self.assertEqual(first["visualAcceptance"], "pending")
        self.assertFalse(first["productionApproved"])
        self.assertFalse(first["installed"])

    def test_nested_rotated_scaled_ancestor_is_measured_and_ancestor_drift_is_rejected(self):
        document = self.documents["grain-room-r3.glb"]
        anchor_index = next(i for i, node in enumerate(document["nodes"]) if node["name"] == "GRAIN_R3_IN")
        root = document["nodes"][0]
        root["children"].remove(anchor_index)
        root["children"].append(len(document["nodes"]))
        document["nodes"][anchor_index]["translation"] = [1, 0, 0]
        ancestor = {"name": "rotated_socket_mount", "translation": [3, 4, 5], "rotation": [0, 0, math.sqrt(.5), math.sqrt(.5)],
                    "scale": [2, 1, 1], "children": [anchor_index]}
        document["nodes"].append(ancestor)
        self.metadata["grain"]["anchors"]["GRAIN_R3_IN"] = [3, 6, 5]
        self.write_bound_fixture()
        result = self.validate()
        socket = next(s for s in result["models"][0]["sockets"] if s["name"] == "GRAIN_R3_IN")
        self.assertLess(socket["errorMeters"], 1e-10)
        ancestor["translation"][0] += .1
        self.write_bound_fixture()
        with self.assertRaisesRegex(CHECKER.AssetValidationError, "socket ancestor transform mismatch"):
            self.validate()

    def test_column_major_matrix_socket_is_supported(self):
        node = self.documents["grain-room-r3.glb"]["nodes"][2]
        node.pop("translation")
        node["matrix"] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1]
        self.write_bound_fixture()
        self.validate()

    def test_resource_corruption_is_rejected_after_model_hash_is_rebound(self):
        original = copy.deepcopy(self.documents["grain-room-r3.glb"])
        mutations = [
            (lambda d: d["images"][0].update(bufferView=999), "image buffer view"),
            (lambda d: d["images"][0].update(uri="https://example.invalid/not-embedded.png"), "URI resource"),
            (lambda d: d["bufferViews"][0].update(byteLength=100000), "escapes the embedded buffer"),
            (lambda d: d["textures"][0].update(source=999), "texture image"),
            (lambda d: d["accessors"][0].update(count=100000), "exceeds its buffer view"),
        ]
        for mutate, message in mutations:
            with self.subTest(message=message):
                self.documents["grain-room-r3.glb"] = copy.deepcopy(original)
                mutate(self.documents["grain-room-r3.glb"])
                self.write_bound_fixture()
                with self.assertRaisesRegex(CHECKER.AssetValidationError, message):
                    self.validate()

    def test_glass_contract_refuses_alpha_blending_missing_transmission_and_wrong_optics(self):
        original = copy.deepcopy(self.documents["grain-room-r3.glb"])
        mutations = [
            (lambda m: m.update(alphaMode="BLEND"), "OPAQUE alpha mode"),
            (lambda m: m.update(doubleSided=True), "single-sided faces"),
            (lambda m: m["pbrMetallicRoughness"]["baseColorFactor"].__setitem__(3, .08), "glass alpha"),
            (lambda m: m["pbrMetallicRoughness"]["baseColorFactor"].__setitem__(0, .40724), "glass near-clear base color"),
            (lambda m: m["pbrMetallicRoughness"].update(roughnessFactor=.08), "glass roughness"),
            (lambda m: m["extensions"].pop("KHR_materials_transmission"), "glass transmission"),
            (lambda m: m["extensions"]["KHR_materials_transmission"].update(transmissionFactor=.96), "glass transmission"),
            (lambda m: m["extensions"]["KHR_materials_ior"].update(ior=1.5), "glass IOR"),
            (lambda m: m["extensions"]["KHR_materials_clearcoat"].update(clearcoatFactor=.1), "glass clearcoat"),
            (lambda m: m["pbrMetallicRoughness"].update(metallicFactor=.2), "glass metallic"),
            (lambda m: m["extensions"].update(KHR_materials_volume={"thicknessFactor": .02}), "must not add a volume extension"),
        ]
        for mutate, message in mutations:
            with self.subTest(message=message):
                self.documents["grain-room-r3.glb"] = copy.deepcopy(original)
                mutate(self.documents["grain-room-r3.glb"]["materials"][0])
                self.write_bound_fixture()
                with self.assertRaisesRegex(CHECKER.AssetValidationError, message):
                    self.validate()

    def test_emissive_copper_and_changed_spawn_green_are_rejected(self):
        document = self.documents["grain-room-r3.glb"]
        document["materials"][1]["emissiveFactor"] = [0, .02, 0]
        self.write_bound_fixture()
        with self.assertRaisesRegex(CHECKER.AssetValidationError, "copper emission"):
            self.validate()
        document["materials"][1].pop("emissiveFactor")
        document["materials"][2]["pbrMetallicRoughness"]["baseColorFactor"][0] = .3
        self.write_bound_fixture()
        with self.assertRaisesRegex(CHECKER.AssetValidationError, "practical base color"):
            self.validate()

    def test_nonfinite_transform_and_root_scale_are_rejected(self):
        document = self.documents["grain-room-r3.glb"]
        document["nodes"][1]["translation"] = [float("nan"), 0, 0]
        self.write_bound_fixture()
        with self.assertRaisesRegex(CHECKER.AssetValidationError, "nonfinite"):
            self.validate()
        document["nodes"][1].pop("translation")
        document["nodes"][0]["scale"] = [2, 2, 2]
        self.write_bound_fixture()
        with self.assertRaisesRegex(CHECKER.AssetValidationError, "nonidentity export root"):
            self.validate()

    def test_missing_socket_and_wrong_metadata_mesh_totals_are_rejected(self):
        document = self.documents["grain-room-r3.glb"]
        node = document["nodes"][2]
        node.pop("extras")
        self.write_bound_fixture()
        with self.assertRaisesRegex(CHECKER.AssetValidationError, "socket role"):
            self.validate()
        node["extras"] = {"attachment_role": "IN"}
        self.metadata["grain"]["triangles"] += 1
        self.write_bound_fixture()
        with self.assertRaisesRegex(CHECKER.AssetValidationError, "mesh/triangle totals"):
            self.validate()

    def test_builder_and_model_byte_binding_cannot_be_reused_after_a_change(self):
        self.builder.write_text("# Changed after metadata was produced.\n")
        with self.assertRaisesRegex(CHECKER.AssetValidationError, "byte/hash binding mismatch: build_assets.py"):
            self.validate()
        self.write_bound_fixture()
        model = self.root / "grain-room-r3.glb"
        model.write_bytes(model.read_bytes() + b"extra")
        with self.assertRaisesRegex(CHECKER.AssetValidationError, "byte/hash binding mismatch: grain-room-r3.glb"):
            self.validate()

    def test_cli_without_output_prints_success_and_creates_no_artifacts(self):
        before = {path.relative_to(self.root): path.read_bytes() for path in self.root.rglob("*") if path.is_file()}
        result = subprocess.run([sys.executable, str(CHECKER_PATH), "--asset-dir", str(self.root), "--metadata", str(self.metadata_path),
                                 "--builder", str(self.builder)], capture_output=True, text=True, cwd=self.root)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), self.validate())
        after = {path.relative_to(self.root): path.read_bytes() for path in self.root.rglob("*") if path.is_file()}
        self.assertEqual(after, before)

    def test_cli_failure_preserves_existing_receipt(self):
        output = self.root / "receipt.json"
        output.write_text("previous valid receipt\n")
        self.documents["grain-room-r3.glb"]["materials"][0]["alphaMode"] = "BLEND"
        self.write_bound_fixture()
        result = subprocess.run([sys.executable, str(CHECKER_PATH), "--asset-dir", str(self.root), "--metadata", str(self.metadata_path),
                                 "--builder", str(self.builder), "--output", str(output)], capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("OPAQUE alpha mode", result.stderr)
        self.assertEqual(output.read_text(), "previous valid receipt\n")


if __name__ == "__main__":
    unittest.main()

"""Check the authored GRAIN/kit export contract using only the Python standard library.

This is a bounded structural/material check, not a complete glTF validator or a
visual-acceptance decision. No Blender process, network access or source edits
are performed. The deterministic receipt binds the exact model, metadata,
builder and checker bytes inspected by this command.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import struct
import sys


GRAIN_ROOT = "GRAIN_R3_restoration_room"
KIT_ROOTS = (
    "CLUSTER_R3_cantilever_archive", "CLUSTER_R3_service_spine",
    "CLUSTER_R3_offset_duplex", "CLUSTER_R3_review_lantern",
    "CLUSTER_R3_split_transfer_hall", "CLUSTER_R3_solid_utility_stack",
)
GLASS_NAME = "Glass_thin_transmission_slate"
COPPER_NAME = "Copper_natural_nonemissive"
GREEN_NAMES = {"SPAWN_green_4CFFA9_practical": 2.1, "Screen_green_low_luminance": .5}
SOCKET_TOLERANCE = 1e-5
VALUE_TOLERANCE = 1e-6
IDENTITY = [[float(row == column) for column in range(4)] for row in range(4)]


class AssetValidationError(ValueError):
    """An actual export differs from its declared bounded authoring contract."""


def require(condition, message):
    if not condition:
        raise AssetValidationError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def finite(value, label):
    require(type(value) in (int, float) and math.isfinite(value), f"{label}: expected a finite number")
    return value


def vector(value, length, label):
    require(isinstance(value, list) and len(value) == length, f"{label}: expected {length} values")
    return [finite(item, label) for item in value]


def close(actual, expected, label, tolerance=VALUE_TOLERANCE):
    finite(actual, label)
    require(abs(actual - expected) <= tolerance, f"{label}: expected {expected}, received {actual}")


def close_vector(actual, expected, label):
    actual = vector(actual, len(expected), label)
    for received, wanted in zip(actual, expected):
        close(received, wanted, label)
    return actual


def index(value, values, label):
    require(type(value) is int and 0 <= value < len(values), f"{label}: missing or invalid resource index")
    return values[value]


def strict_json(data, label):
    def no_constant(value):
        raise AssetValidationError(f"{label}: nonfinite JSON number {value}")

    def no_duplicates(pairs):
        result = {}
        for key, value in pairs:
            require(key not in result, f"{label}: duplicate JSON key {key}")
            result[key] = value
        return result

    try:
        return json.loads(data, parse_constant=no_constant, object_pairs_hook=no_duplicates)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise AssetValidationError(f"{label}: invalid JSON") from error


def parse_glb(data, label):
    require(len(data) >= 28, f"{label}: truncated GLB")
    magic, version, total = struct.unpack_from("<III", data)
    require(magic == 0x46546C67 and version == 2 and total == len(data), f"{label}: invalid GLB header")
    chunks = []
    offset = 12
    while offset < len(data):
        require(offset + 8 <= len(data), f"{label}: truncated chunk header")
        length, kind = struct.unpack_from("<II", data, offset)
        offset += 8
        require(length % 4 == 0 and offset + length <= len(data), f"{label}: invalid chunk length")
        chunks.append((kind, data[offset:offset + length]))
        offset += length
    require([kind for kind, _ in chunks] == [0x4E4F534A, 0x004E4942], f"{label}: expected one JSON and one embedded BIN chunk")
    document = strict_json(chunks[0][1], label)
    require(isinstance(document, dict) and document.get("asset", {}).get("version") == "2.0", f"{label}: expected glTF 2.0")
    return document, chunks[1][1]


def check_resources(document, binary, label):
    # Authored files have no URI at all, including data: URIs. One GLB BIN chunk
    # supplies every accessor and image; a URI would silently add another input.
    def no_uri(value):
        if isinstance(value, dict):
            require("uri" not in value, f"{label}: external or URI resource is forbidden")
            for child in value.values():
                no_uri(child)
        elif isinstance(value, list):
            for child in value:
                no_uri(child)
    no_uri(document)
    buffers = document.get("buffers", [])
    require(len(buffers) == 1, f"{label}: expected exactly one embedded buffer")
    size = buffers[0].get("byteLength")
    require(type(size) is int and size > 0 and 0 <= len(binary) - size <= 3, f"{label}: embedded buffer length mismatch")
    views = document.get("bufferViews", [])
    for number, view in enumerate(views):
        offset, length = view.get("byteOffset", 0), view.get("byteLength")
        require(view.get("buffer") == 0 and type(offset) is int and offset >= 0 and type(length) is int and length > 0 and offset + length <= size,
                f"{label}: buffer view {number} escapes the embedded buffer")
    images = document.get("images", [])
    for image in images:
        index(image.get("bufferView"), views, f"{label}: image buffer view")
        require(image.get("mimeType") in ("image/png", "image/jpeg", "image/webp"), f"{label}: unsupported or missing image MIME type")
    textures = document.get("textures", [])
    for texture in textures:
        index(texture.get("source"), images, f"{label}: texture image")
    for material in document.get("materials", []):
        def check_texture_refs(value):
            if not isinstance(value, dict):
                return
            for key, child in value.items():
                if key.endswith("Texture") and isinstance(child, dict):
                    index(child.get("index"), textures, f"{label}: material texture")
                check_texture_refs(child)
        check_texture_refs(material)
    accessors = document.get("accessors", [])
    widths = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
    components = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
    for number, accessor in enumerate(accessors):
        require("sparse" not in accessor, f"{label}: sparse accessors are outside this authored export contract")
        view = index(accessor.get("bufferView"), views, f"{label}: accessor {number} buffer view")
        count, offset = accessor.get("count"), accessor.get("byteOffset", 0)
        width, count_components = widths.get(accessor.get("componentType")), components.get(accessor.get("type"))
        require(width is not None and count_components is not None and type(count) is int and count > 0 and type(offset) is int and offset >= 0,
                f"{label}: invalid accessor {number}")
        element_size = width * count_components
        stride = view.get("byteStride", element_size)
        require(type(stride) is int and stride >= element_size and offset + (count - 1) * stride + element_size <= view["byteLength"],
                f"{label}: accessor {number} exceeds its buffer view")
    return {"buffers": 1, "bufferViews": len(views), "images": len(images), "textures": len(textures), "accessors": len(accessors)}


def multiply(left, right):
    return [[sum(left[row][k] * right[k][column] for k in range(4)) for column in range(4)] for row in range(4)]


def node_transform(node, label):
    if "matrix" in node:
        require(not any(key in node for key in ("translation", "rotation", "scale")), f"{label}: mixed matrix and TRS transforms")
        values = vector(node["matrix"], 16, label)
        result = [[values[row + 4 * column] for column in range(4)] for row in range(4)]
        close_vector(result[3], [0, 0, 0, 1], f"{label}: affine matrix")
        return result
    translation = vector(node.get("translation", [0, 0, 0]), 3, label)
    scale = vector(node.get("scale", [1, 1, 1]), 3, label)
    x, y, z, w = vector(node.get("rotation", [0, 0, 0, 1]), 4, label)
    close(x*x + y*y + z*z + w*w, 1, f"{label}: quaternion norm", 1e-5)
    rotation = [
        [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
        [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
        [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)],
    ]
    return [[rotation[row][column] * scale[column] for column in range(3)] + [translation[row]] for row in range(3)] + [[0, 0, 0, 1]]


def linear_rgb(hex_color):
    values = [int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4 for value in values]


def check_materials(materials, label):
    names = [material.get("name") for material in materials]
    require(all(isinstance(name, str) and name for name in names) and len(names) == len(set(names)), f"{label}: missing or duplicate material names")
    by_name = dict(zip(names, materials))
    for name in [GLASS_NAME, COPPER_NAME, *GREEN_NAMES]:
        require(name in by_name, f"{label}: missing required material {name}")
    glass = by_name[GLASS_NAME]
    pbr = glass.get("pbrMetallicRoughness", {})
    base = vector(pbr.get("baseColorFactor", [1, 1, 1, 1]), 4, f"{label}: glass base color")
    require(all(0 <= value <= 1 for value in base), f"{label}: glass base color outside [0,1]")
    close(base[3], 1, f"{label}: glass alpha")
    close_vector(base[:3], linear_rgb("#F6F8FA"), f"{label}: glass near-clear base color")
    require(glass.get("alphaMode", "OPAQUE") == "OPAQUE" and glass.get("doubleSided", False) is False,
            f"{label}: glass must retain OPAQUE alpha mode and single-sided faces")
    close(pbr.get("roughnessFactor", 1), .035, f"{label}: glass roughness")
    close(pbr.get("metallicFactor", 1), 0, f"{label}: glass metallic factor")
    extensions = glass.get("extensions", {})
    transmission = extensions.get("KHR_materials_transmission", {})
    coat = extensions.get("KHR_materials_clearcoat", {})
    close(transmission.get("transmissionFactor", 0), 1, f"{label}: glass transmission")
    close(extensions.get("KHR_materials_ior", {}).get("ior", 1.5), 1.46, f"{label}: glass IOR")
    close(coat.get("clearcoatFactor", 0), .22, f"{label}: glass clearcoat")
    close(coat.get("clearcoatRoughnessFactor", 0), .08, f"{label}: glass clearcoat roughness")
    require(not any(key.endswith("Texture") for record in (pbr, transmission, coat) for key in record), f"{label}: unexpected texture modifies the checked glass factors")
    require("KHR_materials_unlit" not in extensions, f"{label}: glass cannot be unlit")
    require("KHR_materials_volume" not in extensions, f"{label}: thin glass must not add a volume extension")

    copper = by_name[COPPER_NAME]
    cpbr = copper.get("pbrMetallicRoughness", {})
    close_vector(cpbr.get("baseColorFactor", [1, 1, 1, 1]), linear_rgb("#A9673E") + [1], f"{label}: natural copper color")
    close(cpbr.get("metallicFactor", 1), .8, f"{label}: natural copper metallic factor")
    close(cpbr.get("roughnessFactor", 1), .38, f"{label}: natural copper roughness")
    close_vector(copper.get("emissiveFactor", [0, 0, 0]), [0, 0, 0], f"{label}: copper emission")
    require("emissiveTexture" not in copper and "baseColorTexture" not in cpbr and "KHR_materials_unlit" not in copper.get("extensions", {}),
            f"{label}: copper must remain untextured natural PBR and nonemissive")
    greens = []
    for name, strength in GREEN_NAMES.items():
        material = by_name[name]
        gpbr = material.get("pbrMetallicRoughness", {})
        close_vector(gpbr.get("baseColorFactor", [1, 1, 1, 1]), linear_rgb("#4CFFA9") + [1], f"{label}: {name} base color")
        emission = vector(material.get("emissiveFactor", [0, 0, 0]), 3, f"{label}: {name} emission")
        multiplier = finite(material.get("extensions", {}).get("KHR_materials_emissive_strength", {}).get("emissiveStrength", 1), f"{label}: {name} strength")
        close_vector([value * multiplier for value in emission], [value * strength for value in linear_rgb("#4CFFA9")], f"{label}: {name} effective emission")
        require("baseColorTexture" not in gpbr and "emissiveTexture" not in material, f"{label}: unexpected texture modifies {name}")
        greens.append({"name": name, "baseColor": "#4CFFA9", "emissionStrength": strength})
    return {"glass": {"name": GLASS_NAME, "baseColor": "#F6F8FA", "baseColorFactor": base, "alphaMode": "OPAQUE", "doubleSided": False, "alpha": base[3],
                      "roughness": pbr["roughnessFactor"], "metallic": pbr["metallicFactor"], "transmission": transmission["transmissionFactor"],
                      "ior": extensions["KHR_materials_ior"]["ior"], "clearcoat": coat["clearcoatFactor"], "clearcoatRoughness": coat["clearcoatRoughnessFactor"]},
            "copper": {"name": COPPER_NAME, "color": "#A9673E", "emissiveFactor": copper.get("emissiveFactor", [0, 0, 0])}, "green": greens}


def check_model(document, binary, specs, version, label):
    resources = check_resources(document, binary, label)
    nodes = document.get("nodes", [])
    require(isinstance(nodes, list) and nodes, f"{label}: missing nodes")
    scenes = document.get("scenes", [])
    require(len(scenes) == 1 and document.get("scene", 0) == 0, f"{label}: expected one default scene")
    roots = scenes[0].get("nodes", [])
    root_names = [index(number, nodes, f"{label}: scene root").get("name") for number in roots]
    require(len(root_names) == len(set(root_names)) and set(root_names) == set(specs), f"{label}: exported root identities differ from metadata")
    transforms = [node_transform(node, f"{label}: node {number}") for number, node in enumerate(nodes)]
    parents = {}
    for number, node in enumerate(nodes):
        children = node.get("children", [])
        require(isinstance(children, list) and len(children) == len(set(children)), f"{label}: duplicate child")
        for child in children:
            index(child, nodes, f"{label}: child")
            require(child not in parents, f"{label}: node has multiple parents")
            parents[child] = number
    require(not any(number in parents for number in roots), f"{label}: exported root has a parent")
    world, membership = {}, {}

    def walk(number, parent_matrix, root_name, visiting):
        require(number not in visiting and number not in world, f"{label}: cyclic or reused node hierarchy")
        matrix = multiply(parent_matrix, transforms[number])
        require(all(math.isfinite(value) for row in matrix for value in row), f"{label}: nonfinite world transform")
        world[number], membership[number] = matrix, root_name
        for child in nodes[number].get("children", []):
            walk(child, matrix, root_name, visiting | {number})

    for number, root_name in zip(roots, root_names):
        require(all(abs(transforms[number][row][column] - IDENTITY[row][column]) <= VALUE_TOLERANCE for row in range(4) for column in range(4)),
                f"{label}: nonidentity export root {root_name}")
        require(nodes[number].get("extras", {}).get("asset_version") == version, f"{label}: root version differs from metadata")
        walk(number, IDENTITY, root_name, set())
    require(len(world) == len(nodes), f"{label}: unreachable or cyclic nodes outside exported roots")
    expected_sockets = {}
    for root_name, spec in specs.items():
        roles = ("IN", "OUT", "ECON", "GOV") if root_name == GRAIN_ROOT else ("IN", "OUT", "ECON")
        anchors = spec.get("anchors", {})
        keys = {"GRAIN_R3_" + role if root_name == GRAIN_ROOT else role for role in roles}
        require(set(anchors) == keys, f"{label}: incomplete or extra metadata sockets for {root_name}")
        for role in roles:
            name = ("GRAIN_R3" if root_name == GRAIN_ROOT else root_name) + "_" + role
            position = anchors[name if root_name == GRAIN_ROOT else role]
            expected_sockets[name] = (root_name, role, vector(position, 3, f"{label}: metadata socket {name}"))
    sockets = []
    found = set()
    for number, node in enumerate(nodes):
        name, role = node.get("name"), node.get("extras", {}).get("attachment_role")
        if role is None and name not in expected_sockets:
            continue
        require(name in expected_sockets and name not in found, f"{label}: unexpected or duplicate socket {name}")
        root_name, expected_role, expected_position = expected_sockets[name]
        require(role == expected_role and membership[number] == root_name, f"{label}: socket role or owning root mismatch for {name}")
        actual = [world[number][axis][3] for axis in range(3)]
        error = math.dist(actual, expected_position)
        require(error <= SOCKET_TOLERANCE, f"{label}: socket ancestor transform mismatch for {name} ({error} m)")
        found.add(name)
        sockets.append({"name": name, "root": root_name, "position": actual, "errorMeters": error})
    require(found == set(expected_sockets), f"{label}: missing socket nodes")
    meshes, accessors, materials = (document.get(key, []) for key in ("meshes", "accessors", "materials"))
    material_results = check_materials(materials, label)
    root_results = []
    for root_name, spec in specs.items():
        mesh_count, triangles, material_names = 0, 0, set()
        for number, node in enumerate(nodes):
            if membership[number] != root_name or "mesh" not in node:
                continue
            mesh_count += 1
            mesh = index(node["mesh"], meshes, f"{label}: mesh")
            require(mesh.get("primitives"), f"{label}: empty mesh")
            for primitive in mesh["primitives"]:
                require(primitive.get("mode", 4) == 4, f"{label}: expected triangle primitives")
                position = index(primitive.get("attributes", {}).get("POSITION"), accessors, f"{label}: POSITION accessor")
                require(position.get("type") == "VEC3", f"{label}: POSITION must be VEC3")
                count = index(primitive["indices"], accessors, f"{label}: indices accessor")["count"] if "indices" in primitive else position["count"]
                require(count % 3 == 0, f"{label}: incomplete triangle primitive")
                triangles += count // 3
                material_names.add(index(primitive.get("material"), materials, f"{label}: primitive material")["name"])
        require(mesh_count > 0 and mesh_count == spec.get("mesh_nodes") and triangles == spec.get("triangles"), f"{label}: mesh/triangle totals differ from metadata for {root_name}")
        require(material_names == set(spec.get("materials", [])), f"{label}: used materials differ from metadata for {root_name}")
        root_results.append({"name": root_name, "identityTransform": True, "meshNodes": mesh_count, "triangles": triangles, "materials": sorted(material_names)})
    return {"identityRoots": sorted(root_names), "roots": root_results, "embeddedResourcesOnly": True, "resources": resources,
            "finiteNodeTransforms": len(nodes), "sockets": sorted(sockets, key=lambda item: item["name"]),
            "maximumSocketErrorMeters": max(item["errorMeters"] for item in sockets), "materials": material_results}


def validate_assets(asset_dir, metadata_path, builder_path):
    asset_dir, metadata_path, builder_path = map(Path, (asset_dir, metadata_path, builder_path))
    metadata_bytes, builder_bytes = metadata_path.read_bytes(), builder_path.read_bytes()
    metadata = strict_json(metadata_bytes, "metadata")
    require(metadata.get("schemaVersion") == 1 and metadata.get("sourceFile") == builder_path.name, "Metadata schema or builder filename mismatch")
    require(metadata.get("axes") == {"up": "+Y", "right": "+X", "front": "+Z", "units": "meters"}, "Metadata axes/units mismatch")
    version = metadata.get("version")
    require(isinstance(version, str) and version, "Missing authored version")
    require(metadata.get("grain", {}).get("name") == GRAIN_ROOT, "Metadata GRAIN root mismatch")
    kit = metadata.get("clusterRoots", [])
    require(len(kit) == len(KIT_ROOTS) and {item.get("name") for item in kit} == set(KIT_ROOTS), "Metadata kit roots mismatch")
    declared = metadata.get("files", {})

    def verify_binding(name, data):
        require(declared.get(name) == {"bytes": len(data), "sha256": sha(data)}, f"Metadata byte/hash binding mismatch: {name}")

    verify_binding(builder_path.name, builder_bytes)
    models = []
    for filename, specs in [
        ("grain-room-r3.glb", {GRAIN_ROOT: metadata["grain"]}),
        ("cluster-kit-r3.glb", {item["name"]: item for item in kit}),
    ]:
        data = (asset_dir / filename).read_bytes()
        verify_binding(filename, data)
        document, binary = parse_glb(data, filename)
        models.append({"file": filename, "bytes": len(data), "sha256": sha(data), **check_model(document, binary, specs, version, filename)})
    return {"format": "spawn-reference-asset-validation/v1", "status": "pass", "version": version,
            "checkerSHA256": sha(Path(__file__).read_bytes()), "builderSHA256": sha(builder_bytes), "metadataSHA256": sha(metadata_bytes),
            "socketToleranceMeters": SOCKET_TOLERANCE, "materialValueTolerance": VALUE_TOLERANCE, "models": models,
            "visualAcceptance": "pending", "productionApproved": False, "installed": False,
            "scope": "Exact model/builder/metadata bindings, identity roots, finite full ancestor transforms, declared sockets, embedded resource ranges, root mesh/material totals and selected glass/copper/green material values. Not a complete glTF, image-codec, collision, renderer-performance or visual-acceptance validation."}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ("asset-dir", "metadata", "builder"):
        parser.add_argument("--" + option, type=Path, required=True)
    parser.add_argument("--output", type=Path, help="Optional receipt path; otherwise validate read-only and print JSON")
    args = parser.parse_args(argv)
    try:
        result = validate_assets(args.asset_dir, args.metadata, args.builder)
    except (AssetValidationError, OSError, KeyError, TypeError, RecursionError) as error:
        parser.exit(1, f"Reference asset validation failed: {error}\n")
    payload = json.dumps(result, indent=2, allow_nan=False) + "\n"
    if args.output is not None:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(payload, encoding="utf-8")
    print(payload, end="")


if __name__ == "__main__":
    main()

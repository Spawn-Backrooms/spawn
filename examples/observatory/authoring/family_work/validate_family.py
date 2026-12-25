#!/usr/bin/env python3
"""Audit the exported SPAWN architectural family without modifying its models.

    python family_work/validate_family.py
    python family_work/validate_family.py --assets dome-01
    python family_work/validate_family.py --assets cluster-02

A selected run exits successfully when every selected asset passes. The summary
only declares final_pass when all four intended outputs have been checked and
passed in this invocation. Missing outputs are always recorded as not_built.
"""

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import struct
import sys


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "asset_work"))
from validate_asset import Audit, ANCHORS, finite_vector, json_safe, reject_json_constant


INTENDED = ("dome-01", "pyramid-01", "tower-01", "cluster-02")
ROLES = ("IN", "OUT", "ECON", "GOV")
TOLERANCE = 1e-5
AUDIT_EXCEPTIONS = (OSError, ValueError, TypeError, KeyError, IndexError,
                    struct.error, RecursionError, OverflowError)


def write_json(path, data):
    path.write_text(json.dumps(json_safe(data), indent=2, allow_nan=False) + "\n")


def compare_cluster_manifest(audit, manifest, source):
    """Compare scoped anchors and scene instances using Audit's measured data."""
    report = audit.report
    scene = report.get("scene", {})
    expected_anchors = manifest.get("scoped_anchors_blender", {})
    check = {"source": str(source.resolve()),
             "coordinate_mapping": "Blender (x,y,z) to glTF (x,z,-y)",
             "tolerance_m": TOLERANCE,
             "count_scope": "default-scene mesh instances and instance triangles",
             "anchors": {}}
    for name, point in expected_anchors.items():
        if not finite_vector(point, 3):
            audit.issue("manifest_anchor", name, "Expected three finite Blender coordinates")
            continue
        expected = [point[0], point[2], -point[1]]
        actual = scene.get("anchors", {}).get(name, {}).get("world_positions", [])
        delta = (max(abs(a - b) for a, b in zip(actual[0], expected))
                 if len(actual) == 1 and finite_vector(actual[0], 3) else None)
        check["anchors"][name] = {"expected_gltf": expected, "actual_gltf": actual,
                                   "max_absolute_error_m": delta}
        if delta is None or delta > TOLERANCE:
            audit.issue("manifest_anchor_mismatch", name,
                        f"Expected {expected}; actual {actual}; tolerance {TOLERANCE:g} m")

    # An assembled scene may legitimately share mesh data between instances.
    # The build manifest counts evaluated objects, so scene-instance totals are
    # the matching measurements; unique meshes remain in the standard report.
    for key, actual in (("evaluated_triangles", scene.get("instanced_triangle_count")),
                        ("renderable_objects", scene.get("mesh_instances"))):
        expected = manifest.get(key)
        check[key] = {"expected": expected, "actual": actual}
        if not isinstance(expected, int) or isinstance(expected, bool) or expected < 1:
            audit.issue("manifest_count", key, "Expected a positive integer build count")
        elif expected != actual:
            audit.issue("manifest_count_mismatch", key, f"Expected {expected}, actual {actual}")
    if "materials" in manifest:
        expected, actual = manifest["materials"], report.get("materials", {}).get("count")
        check["materials"] = {"expected": expected, "actual": actual}
        if expected != actual:
            audit.issue("manifest_count_mismatch", "materials", f"Expected {expected}, actual {actual}")

    source_bounds = manifest.get("bounds_blender", {})
    low, high = source_bounds.get("min"), source_bounds.get("max")
    actual = scene.get("bounds")
    if (finite_vector(low, 3) and finite_vector(high, 3) and actual
            and finite_vector(actual.get("min"), 3) and finite_vector(actual.get("max"), 3)):
        expected = {"min": [low[0], low[2], -high[1]],
                    "max": [high[0], high[2], -low[1]]}
        delta = max(abs(a - b) for key in ("min", "max")
                    for a, b in zip(actual[key], expected[key]))
        check["bounds"] = {"expected_gltf": expected, "actual_gltf": actual,
                            "max_absolute_error_m": delta}
        if delta > TOLERANCE:
            audit.issue("manifest_bounds_mismatch", "bounds",
                        f"Maximum bounds discrepancy {delta:g} m")
    else:
        audit.issue("manifest_bounds", "bounds", "Valid manifest and measured scene bounds required")
    report["manifest_verification"] = check


def missing_report(stem, asset_path, manifest_path, missing):
    return {"asset_name": stem, "asset": str(asset_path.resolve()),
            "manifest": str(manifest_path.resolve()), "ok": False,
            "status": "not_built", "missing_files": missing,
            "scope": "GLB data integrity; not visual fidelity or runtime performance",
            "errors": [{"code": "not_built", "location": path,
                        "message": "Expected build output is not available"} for path in missing],
            "warnings": []}


def validate_one(stem, directory):
    asset_path = directory / (stem + ".glb")
    manifest_path = directory / (stem + "-manifest.json")
    report_path = directory / (stem + "-validation.json")
    missing = [str(p.resolve()) for p in (asset_path, manifest_path) if not p.is_file()]
    if missing:
        report = missing_report(stem, asset_path, manifest_path, missing)
        write_json(report_path, report)
        return report

    audit = Audit(asset_path, required_anchors=ANCHORS if stem != "cluster-02" else [])
    try:
        manifest = json.loads(manifest_path.read_text(), parse_constant=reject_json_constant)
        if not isinstance(manifest, dict):
            raise ValueError("Build manifest must be a JSON object")
        if stem == "cluster-02":
            scoped = manifest.get("scoped_anchors_blender")
            if not isinstance(scoped, dict) or not scoped or any(not name for name in scoped):
                audit.issue("manifest_scoped_anchors", str(manifest_path),
                            "Cluster requires a nonempty scoped_anchors_blender mapping")
                audit.run()
            else:
                audit = Audit(asset_path, required_anchors=list(scoped))
                audit.run()
                compare_cluster_manifest(audit, manifest, manifest_path)
        else:
            ports = manifest.get("ports", {})
            if not isinstance(ports, dict):
                raise ValueError("Asset manifest ports must be an object")
            for role in ROLES:
                if role not in ports:
                    audit.issue("manifest_missing_port", "Anchor_" + role,
                                "The build manifest must declare this required anchor")
            audit.run(manifest_path)
    except AUDIT_EXCEPTIONS as exc:
        audit.issue("audit_aborted", str(asset_path), f"{type(exc).__name__}: {exc}")

    report = audit.report
    report.update({"asset_name": stem, "manifest": str(manifest_path.resolve()),
                   "ok": not report["errors"],
                   "status": "passed" if not report["errors"] else "failed"})
    write_json(report_path, report)
    return report


def summarize_report(stem, report, directory):
    geometry = report.get("geometry", {})
    scene = report.get("scene", {})
    materials = report.get("materials", {})
    return {"selected": True, "status": report["status"], "ok": report["ok"],
            "report": str((directory / (stem + "-validation.json")).resolve()),
            "file_bytes": report.get("file_bytes"),
            "measured_counts": {"unique_meshes": report.get("counts", {}).get("meshes"),
                                "mesh_instances": scene.get("mesh_instances"),
                                "unique_mesh_triangles": geometry.get("triangle_count"),
                                "scene_instance_triangles": scene.get("instanced_triangle_count"),
                                "materials": materials.get("count"),
                                "emissive_materials": len(materials.get("emissive", [])),
                                "punctual_lights": report.get("punctual_lights", {}).get("count"),
                                "required_anchors": len(report.get("requirements", {}).get("anchors", [])),
                                "embedded_images": sum(bool(i.get("embedded")) for i in report.get("images", []))},
            "bounds_gltf": scene.get("bounds"),
            "missing_files": report.get("missing_files", []),
            "errors": report["errors"], "warnings": report["warnings"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", nargs="+", choices=INTENDED,
                        help="Validate only these exports; default validates all intended outputs")
    parser.add_argument("--directory", type=Path, default=ROOT / "spawn-family-02",
                        help="Directory containing family GLBs and their matching build manifests")
    args = parser.parse_args()
    directory = args.directory.resolve()
    directory.mkdir(parents=True, exist_ok=True)
    selected = tuple(dict.fromkeys(args.assets or INTENDED))
    entries = {}
    for stem in INTENDED:
        if stem in selected:
            report = validate_one(stem, directory)
            entry = summarize_report(stem, report, directory)
            entries[stem] = entry
            counts = entry["measured_counts"]
            print(f"{stem}: {entry['status']} | triangles={counts['scene_instance_triangles']} "
                  f"meshes={counts['mesh_instances']} lights={counts['punctual_lights']} "
                  f"errors={len(entry['errors'])} warnings={len(entry['warnings'])}")
            for issue in entry["errors"][:8]:
                print(f"  [{issue['code']}] {issue['location']}: {issue['message']}")
        else:
            paths = (directory / (stem + ".glb"), directory / (stem + "-manifest.json"))
            missing = [str(path) for path in paths if not path.is_file()]
            entries[stem] = {"selected": False, "status": "not_built" if missing else "not_selected",
                             "ok": False, "missing_files": missing, "measured_counts": None,
                             "errors": [], "warnings": []}

    selected_pass = all(entries[stem]["status"] == "passed" for stem in selected)
    final_pass = all(entries[stem]["status"] == "passed" for stem in INTENDED)
    summary = {"checked_at_utc": datetime.now(timezone.utc).isoformat(),
               "scope": "GLB data integrity, build-manifest agreement and canonical emissions; not visual fidelity",
               "intended_assets": list(INTENDED), "selected_assets": list(selected),
               "ok": final_pass, "final_pass": final_pass, "selected_pass": selected_pass,
               "status": "passed" if final_pass else "partial" if selected_pass else "incomplete_or_failed",
               "assets": entries}
    summary_path = directory / "family-validation.json"
    write_json(summary_path, summary)
    print(f"Selected pass: {selected_pass}; complete family pass: {final_pass}")
    print("Summary:", summary_path)
    return 0 if selected_pass else 1


if __name__ == "__main__":
    sys.exit(main())

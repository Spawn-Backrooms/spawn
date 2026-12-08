"""Qualification-only Blender driver: fail the second actual GLB export.

This is never a production pipeline entry point. It executes the unchanged,
source-pinned generator and replaces its exporter function only in this process.
"""
import importlib.util
from pathlib import Path

generator = Path(__file__).resolve().parent.parent / "catalog_work/build_catalog.py"
spec = importlib.util.spec_from_file_location("retained_catalog_failure_probe", generator)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
original_export = module.export_glb
exports = 0


def fail_after_first_export(root, output):
    global exports
    exports += 1
    if exports > 1:
        raise RuntimeError("QUALIFICATION_ONLY: deliberate exporter failure after one actual GLB")
    return original_export(root, output)


module.export_glb = fail_after_first_export
module.main()

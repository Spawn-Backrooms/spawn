#!/usr/bin/env python3
"""Stage, validate and publish a new catalog bundle without replacing a delivery."""

from __future__ import annotations

import argparse
import ctypes
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import signal
import stat
import subprocess
import sys
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone


HERE = Path(__file__).resolve().parent
PACKAGE = HERE.parent.parent
GENERATOR = PACKAGE / "authoring/catalog_work/build_catalog.py"
BASELINE = PACKAGE / "web/assets/catalog-v1/catalog.json"
VALIDATOR = HERE / "validate_staged.mjs"
PIN_PATHS = {
    "production-pack/v2.0/source/01-3D-ART-AND-MODELING/asset-catalog.csv",
    "authoring/catalog_work/derivatives.json",
    *("authoring/catalog_work/" + name for name in
      ("common.py", "families.py", "kits.py", "build_catalog.py")),
    "authoring/asset_work/fonts/DejaVuSansMono.ttf",
    "authoring/asset_work/fonts/DejaVu-LICENSE.txt",
}
RESERVED = ("catalog", "logs", "receipt.json", "validation.json", "receipt.json.tmp", "validation.json.tmp")
VALIDATION_INPUTS = (
    "scripts/check-catalog-assets.mjs", "scripts/check-catalog-mapping.mjs",
    "scripts/validate-room-asset.mjs", "authoring/catalog_work/plan_catalog.mjs",
    "coverage/generate-world-coverage.mjs", "scripts/extract-public-catalog.mjs",
    "web/atlas/catalog.js", "web/contracts/world-contract.js", "web/contracts/sha256.js",
    "web/vendor/three.module.js", "web/vendor/three.core.js",
    "authoring/catalog_work/kit-socket-contract.v1.json",
    "authoring/catalog-plan.v1.json", "authoring/blueprint-assets.v1.json",
)


class PipelineError(RuntimeError):
    """An attempt failed closed; any stage is retained for diagnosis."""


@dataclass(frozen=True)
class Config:
    out: Path
    save_blend: str | None = None
    assets: tuple[str, ...] = ()
    render: bool = False
    render_views: str = "hero"
    extra_views_assets: str = ""
    width: int = 512
    samples: int = 16
    threads: int = 6
    blender: str = "blender"
    node: str = "node"
    timeout_seconds: int = 1800


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def identity(path: Path):
    data = path.read_bytes()
    return {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def overlaps(a: Path, b: Path):
    return a == b or a in b.parents or b in a.parents


def git(*args):
    result = subprocess.run(["git", "-C", str(PACKAGE), *args],
                            text=True, capture_output=True, check=True)
    return result.stdout.strip()


def source_pins():
    baseline = json.loads(BASELINE.read_text())
    pins = baseline.get("sourcePins", [])
    if len(pins) != len(PIN_PATHS) or {p.get("path") for p in pins} != PIN_PATHS:
        raise PipelineError("The retained delivery must supply the exact eight source pins")
    for pin in pins:
        path = PACKAGE / pin["path"]
        if path.resolve() != path or not path.is_file():
            raise PipelineError("Source pin must be an ordinary retained file: " + pin["path"])
        if identity(path) != {k: pin[k] for k in ("bytes", "sha256")}:
            raise PipelineError("Retained recipe/source pin changed: " + pin["path"])
    return pins


def validation_inputs():
    paths = [Path(__file__).resolve(), VALIDATOR, *(PACKAGE / p for p in VALIDATION_INPUTS)]
    return [{"path": path.relative_to(PACKAGE).as_posix(), **identity(path)} for path in paths]


def rename_noreplace(parent_fd: int, source_name: str, destination_name: str):
    """Commit within one pinned Linux directory, including an empty-dir race."""
    libc = ctypes.CDLL(None, use_errno=True)
    rename = getattr(libc, "renameat2", None)
    if sys.platform != "linux" or rename is None:
        raise PipelineError("Atomic no-replace publication requires Linux renameat2")
    rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int,
                       ctypes.c_char_p, ctypes.c_uint]
    rename.restype = ctypes.c_int
    result = rename(parent_fd, os.fsencode(source_name), parent_fd,
                    os.fsencode(destination_name), 1)  # RENAME_NOREPLACE
    if result:
        code = ctypes.get_errno()
        raise OSError(code, os.strerror(code), destination_name)


def preflight(config: Config):
    """All destination checks precede Blender, staging, or source writes."""
    repo = Path(git("rev-parse", "--show-toplevel")).resolve()
    requested = Path(config.out).expanduser().absolute()
    destination = requested.resolve()
    if overlaps(destination, repo):
        raise PipelineError("Delivery destination overlaps the protected checkout")
    if os.path.lexists(requested) or os.path.lexists(destination):
        raise PipelineError("Delivery destination is occupied (including symlinks)")
    if not destination.parent.is_dir():
        raise PipelineError("Create an external delivery parent directory before running")
    editable = None
    if config.save_blend is not None:
        value = Path(config.save_blend).expanduser()
        candidate = (value if value.is_absolute() else destination / value).resolve()
        if overlaps(candidate, repo):
            raise PipelineError("Editable destination overlaps the protected checkout")
        if candidate == destination or destination not in candidate.parents:
            raise PipelineError("--save-blend must name a child inside the new delivery bundle")
        if any(overlaps(candidate, destination / name) for name in RESERVED):
            raise PipelineError("Editable output overlaps catalog or receipt/log output")
        editable = candidate.relative_to(destination)
    if not 128 <= config.width <= 4096 or not 1 <= config.samples <= 256 or not 1 <= config.threads <= 32:
        raise PipelineError("Render settings exceed the retained generator profile")
    if not 1 <= config.timeout_seconds <= 86400:
        raise PipelineError("Timeout must be between 1 and 86400 seconds")
    views = config.render_views.split(",")
    if len(views) != len(set(views)) or any(v not in {"hero", "front", "back", "right", "top"} for v in views):
        raise PipelineError("Invalid proof-view list")
    baseline = json.loads(BASELINE.read_text())
    all_ids = [a["sourceAssetId"] for a in baseline["assets"]]
    if len(all_ids) != 40 or len(set(all_ids)) != 40:
        raise PipelineError("The retained candidate scope must be exactly 40 unique IDs")
    if len(set(config.assets)) != len(config.assets) or set(config.assets) - set(all_ids):
        raise PipelineError("Requested asset IDs must be known and unique")
    selected = [a for a in all_ids if not config.assets or a in config.assets]
    if set(filter(None, config.extra_views_assets.split(","))) - set(selected):
        raise PipelineError("Extra-view assets must belong to the requested scope")
    if sys.platform != "linux" or not hasattr(ctypes.CDLL(None), "renameat2"):
        raise PipelineError("Atomic no-replace publication requires Linux renameat2")
    return {"requested": requested, "destination": destination, "repo": repo,
            "editable": editable, "selected": selected, "pins": source_pins(),
            "baseline": identity(BASELINE), "validationInputs": validation_inputs()}


def inventory(directory: Path):
    result = []
    if not directory.exists():
        return result
    for current, dirs, files in os.walk(directory, followlinks=False):
        for name in sorted(dirs + files):
            path = Path(current) / name
            mode = path.lstat().st_mode
            if stat.S_ISLNK(mode) or not (stat.S_ISDIR(mode) or stat.S_ISREG(mode)):
                raise PipelineError("Nonregular entry in private staging: " + str(path))
            if stat.S_ISREG(mode):
                result.append({"path": path.relative_to(directory).as_posix(), **identity(path)})
    return sorted(result, key=lambda item: item["path"])


def write_json(path: Path, value):
    temp = path.with_name(path.name + ".tmp")
    with temp.open("w") as stream:
        json.dump(value, stream, indent=2)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())
    temp.replace(path)


def process(command, log_path: Path, timeout: int):
    started = time.monotonic()
    with log_path.open("wb") as log:
        child = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)

        def stop_child():
            # A launcher may exit on TERM while an exporter descendant ignores
            # it. The process-group identity remains alive with that descendant;
            # always kill the remaining group, even when the leader has exited.
            try:
                os.killpg(child.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
            finally:
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            child.wait()

        try:
            code = child.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            stop_child()
            code = None
            log.write(b"\nPIPELINE: process timeout; child group terminated.\n")
        except BaseException:
            stop_child()
            log.write(b"\nPIPELINE: interrupted; child group terminated.\n")
            raise
    return {"command": command, "exitCode": code, "seconds": round(time.monotonic() - started, 3),
            "log": "logs/" + log_path.name, **identity(log_path)}


def tool_version(executable: str):
    path = shutil.which(executable)
    if not path:
        raise PipelineError("Required executable not found: " + executable)
    completed = subprocess.run([path, "--version"], text=True, capture_output=True,
                               check=True, timeout=30)
    return {"executable": str(Path(path).resolve()), "version": completed.stdout.strip()}


def generator_command(config: Config, stage: Path, editable: Path | None):
    command = [config.blender, "--background", "--factory-startup", "--python-exit-code", "1",
               "--python", str(GENERATOR), "--", "--out", str(stage / "catalog"),
               "--width", str(config.width), "--samples", str(config.samples),
               "--threads", str(config.threads), "--render-views", config.render_views]
    if config.render:
        command.append("--render")
    if config.extra_views_assets:
        command.extend(["--extra-views-assets", config.extra_views_assets])
    for asset in config.assets:
        command.extend(["--asset", asset])
    if editable is not None:
        command.extend(["--save-blend", str(stage / editable)])
    return command


def assert_sources(context):
    if source_pins() != context["pins"] or identity(BASELINE) != context["baseline"]:
        raise PipelineError("Retained sources changed during this attempt")
    if validation_inputs() != context["validationInputs"]:
        raise PipelineError("Orchestration/validation inputs changed during this attempt")


def assert_parent(context, parent_fd):
    expected = os.fstat(parent_fd)
    actual = context["destination"].parent.stat()
    if (actual.st_dev, actual.st_ino) != (expected.st_dev, expected.st_ino):
        raise PipelineError("Delivery parent identity changed during this attempt")
    if context["requested"].resolve() != context["destination"]:
        raise PipelineError("Delivery symlink resolution changed during this attempt")


def validate_manifest(stage: Path, context):
    full = stage / "catalog/catalog.json"
    partial = stage / "catalog/catalog.partial.json"
    complete = len(context["selected"]) == 40
    if full.exists() == partial.exists() or full.exists() != complete:
        raise PipelineError("Expected exactly one manifest matching the requested complete/partial scope")
    manifest_path = full if complete else partial
    manifest = json.loads(manifest_path.read_text())
    if manifest.get("status") != "authored-candidate" or manifest.get("failures"):
        raise PipelineError("Generator did not report a successful candidate build")
    if manifest.get("completeSourceCohort") is not complete:
        raise PipelineError("Manifest completeness does not match requested scope")
    if manifest.get("sourcePins") != context["pins"]:
        raise PipelineError("Generated manifest does not retain the approved recipe pins")
    ids = [a["sourceAssetId"] for a in manifest.get("assets", [])]
    if len(ids) != len(set(ids)) or set(ids) != set(context["selected"]):
        raise PipelineError("Generated manifest does not match the exact requested IDs")
    for asset in manifest["assets"]:
        if [lod["level"] for lod in asset.get("lods", [])] != [0, 1, 2]:
            raise PipelineError("Generated candidate must contain all three ordered LODs")
    return manifest, {"kind": "complete" if complete else "partial", "manifest": "catalog/" + manifest_path.name,
                      "candidates": len(ids), "lodFiles": sum(len(a["lods"]) for a in manifest["assets"])}


def validate_editable(stage: Path, context):
    if context["editable"] is None:
        return []
    entries = inventory(stage / context["editable"])
    if [e["path"] for e in entries] != sorted(a + ".blend" for a in context["selected"]):
        raise PipelineError("Editable output must contain exactly one LOD0 .blend per requested candidate")
    for entry in entries:
        path = stage / context["editable"] / entry["path"]
        with path.open("rb") as stream:
            header = stream.read(12)
        if len(header) != 12 or not header.startswith(b"BLENDER") or entry["bytes"] <= 12:
            raise PipelineError("Invalid editable Blender header: " + entry["path"])
    return entries


def run_build(config: Config):
    context = preflight(config)
    destination = context["destination"]
    parent_fd = os.open(destination.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    stage_name = ".catalog-stage-" + uuid.uuid4().hex
    stage = destination.parent / stage_name
    receipt = None
    stage_fd = None
    try:
        assert_parent(context, parent_fd)
        if os.path.lexists(destination):
            raise PipelineError("Delivery destination became occupied before staging")
        os.mkdir(stage_name, mode=0o700, dir_fd=parent_fd)
        stage_fd = os.open(stage_name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent_fd)
        (stage / "logs").mkdir()
        receipt = {
            "format": "spawn-catalog-pipeline-receipt/v1", "attemptId": stage_name,
            "startedAt": utc_now(), "status": "preparing", "stagingPath": str(stage),
            "destination": str(destination),
            "publication": {"method": "renameat2(RENAME_NOREPLACE)",
                            "commitCondition": "This validated bundle is published only at destination, never at stagingPath."},
            "source": {"repository": "Spawn-Backrooms/spawn", "commit": git("rev-parse", "HEAD"),
                       "tree": git("rev-parse", "HEAD^{tree}"),
                       "workingTreeStatus": git("status", "--porcelain=v1", "--untracked-files=all"),
                       "retainedCatalog": {"path": str(BASELINE.relative_to(PACKAGE)), **context["baseline"]},
                       "recipePins": context["pins"],
                       "validationInputs": context["validationInputs"]},
            "requested": {"assetIds": context["selected"], "completeCohort": len(context["selected"]) == 40,
                          "lodLevels": [0, 1, 2], "render": config.render, "renderViews": config.render_views,
                          "extraViewsAssets": config.extra_views_assets, "width": config.width,
                          "samples": config.samples, "threads": config.threads,
                          "editableDirectory": context["editable"].as_posix() if context["editable"] else None},
            "tools": {"orchestratorPython": platform.python_version(), "platform": platform.platform()},
            "validation": {"status": "NOT_RUN"},
            "acceptance": {"productionApproved": False, "installed": False, "textureCodecQualified": False},
        }
        write_json(stage / "receipt.json", receipt)
        receipt["tools"].update(blender=tool_version(config.blender), node=tool_version(config.node))
        if receipt["tools"]["blender"]["version"].splitlines()[0] != "Blender 4.3.2":
            raise PipelineError("The retained generator requires Blender 4.3.2")
        receipt["status"] = "generating"
        write_json(stage / "receipt.json", receipt)
        receipt["generation"] = process(generator_command(config, stage, context["editable"]),
                                         stage / "logs/generator.log", config.timeout_seconds)
        if receipt["generation"]["exitCode"] != 0:
            receipt["generation"]["kind"] = "failed"
            raise PipelineError("Blender failed; see logs/generator.log")
        assert_parent(context, parent_fd)
        assert_sources(context)
        manifest, result = validate_manifest(stage, context)
        receipt["generation"].update(result)
        receipt["tools"]["generatorToolchain"] = manifest.get("toolchain")
        receipt["outputs"] = {"catalog": inventory(stage / "catalog"),
                              "editable": validate_editable(stage, context)}
        if result["kind"] == "partial":
            receipt["status"] = "partial"
            receipt["validation"] = {"status": "NOT_RUN", "reason": "The unchanged independent validator requires all 40 candidates; a subset is retained unpromoted."}
            receipt["finishedAt"] = utc_now()
            write_json(stage / "receipt.json", receipt)
            return {"status": "partial", "promoted": False, "stage": str(stage), "receipt": str(stage / "receipt.json"), **result}
        receipt["status"] = "validating"
        write_json(stage / "receipt.json", receipt)
        check = process([config.node, str(VALIDATOR), "--directory", str(stage / "catalog")],
                        stage / "logs/validation.log", config.timeout_seconds)
        receipt["validation"] = {"status": "FAIL", "process": check}
        if check["exitCode"] != 0:
            raise PipelineError("Independent validation failed; see logs/validation.log")
        validation = json.loads((stage / "logs/validation.log").read_text())
        if validation.get("status") != "PASS":
            raise PipelineError("Independent validator did not return PASS")
        write_json(stage / "validation.json", validation)
        assert_sources(context)
        assert_parent(context, parent_fd)
        if inventory(stage / "catalog") != receipt["outputs"]["catalog"] or validate_editable(stage, context) != receipt["outputs"]["editable"]:
            raise PipelineError("Staged outputs changed during validation")
        receipt["validation"].update(status="PASS", report={"path": "validation.json", **identity(stage / "validation.json")})
        receipt["status"] = "validated"
        receipt["finishedAt"] = utc_now()
        write_json(stage / "receipt.json", receipt)
        rename_noreplace(parent_fd, stage_name, destination.name)
        return {"status": "published", "promoted": True, "destination": str(destination),
                "receipt": str(destination / "receipt.json"), **result}
    except (Exception, KeyboardInterrupt) as error:
        if receipt is not None:
            # A signal can arrive immediately after renameat2 committed. Identify
            # our exact directory by inode instead of falsely reporting no publish.
            try:
                published = os.stat(destination.name, dir_fd=parent_fd, follow_symlinks=False)
                staged = os.fstat(stage_fd)
                committed = (published.st_dev, published.st_ino) == (staged.st_dev, staged.st_ino)
            except OSError:
                committed = False
            if committed:
                return {"status": "published", "promoted": True, "destination": str(destination),
                        "receipt": str(destination / "receipt.json"), "kind": "complete",
                        "publicationDiagnostic": "An interruption was observed after the atomic publication committed: " + type(error).__name__}
            receipt["status"] = "failed"
            receipt["finishedAt"] = utc_now()
            receipt["failure"] = {"type": type(error).__name__, "message": str(error)}
            # The directory descriptor survives a parent rename. Never follow a
            # replacement path when retaining failure diagnostics.
            anchored = Path("/proc/self/fd") / str(stage_fd)
            retained_path = Path(os.readlink(anchored))
            try:
                receipt["retainedOutputs"] = inventory(anchored / "catalog")
            except (OSError, PipelineError) as inventory_error:
                receipt["retainedOutputsError"] = str(inventory_error)
            try:
                write_json(anchored / "receipt.json", receipt)
            except OSError as diagnostic_error:
                raise PipelineError(f"{error}; diagnostic write failed: {diagnostic_error}; stage {stage}") from error
            raise PipelineError(f"{error}; retained receipt: {retained_path / 'receipt.json'}") from error
        raise
    finally:
        if stage_fd is not None:
            os.close(stage_fd)
        os.close(parent_fd)


def main():
    def interrupted(signum, _frame):
        raise PipelineError("Interrupted by signal " + str(signum))

    signal.signal(signal.SIGTERM, interrupted)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="New versioned bundle outside the checkout; its parent must exist")
    parser.add_argument("--save-blend", help="Optional editable child inside the bundle, e.g. editable (never a separate external destination)")
    parser.add_argument("--asset", action="append", default=[], help="Exact source ID; subsets remain in staging and are never published")
    parser.add_argument("--render", action="store_true")
    parser.add_argument("--render-views", default="hero")
    parser.add_argument("--extra-views-assets", default="")
    parser.add_argument("--width", type=int, default=512)
    parser.add_argument("--samples", type=int, default=16)
    parser.add_argument("--threads", type=int, default=6)
    parser.add_argument("--blender", default="blender")
    parser.add_argument("--node", default="node")
    parser.add_argument("--timeout-seconds", type=int, default=1800)
    args = vars(parser.parse_args())
    args["assets"] = tuple(args.pop("asset"))
    try:
        print(json.dumps(run_build(Config(**args)), indent=2))
    except (Exception, KeyboardInterrupt) as error:
        print(json.dumps({"status": "failed", "promoted": False, "error": str(error)}, indent=2), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

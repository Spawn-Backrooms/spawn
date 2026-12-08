#!/usr/bin/env python3
"""Run real Blender success/failure/partial/corruption qualification externally."""
from __future__ import annotations

import argparse
from dataclasses import replace
import hashlib
import json
import os
from pathlib import Path
import time
from unittest.mock import patch

import run_catalog as pipeline


ATTEMPT_NAMES = ("complete", "exporter-failure", "partial-after-complete", "validation-failure")


def preflight_qualification(output_parent: Path, report: Path):
    """Refuse occupied or overlapping evidence destinations before any build."""
    repo = Path(pipeline.git("rev-parse", "--show-toplevel")).resolve()
    parent = Path(output_parent).expanduser().resolve()
    requested_report = Path(report).expanduser().absolute()
    report_path = requested_report.resolve()
    if not parent.is_dir() or pipeline.overlaps(parent, repo):
        raise pipeline.PipelineError("output-parent must exist outside the checkout")
    if report_path.parent != parent or pipeline.overlaps(report_path, repo):
        raise pipeline.PipelineError("report must be a direct child of the external output-parent")
    if report_path.name in ATTEMPT_NAMES:
        raise pipeline.PipelineError("report overlaps a reserved qualification destination")
    if os.path.lexists(requested_report) or os.path.lexists(report_path):
        raise pipeline.PipelineError("report must be new, including resolved and dangling symlinks")
    temporary = report_path.with_name(report_path.name + ".tmp")
    if os.path.lexists(temporary):
        raise pipeline.PipelineError("report temporary path is occupied")
    for name in ATTEMPT_NAMES:
        if os.path.lexists(parent / name):
            raise pipeline.PipelineError("qualification destination is occupied: " + name)
    return parent, report_path


def tree_digest(path):
    items = pipeline.inventory(path)
    digest = hashlib.sha256(json.dumps(items, sort_keys=True).encode()).hexdigest()
    return {"files": len(items), "bytes": sum(i["bytes"] for i in items), "sha256": digest}


def retained_attempt(parent, before):
    stages = set(parent.glob(".catalog-stage-*")) - before
    if len(stages) != 1:
        raise AssertionError("Expected exactly one retained attempt")
    stage = stages.pop()
    return stage, json.loads((stage / "receipt.json").read_text())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-parent", type=Path, required=True,
                        help="An existing external directory; all named outputs must be new")
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    try:
        parent, report_path = preflight_qualification(args.output_parent, args.report)
    except pipeline.PipelineError as error:
        parser.error(str(error))
    report = {"format": "spawn-catalog-pipeline-qualification/v1", "status": "RUNNING",
              "startedAt": pipeline.utc_now(), "sourceCommit": pipeline.git("rev-parse", "HEAD"),
              "qualificationSources": [{"path": p.relative_to(pipeline.PACKAGE).as_posix(), **pipeline.identity(p)}
                                       for p in (Path(__file__).resolve(), pipeline.HERE / "export_failure_probe.py")],
              "cases": []}
    started = time.monotonic()

    def record(case):
        report["cases"].append(case)
        pipeline.write_json(report_path, report)
        print(json.dumps({"case": case["case"], "status": case["status"]}), flush=True)

    def unchanged(before):
        after = tree_digest(parent / "complete")
        if after != before:
            raise AssertionError("Prior successful delivery changed")
        return after

    config = pipeline.Config(out=parent / "complete", save_blend="editable")
    try:
        result = pipeline.run_build(config)
        assert result["status"] == "published" and result["candidates"] == 40 and result["lodFiles"] == 120
        prior = tree_digest(config.out)
        validation = json.loads((config.out / "validation.json").read_text())
        record({"case": "complete-real-build", "status": "PASS", "result": result,
                "priorDelivery": prior, "reproduction": {
                    "modelsCompared": validation["reproduction"]["models"]["compared"],
                    "modelsByteIdentical": validation["reproduction"]["models"]["byteIdentical"],
                    "differentModels": validation["reproduction"]["models"]["different"],
                    "manifestByteIdentical": validation["reproduction"]["manifest"]["byteIdentical"],
                    "proofsCompared": validation["reproduction"]["proofs"]["compared"],
                    "editableCompared": 0}})

        # The unchanged recipes execute in Blender. Only their export function is
        # faulted, in process, after the first completed GLB; the command is logged.
        before = set(parent.glob(".catalog-stage-*"))
        original_command = pipeline.generator_command

        def failure_command(*values):
            command = original_command(*values)
            command[command.index("--python") + 1] = str(pipeline.HERE / "export_failure_probe.py")
            return command

        failure_config = replace(config, out=parent / "exporter-failure", save_blend=None,
                                 assets=("PORT_IN_ReceiptAirlock",))
        with patch.object(pipeline, "generator_command", failure_command):
            try:
                pipeline.run_build(failure_config)
                raise AssertionError("The deliberate exporter failure unexpectedly succeeded")
            except pipeline.PipelineError as error:
                failure = str(error)
        stage, receipt = retained_attempt(parent, before)
        actual_glbs = list((stage / "catalog").glob("**/*.glb"))
        assert len(actual_glbs) == 1 and actual_glbs[0].stat().st_size > 28
        assert not failure_config.out.exists() and not (stage / "catalog/catalog.json").exists()
        assert receipt["status"] == "failed" and receipt["generation"]["exitCode"] != 0
        record({"case": "real-exporter-failure-after-output", "status": "PASS", "receipt": str(stage / "receipt.json"),
                "fault": "Qualification-only driver raises on the second exporter invocation; retained generator bytes are unchanged.",
                "actualGLBsBeforeFailure": len(actual_glbs), "error": failure,
                "priorDeliveryAfter": unchanged(prior)})

        partial_config = replace(config, out=parent / "partial-after-complete", assets=("PORT_IN_ReceiptAirlock",))
        partial = pipeline.run_build(partial_config)
        stage = Path(partial["stage"])
        assert partial["status"] == "partial" and not partial["promoted"] and not partial_config.out.exists()
        assert (stage / "catalog/catalog.partial.json").exists() and not (stage / "catalog/catalog.json").exists()
        assert partial["candidates"] == 1 and partial["lodFiles"] == 3
        record({"case": "real-partial-after-complete", "status": "PASS", "result": partial,
                "priorDeliveryAfter": unchanged(prior)})

        # A second full actual export is corrupted before independent validation.
        # No copied baseline, mocked validator, or process-exit-only pass is used.
        before = set(parent.glob(".catalog-stage-*"))
        original_process = pipeline.process
        corruption = {}

        def corrupt_after_export(command, log_path, timeout):
            outcome = original_process(command, log_path, timeout)
            if log_path.name == "generator.log" and outcome["exitCode"] == 0:
                stage = log_path.parent.parent
                model = sorted((stage / "catalog").glob("**/*.glb"))[0]
                data = bytearray(model.read_bytes())
                before_hash = pipeline.identity(model)
                data[-1] ^= 1
                model.write_bytes(data)
                corruption.update(path=model.relative_to(stage).as_posix(), before=before_hash, after=pipeline.identity(model))
            return outcome

        validation_config = replace(config, out=parent / "validation-failure", save_blend=None)
        with patch.object(pipeline, "process", corrupt_after_export):
            try:
                pipeline.run_build(validation_config)
                raise AssertionError("Corruption unexpectedly passed independent validation")
            except pipeline.PipelineError as error:
                failure = str(error)
        stage, receipt = retained_attempt(parent, before)
        assert corruption and not validation_config.out.exists()
        assert receipt["generation"]["exitCode"] == 0 and receipt["validation"]["process"]["exitCode"] != 0
        diagnostic = json.loads((stage / "logs/validation.log").read_text())
        assert diagnostic["status"] == "FAIL" and diagnostic["code"] == "DELIVERY_DIGEST"
        record({"case": "real-export-corrupt-payload-prevents-promotion", "status": "PASS",
                "receipt": str(stage / "receipt.json"), "corruption": corruption, "validatorDiagnostic": diagnostic,
                "error": failure, "priorDeliveryAfter": unchanged(prior)})
        report["status"] = "PASS"
    except BaseException as error:
        report["status"] = "FAIL"
        report["error"] = {"type": type(error).__name__, "message": str(error)}
        raise
    finally:
        report["finishedAt"] = pipeline.utc_now()
        report["seconds"] = round(time.monotonic() - started, 3)
        pipeline.write_json(report_path, report)
    print(json.dumps({"status": report["status"], "report": str(report_path)}, indent=2))


if __name__ == "__main__":
    main()

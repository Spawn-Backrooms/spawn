"""Boundary and failure-recovery tests; synthetic exports are never geometry evidence."""

from __future__ import annotations

import copy
import errno
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import signal
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock


HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("observatory_catalog_pipeline_tests", HERE / "run_catalog.py")
pipeline = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = pipeline
SPEC.loader.exec_module(pipeline)
BASELINE = json.loads(pipeline.BASELINE.read_text())
QUALIFICATION_SPEC = importlib.util.spec_from_file_location("observatory_qualification_tests", HERE / "qualify_pipeline.py")
qualification = importlib.util.module_from_spec(QUALIFICATION_SPEC)
with mock.patch.dict(sys.modules, {"run_catalog": pipeline}):
    QUALIFICATION_SPEC.loader.exec_module(qualification)


def tree_bytes(directory):
    return {p.relative_to(directory).as_posix(): p.read_bytes()
            for p in directory.rglob("*") if p.is_file()}


class PipelineCase(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="observatory-pipeline-test-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.out = self.root / "delivery-v2"

    def config(self, **changes):
        return pipeline.Config(out=changes.pop("out", self.out), **changes)

    def refused(self, **changes):
        with self.assertRaises(pipeline.PipelineError):
            pipeline.preflight(self.config(**changes))


class DestinationTests(PipelineCase):
    def test_occupied_directory_and_file_are_refused_without_changes(self):
        self.out.mkdir()
        self.refused()
        self.assertEqual(list(self.out.iterdir()), [])
        self.out.rmdir()
        self.out.write_bytes(b"previous delivery")
        self.refused()
        self.assertEqual(self.out.read_bytes(), b"previous delivery")

    def test_live_and_dangling_destination_symlinks_are_occupied(self):
        target = self.root / "existing"
        target.mkdir()
        self.out.symlink_to(target, target_is_directory=True)
        self.refused()
        self.assertTrue(self.out.is_symlink())
        self.out.unlink()
        missing = self.root / "not-created"
        self.out.symlink_to(missing, target_is_directory=True)
        self.refused()
        self.assertTrue(self.out.is_symlink())
        self.assertFalse(missing.exists())

    def test_checkout_descendants_and_ancestors_are_protected(self):
        repo = Path(pipeline.git("rev-parse", "--show-toplevel")).resolve()
        for destination in [repo, repo / "never-generated-by-test", repo.parent, Path("/")]:
            with self.subTest(destination=str(destination)):
                self.refused(out=destination)
        self.assertFalse((repo / "never-generated-by-test").exists())

    def test_symlink_into_protected_checkout_is_refused(self):
        link = self.root / "source-link"
        link.symlink_to(pipeline.PACKAGE, target_is_directory=True)
        target = link / "never-generated-by-test"
        self.refused(out=target)
        self.assertFalse(target.exists())
        self.assertTrue(link.is_symlink())

    def test_safe_external_parent_symlink_is_resolved(self):
        parent = self.root / "actual-parent"
        parent.mkdir()
        link = self.root / "parent-link"
        link.symlink_to(parent, target_is_directory=True)
        context = pipeline.preflight(self.config(out=link / "v1"))
        self.assertEqual(context["destination"], parent / "v1")
        self.assertEqual(list(parent.iterdir()), [])

    def test_nonexistent_parent_is_not_created(self):
        parent = self.root / "missing-parent"
        self.refused(out=parent / "v1")
        self.assertFalse(parent.exists())

    def test_editable_reserved_paths_and_ancestor_overlap_are_refused(self):
        for destination in [".", "catalog", "catalog/nested", "logs", "logs/nested",
                            "receipt.json", "receipt.json/nested", "validation.json",
                            "validation.json/nested", "receipt.json.tmp",
                            "receipt.json.tmp/nested", "validation.json.tmp",
                            "validation.json.tmp/nested"]:
            with self.subTest(destination=destination):
                self.refused(save_blend=destination)
        self.assertFalse(self.out.exists())

    def test_editable_external_and_protected_destinations_are_refused(self):
        link = self.root / "immutable-link"
        link.symlink_to(pipeline.PACKAGE / "production-pack/v2.0/source", target_is_directory=True)
        for destination in ["../elsewhere", str(self.root / "separate-editable"),
                            str(pipeline.PACKAGE / "authoring/catalog_work"),
                            str(link / "new-editable"), str(pipeline.PACKAGE.parent)]:
            with self.subTest(destination=destination):
                self.refused(save_blend=destination)
        self.assertFalse(self.out.exists())
        self.assertFalse((link / "new-editable").exists())

    def test_relative_and_absolute_editable_children_are_accepted(self):
        for destination in ["editable", "source/editable", str(self.out / "editable")]:
            with self.subTest(destination=destination):
                context = pipeline.preflight(self.config(save_blend=destination))
                expected = Path(destination) if not Path(destination).is_absolute() else Path("editable")
                self.assertEqual(context["editable"], expected)
        self.assertFalse(self.out.exists())

    def test_unknown_or_duplicate_ids_fail_before_staging(self):
        known = BASELINE["assets"][0]["sourceAssetId"]
        for assets in [("missing-source-identity",), (known, known)]:
            with self.subTest(assets=assets):
                self.refused(assets=assets)
        self.assertEqual(list(self.root.iterdir()), [])

    def test_invalid_generator_settings_fail_before_staging(self):
        for options in [{"width": 127}, {"samples": 0}, {"threads": 33},
                        {"render_views": "hero,hero"}, {"render_views": "unknown"},
                        {"timeout_seconds": 0}]:
            with self.subTest(options=options):
                self.refused(**options)
        self.assertEqual(list(self.root.iterdir()), [])


class AtomicPublicationTests(PipelineCase):
    def test_new_directory_moves_as_one_bundle(self):
        stage = self.root / ".stage"
        (stage / "catalog").mkdir(parents=True)
        (stage / "catalog/catalog.json").write_bytes(b"validated manifest")
        (stage / "receipt.json").write_bytes(b"receipt")
        before = tree_bytes(stage)
        fd = os.open(self.root, os.O_RDONLY | os.O_DIRECTORY)
        try:
            pipeline.rename_noreplace(fd, stage.name, self.out.name)
        finally:
            os.close(fd)
        self.assertFalse(stage.exists())
        self.assertEqual(tree_bytes(self.out), before)

    def test_empty_destination_created_after_preflight_is_not_replaced(self):
        context = pipeline.preflight(self.config())
        stage = self.root / ".stage"
        stage.mkdir()
        (stage / "manifest").write_bytes(b"new candidate")
        self.out.mkdir()  # A competing writer wins after the occupancy check.
        fd = os.open(context["destination"].parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            with self.assertRaises(OSError) as raised:
                pipeline.rename_noreplace(fd, stage.name, self.out.name)
        finally:
            os.close(fd)
        self.assertEqual(raised.exception.errno, errno.EEXIST)
        self.assertEqual(list(self.out.iterdir()), [])
        self.assertEqual((stage / "manifest").read_bytes(), b"new candidate")

    def test_symlink_parent_retargeting_is_detected(self):
        first, second = self.root / "first", self.root / "second"
        first.mkdir()
        second.mkdir()
        link = self.root / "alias"
        link.symlink_to(first, target_is_directory=True)
        context = pipeline.preflight(self.config(out=link / "v1"))
        fd = os.open(first, os.O_RDONLY | os.O_DIRECTORY)
        try:
            link.unlink()
            link.symlink_to(second, target_is_directory=True)
            with self.assertRaises(pipeline.PipelineError):
                pipeline.assert_parent(context, fd)
        finally:
            os.close(fd)
        self.assertEqual(list(first.iterdir()), [])
        self.assertEqual(list(second.iterdir()), [])


class SourcePinTests(PipelineCase):
    def test_changed_recipe_copy_is_rejected_against_retained_pins(self):
        package = self.root / "source-copy"
        for pin in BASELINE["sourcePins"]:
            target = package / pin["path"]
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(pipeline.PACKAGE / pin["path"], target)
        baseline = package / "baseline.json"
        baseline.write_text(json.dumps(BASELINE))
        with mock.patch.object(pipeline, "PACKAGE", package), mock.patch.object(pipeline, "BASELINE", baseline):
            self.assertEqual(pipeline.source_pins(), BASELINE["sourcePins"])
            recipe = package / "authoring/catalog_work/build_catalog.py"
            recipe.write_bytes(recipe.read_bytes() + b"\n# deliberately changed test copy\n")
            with self.assertRaisesRegex(pipeline.PipelineError, "pin changed"):
                pipeline.source_pins()


class QualificationPreflightTests(PipelineCase):
    def guard(self, parent=None, report=None):
        return qualification.preflight_qualification(parent or self.root, report or self.root / "qualification.json")

    def test_new_direct_child_report_accepts_external_parent_symlink(self):
        parent = self.root / "actual-parent"
        parent.mkdir()
        alias = self.root / "parent-link"
        alias.symlink_to(parent, target_is_directory=True)
        self.assertEqual(self.guard(alias, alias / "qa.json"), (parent, parent / "qa.json"))
        self.assertEqual(list(parent.iterdir()), [])

    def test_full_checkout_and_report_inside_future_delivery_are_refused(self):
        repo = Path(pipeline.git("rev-parse", "--show-toplevel")).resolve()
        for parent, report in [(repo / "examples", repo / "examples/new-qa.json"),
                               (self.root, self.root / "complete/new-qa.json"),
                               (self.root, repo / "new-qa.json"),
                               (self.root, self.root / "missing-parent/new-qa.json")]:
            with self.subTest(parent=str(parent), report=str(report)):
                with self.assertRaises(pipeline.PipelineError):
                    self.guard(parent, report)
        self.assertEqual(list(self.root.iterdir()), [])

    def test_occupied_regular_live_and_dangling_report_paths_are_refused(self):
        report = self.root / "qa.json"
        report.write_bytes(b"prior report")
        with self.assertRaises(pipeline.PipelineError):
            self.guard(report=report)
        self.assertEqual(report.read_bytes(), b"prior report")
        report.unlink()
        for target in [self.root / "existing.json", self.root / "absent.json"]:
            if target.name == "existing.json":
                target.write_bytes(b"retained target")
            report.symlink_to(target)
            with self.assertRaises(pipeline.PipelineError):
                self.guard(report=report)
            self.assertTrue(report.is_symlink())
            report.unlink()
        self.assertFalse((self.root / "absent.json").exists())

    def test_any_prior_named_attempt_is_refused_before_full_build(self):
        for name in qualification.ATTEMPT_NAMES:
            path = self.root / name
            path.mkdir()
            with self.subTest(name=name, kind="directory"):
                with self.assertRaises(pipeline.PipelineError):
                    self.guard()
                self.assertEqual(list(path.iterdir()), [])
            path.rmdir()
            path.symlink_to(self.root / "absent", target_is_directory=True)
            with self.subTest(name=name, kind="dangling-symlink"):
                with self.assertRaises(pipeline.PipelineError):
                    self.guard()
                self.assertTrue(path.is_symlink())
            path.unlink()

    def test_report_cannot_claim_named_attempt_or_occupied_temporary_path(self):
        for name in qualification.ATTEMPT_NAMES:
            with self.subTest(name=name):
                with self.assertRaises(pipeline.PipelineError):
                    self.guard(report=self.root / name)
        temporary = self.root / "qualification.json.tmp"
        temporary.write_bytes(b"prior temporary report")
        with self.assertRaises(pipeline.PipelineError):
            self.guard()
        self.assertEqual(temporary.read_bytes(), b"prior temporary report")

    def test_missing_parent_is_refused_without_creating_it(self):
        parent = self.root / "missing"
        with self.assertRaises(pipeline.PipelineError):
            self.guard(parent, parent / "qa.json")
        self.assertFalse(parent.exists())

    def test_cli_checks_all_attempt_destinations_before_running_blender(self):
        (self.root / "partial-after-complete").mkdir()
        argv = ["qualify_pipeline.py", "--output-parent", str(self.root),
                "--report", str(self.root / "qualification.json")]
        with mock.patch.object(sys, "argv", argv), mock.patch.object(sys, "stderr", io.StringIO()), \
                mock.patch.object(pipeline, "run_build") as build:
            with self.assertRaises(SystemExit) as raised:
                qualification.main()
        self.assertEqual(raised.exception.code, 2)
        build.assert_not_called()
        self.assertFalse((self.root / "qualification.json").exists())


class ProcessTests(PipelineCase):
    CHILD = (
        "import json,os,subprocess,sys,time; "
        "worker=subprocess.Popen([sys.executable,'-c','import time; time.sleep(30)']); "
        "print(json.dumps({'pid':os.getpid(),'group':os.getpgrp(),'worker':worker.pid}),flush=True); "
        "time.sleep(30)"
    )

    def assert_group_stopped(self, log):
        identities = json.loads(log.read_text().splitlines()[0])

        def running(pid):
            try:
                # A terminated orphan may briefly remain a zombie until reaped.
                state = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0]
                return state not in {"Z", "X"}
            except FileNotFoundError:
                return False

        deadline = time.monotonic() + 0.5
        while any(running(identities[key]) for key in ("pid", "worker")) and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertFalse(running(identities["pid"]), "Exporter process survived cleanup")
        self.assertFalse(running(identities["worker"]), "Exporter descendant survived group cleanup")

    def test_real_timeout_terminates_process_group_and_retains_log(self):
        log = self.root / "timeout.log"
        result = pipeline.process([sys.executable, "-u", "-c", self.CHILD], log, 0.3)
        self.assertIsNone(result["exitCode"])
        self.assertIn("process timeout; child group terminated", log.read_text())
        self.assertEqual(result["sha256"], pipeline.identity(log)["sha256"])
        self.assert_group_stopped(log)

    def test_timeout_kills_descendant_that_ignores_term_after_leader_exits(self):
        worker = "import signal,time; signal.signal(signal.SIGTERM,signal.SIG_IGN); print('ready',flush=True); time.sleep(30)"
        child = (
            "import json,os,subprocess,sys,time; "
            f"worker=subprocess.Popen([sys.executable,'-u','-c',{worker!r}],stdout=subprocess.PIPE,text=True); "
            "worker.stdout.readline(); "
            "print(json.dumps({'pid':os.getpid(),'group':os.getpgrp(),'worker':worker.pid}),flush=True); "
            "time.sleep(30)"
        )
        log = self.root / "ignore-term.log"
        try:
            result = pipeline.process([sys.executable, "-u", "-c", child], log, 0.3)
            self.assertIsNone(result["exitCode"])
            self.assert_group_stopped(log)
        finally:
            # Also clean up if an older implementation fails this regression.
            if log.exists() and log.read_text().splitlines():
                group = json.loads(log.read_text().splitlines()[0])["group"]
                try:
                    os.killpg(group, signal.SIGKILL)
                except ProcessLookupError:
                    pass

    def test_controlled_interrupt_terminates_process_group_and_retains_log(self):
        log = self.root / "interrupt.log"
        timer = threading.Timer(0.3, lambda: os.kill(os.getpid(), signal.SIGINT))
        timer.start()
        try:
            with self.assertRaises(KeyboardInterrupt):
                pipeline.process([sys.executable, "-u", "-c", self.CHILD], log, 1)
        finally:
            timer.cancel()
            timer.join()
        self.assertIn("interrupted; child group terminated", log.read_text())
        self.assert_group_stopped(log)


class RecoveryTests(PipelineCase):
    """Mock external processes only; all directory/receipt/publication I/O is real."""

    def setUp(self):
        super().setUp()
        self.old = self.root / "previous-valid-delivery"
        (self.old / "catalog").mkdir(parents=True)
        (self.old / "catalog/catalog.json").write_bytes(b"synthetic prior complete manifest")
        (self.old / "catalog/model.glb").write_bytes(b"synthetic prior model bytes")
        self.prior = tree_bytes(self.old)

    def synthetic_process(self, config, behavior="success"):
        def execute(command, log_path, timeout):
            stage = log_path.parent.parent
            code = 0
            if log_path.name == "generator.log":
                catalog = stage / "catalog"
                catalog.mkdir()
                manifest = copy.deepcopy(BASELINE)
                if config.assets:
                    manifest["assets"] = [a for a in manifest["assets"] if a["sourceAssetId"] in config.assets]
                manifest["completeSourceCohort"] = len(manifest["assets"]) == 40
                for asset in manifest["assets"]:
                    for lod in asset["lods"]:
                        output = catalog / lod["path"]
                        output.parent.mkdir(exist_ok=True)
                        output.write_bytes(b"SYNTHETIC TEST PAYLOAD: not qualified geometry")
                if behavior != "missing-manifest":
                    name = "catalog.json" if manifest["completeSourceCohort"] else "catalog.partial.json"
                    (catalog / name).write_text(json.dumps(manifest))
                if behavior == "export-failure":
                    code = 1
                if behavior == "symlink-output":
                    (catalog / "unregistered-link").symlink_to(self.old / "catalog/model.glb")
                log_path.write_text("Synthetic exporter exercised, not Blender evidence.\n")
            else:
                if behavior == "validation-failure":
                    code = 1
                log_path.write_text(json.dumps({"status": "PASS" if code == 0 else "FAIL",
                                               "scope": "synthetic orchestration test only"}))
                if behavior == "mutate-during-validation":
                    next((stage / "catalog").rglob("*.glb")).write_bytes(b"changed after validation began")
                if behavior == "occupied-after-validation":
                    self.out.mkdir()
            return {"command": command, "exitCode": code, "seconds": 0,
                    "log": "logs/" + log_path.name, **pipeline.identity(log_path)}
        return execute

    def execute(self, config=None, behavior="success"):
        config = config or self.config()
        versions = lambda command: {"executable": command,
                                    "version": "Blender 4.3.2" if command == config.blender else "v24.22.3"}
        with mock.patch.object(pipeline, "tool_version", side_effect=versions), \
                mock.patch.object(pipeline, "process", side_effect=self.synthetic_process(config, behavior)):
            return pipeline.run_build(config)

    def failed_receipt(self):
        stages = list(self.root.glob(".catalog-stage-*"))
        self.assertEqual(len(stages), 1)
        receipt = json.loads((stages[0] / "receipt.json").read_text())
        self.assertEqual(receipt["status"], "failed")
        self.assertTrue(receipt["failure"]["message"])
        self.assertEqual(tree_bytes(self.old), self.prior)
        return stages[0], receipt

    def test_complete_validated_bundle_is_published_without_changing_prior(self):
        result = self.execute()
        self.assertEqual(result["status"], "published")
        self.assertTrue(result["promoted"])
        self.assertEqual((result["candidates"], result["lodFiles"]), (40, 120))
        receipt = json.loads((self.out / "receipt.json").read_text())
        self.assertEqual(receipt["validation"]["status"], "PASS")
        self.assertFalse(list(self.root.glob(".catalog-stage-*")))
        self.assertEqual(tree_bytes(self.old), self.prior)

    def test_partial_after_full_delivery_retains_fresh_unpromoted_manifest(self):
        full = self.execute()
        full_bytes = tree_bytes(Path(full["destination"]))
        config = self.config(out=self.root / "partial-v3", assets=(BASELINE["assets"][0]["sourceAssetId"],))
        result = self.execute(config)
        stage = Path(result["stage"])
        self.assertEqual(result["status"], "partial")
        self.assertFalse(result["promoted"])
        self.assertEqual((result["candidates"], result["lodFiles"]), (1, 3))
        self.assertTrue((stage / "catalog/catalog.partial.json").is_file())
        self.assertFalse((stage / "catalog/catalog.json").exists())
        self.assertFalse(config.out.exists())
        self.assertEqual(json.loads((stage / "receipt.json").read_text())["validation"]["status"], "NOT_RUN")
        self.assertEqual(tree_bytes(Path(full["destination"])), full_bytes)
        self.assertEqual(tree_bytes(self.old), self.prior)

    def test_export_failure_after_output_retains_diagnostics_and_prior(self):
        with self.assertRaises(pipeline.PipelineError):
            self.execute(behavior="export-failure")
        stage, receipt = self.failed_receipt()
        self.assertTrue(list((stage / "catalog").rglob("*.glb")))
        self.assertEqual(receipt["generation"]["exitCode"], 1)
        self.assertEqual(receipt["validation"]["status"], "NOT_RUN")
        self.assertFalse(self.out.exists())

    def test_zero_exit_without_manifest_cannot_publish(self):
        with self.assertRaises(pipeline.PipelineError):
            self.execute(behavior="missing-manifest")
        self.failed_receipt()
        self.assertFalse(self.out.exists())

    def test_validation_failure_cannot_publish(self):
        with self.assertRaises(pipeline.PipelineError):
            self.execute(behavior="validation-failure")
        stage, receipt = self.failed_receipt()
        self.assertEqual(receipt["validation"]["status"], "FAIL")
        self.assertEqual(receipt["validation"]["process"]["exitCode"], 1)
        self.assertIn("FAIL", (stage / "logs/validation.log").read_text())
        self.assertFalse(self.out.exists())

    def test_validator_dependency_identity_drift_prevents_publication(self):
        initial = pipeline.validation_inputs()
        changed = copy.deepcopy(initial)
        dependency = next(item for item in changed if item["path"] == "scripts/check-catalog-assets.mjs")
        dependency["sha256"] = "0" * 64
        with mock.patch.object(pipeline, "validation_inputs", side_effect=[initial, changed]):
            with self.assertRaisesRegex(pipeline.PipelineError, "validation inputs changed"):
                self.execute()
        _, receipt = self.failed_receipt()
        self.assertEqual(receipt["validation"]["status"], "NOT_RUN")
        self.assertFalse(self.out.exists())

    def test_rejected_output_symlink_still_retains_failed_receipt(self):
        with self.assertRaises(pipeline.PipelineError):
            self.execute(behavior="symlink-output")
        stage, receipt = self.failed_receipt()
        self.assertTrue((stage / "catalog/unregistered-link").is_symlink())
        self.assertIn("Nonregular", receipt["failure"]["message"])
        self.assertFalse(self.out.exists())

    def test_output_mutation_during_validation_prevents_publication(self):
        with self.assertRaisesRegex(pipeline.PipelineError, "changed during validation"):
            self.execute(behavior="mutate-during-validation")
        self.failed_receipt()
        self.assertFalse(self.out.exists())

    def test_publication_race_retains_stage_and_preserves_empty_winner(self):
        with self.assertRaises(pipeline.PipelineError):
            self.execute(behavior="occupied-after-validation")
        self.failed_receipt()
        self.assertEqual(list(self.out.iterdir()), [])

    def test_interrupt_after_atomic_rename_reports_published_delivery(self):
        rename = pipeline.rename_noreplace

        def commit_then_interrupt(*args):
            rename(*args)
            raise KeyboardInterrupt("synthetic interruption after the atomic commit")

        with mock.patch.object(pipeline, "rename_noreplace", side_effect=commit_then_interrupt):
            result = self.execute()
        self.assertEqual(result["status"], "published")
        self.assertTrue(result["promoted"])
        self.assertIn("KeyboardInterrupt", result["publicationDiagnostic"])
        self.assertTrue((self.out / "catalog/catalog.json").is_file())
        receipt = json.loads((self.out / "receipt.json").read_text())
        self.assertEqual(receipt["status"], "validated")
        self.assertEqual(receipt["validation"]["status"], "PASS")
        self.assertFalse(list(self.root.glob(".catalog-stage-*")))
        self.assertEqual(tree_bytes(self.old), self.prior)

    def test_renamed_parent_retains_failure_in_original_stage_only(self):
        parent, moved = self.root / "delivery-parent", self.root / "renamed-parent"
        parent.mkdir()
        self.out = parent / "v2"
        config = self.config()
        synthetic = self.synthetic_process(config)

        def generate_then_move_parent(command, log_path, timeout):
            result = synthetic(command, log_path, timeout)
            if log_path.name == "generator.log":
                parent.rename(moved)
                parent.mkdir()  # A replacement must receive no diagnostics or outputs.
            return result

        versions = lambda command: {"executable": command,
                                    "version": "Blender 4.3.2" if command == config.blender else "v24.22.3"}
        with mock.patch.object(pipeline, "tool_version", side_effect=versions), \
                mock.patch.object(pipeline, "process", side_effect=generate_then_move_parent):
            with self.assertRaisesRegex(pipeline.PipelineError, "parent identity changed"):
                pipeline.run_build(config)
        stages = list(moved.glob(".catalog-stage-*"))
        self.assertEqual(len(stages), 1)
        receipt = json.loads((stages[0] / "receipt.json").read_text())
        self.assertEqual(receipt["status"], "failed")
        self.assertIn("parent identity changed", receipt["failure"]["message"])
        self.assertTrue(receipt["retainedOutputs"])
        self.assertEqual(list(parent.iterdir()), [])
        self.assertFalse((moved / "v2").exists())
        self.assertEqual(tree_bytes(self.old), self.prior)


if __name__ == "__main__":
    unittest.main()

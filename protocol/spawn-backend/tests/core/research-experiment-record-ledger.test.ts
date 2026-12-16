import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  researchExperimentRecord,
  type ResearchExperimentRecord,
} from "../../../src/api/researchExperimentSchemas";
import {
  hashResearchAssignmentManifest,
  hashResearchPreregistration,
  summarizeResearchExperiment,
  validateResearchExperimentRecord,
} from "../../src/core/research-experiment-record";

// Each case changes one fact of the released negative fixture (closed, synthetic,
// four terminal attempts, every resource category declared) and expects the
// validator's own typed refusal for that fact.

function fixture(): ResearchExperimentRecord {
  return researchExperimentRecord.parse(JSON.parse(readFileSync(
    new URL("../fixtures/research-experiment.negative.synthetic.v1.json", import.meta.url), "utf8",
  )));
}

/** Re-freeze after a roster change so the manifest and plan digests still match. */
function register(record: ResearchExperimentRecord): ResearchExperimentRecord {
  record.preregistration.assignment_manifest_sha256 = hashResearchAssignmentManifest(record);
  record.preregistration_sha256 = hashResearchPreregistration(record.preregistration);
  return record;
}

function refusal(record: ResearchExperimentRecord): string {
  try {
    validateResearchExperimentRecord(record);
  } catch (error) {
    return (error as Error).message;
  }
  return "accepted";
}

describe("research experiment resource accounting refusals", () => {
  it("accepts the unmodified fixture", () => {
    expect(refusal(fixture())).toBe("accepted");
  });

  it("requires a coverage declaration for every resource category", () => {
    const record = fixture();
    // The schema fixes the list at eight items, so a missing category arrives as a repeated one.
    const storage = record.resources.coverage.findIndex((item) => item.category === "storage");
    record.resources.coverage[storage] = { ...record.resources.coverage[storage], category: "generation" };
    expect(refusal(record)).toBe("RESEARCH_RESOURCE_COVERAGE");
  });

  it("refuses two entries with the same entry ID", () => {
    const record = fixture();
    record.resources.entries.push({ ...record.resources.entries[1], economic_fact_id: "fact-generation-1-retry" });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_RESOURCE_ENTRY");
  });

  it("refuses a cost bound to an attempt outside the ledger", () => {
    const record = fixture();
    record.resources.entries[1].attempt_id = "attempt-9";
    expect(refusal(record)).toBe("RESEARCH_RESOURCE_ATTEMPT");
  });

  it("refuses a usage unit listed twice in one entry instead of summing it twice", () => {
    const record = fixture();
    const entry = record.resources.entries[1];
    entry.usage = [...entry.usage, { ...entry.usage[0] }];
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_USAGE_UNIT");
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_USAGE_UNIT");
  });

  it("refuses resource entries in a category declared not applicable", () => {
    const record = fixture();
    record.resources.coverage.find((item) => item.category === "storage")!.status = "not_applicable";
    expect(refusal(record)).toBe("RESEARCH_RESOURCE_NOT_APPLICABLE");
  });

  it("refuses recorded coverage backed only by an entry recording neither usage nor an amount", () => {
    const record = fixture();
    record.resources.coverage.find((item) => item.category === "proof")!.status = "recorded";
    const hollowEntry = structuredClone(record.resources.entries[0]);
    hollowEntry.entry_id = "proof-hollow-entry";
    hollowEntry.economic_fact_id = "proof-hollow-fact";
    hollowEntry.attempt_id = null;
    hollowEntry.category = "proof";
    hollowEntry.scope = "experiment";
    hollowEntry.knowledge_artifact = null;
    hollowEntry.usage = [];
    hollowEntry.money = { kind: "unknown", reason: "Proof cost unresolved." };
    record.resources.entries.push(hollowEntry);
    expect(refusal(record)).toBe("RESEARCH_RECORDED_RESOURCE_MISSING");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_RECORDED_RESOURCE_MISSING");
  });

  it("accepts unknown money beside recorded usage with no complete total", () => {
    const record = fixture();
    record.resources.entries.find((entry) => entry.category === "storage")!.money =
      { kind: "unknown", reason: "Storage bill unresolved." };
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.unknown_money_entries).toBe(1);
    expect(summary.full_actual_external_micro_usd).toBeNull();
  });

  it("accepts an external cost entry with no usage rows because it records an amount", () => {
    const record = fixture();
    record.resources.entries.find((entry) => entry.category === "storage")!.usage = [];
    expect(refusal(record)).toBe("accepted");
    expect(summarizeResearchExperiment(record).full_actual_external_micro_usd).toBe("1002000");
  });

  it("accepts the hollow entry under honest unknown coverage", () => {
    const record = fixture();
    const storage = record.resources.entries.find((entry) => entry.category === "storage")!;
    storage.usage = [];
    storage.money = { kind: "unknown", reason: "Storage bill unresolved." };
    record.resources.coverage.find((item) => item.category === "storage")!.status = "unknown";
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.unknown_resource_categories).toEqual(["storage"]);
    expect(summary.full_actual_external_micro_usd).toBeNull();
  });

  it("refuses real provider evidence while generation cost is declared not applicable", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["real_provider"];
    record.resources.entries = record.resources.entries.filter((item) => item.category !== "generation");
    record.resources.coverage.find((item) => item.category === "generation")!.status = "not_applicable";
    expect(refusal(record)).toBe("RESEARCH_PROVIDER_COST_UNACCOUNTED");
  });

  it("refuses real provider evidence when every generation entry declares its money not applicable", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["real_provider"];
    for (const entry of record.resources.entries)
      if (entry.category === "generation")
        entry.money = { kind: "not_applicable", reason: "Provider cost declared not applicable." };
    expect(refusal(record)).toBe("RESEARCH_PROVIDER_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_PROVIDER_COST_UNACCOUNTED");
  });

  it("accepts real provider evidence with unresolved generation money and no complete total", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["real_provider"];
    for (const entry of record.resources.entries)
      if (entry.category === "generation")
        entry.money = { kind: "unknown", reason: "Provider bill unresolved." };
    expect(refusal(record)).toBe("accepted");
    expect(summarizeResearchExperiment(record).full_actual_external_micro_usd).toBeNull();
  });

  it("accepts not applicable generation money without real provider evidence", () => {
    const record = fixture();
    for (const entry of record.resources.entries)
      if (entry.category === "generation")
        entry.money = { kind: "not_applicable", reason: "Local generation; no external cost." };
    expect(refusal(record)).toBe("accepted");
  });
});

describe("research experiment attempt ledger refusals", () => {
  it("refuses a record dated before its registration", () => {
    const record = fixture();
    record.recorded_at = "2026-11-22T23:59:59.000Z";
    expect(refusal(record)).toBe("RESEARCH_RECORD_BEFORE_REGISTRATION");
  });

  it("refuses the same attempt ID twice in the ledger", () => {
    const record = fixture();
    record.attempts.push({ ...record.attempts[0] });
    expect(refusal(register(record))).toBe("RESEARCH_DUPLICATE_ATTEMPT");
  });

  it("refuses one attempt assigned to two assignments", () => {
    const record = fixture();
    record.assignments[1].attempt_ids = [...record.assignments[1].attempt_ids, "attempt-1"];
    expect(refusal(register(record))).toBe("RESEARCH_ATTEMPT_ASSIGNED_TWICE");
  });

  it("refuses a terminal attempt without timestamps", () => {
    const record = fixture();
    record.attempts[1].started_at = null;
    record.attempts[1].ended_at = null;
    expect(refusal(record)).toBe("RESEARCH_TERMINAL_TIMESTAMPS");
  });

  it("refuses a terminal attempt without evidence", () => {
    const record = fixture();
    record.attempts[1].evidence = [];
    expect(refusal(record)).toBe("RESEARCH_TERMINAL_EVIDENCE_MISSING");
  });

  it("refuses an attempt that started before registration", () => {
    const record = fixture();
    record.attempts[0].started_at = "2026-11-22T23:00:00.000Z";
    expect(refusal(record)).toBe("RESEARCH_ATTEMPT_OUTSIDE_REGISTRATION");
  });

  it("refuses an attempt that ended before it started or after the record", () => {
    const record = fixture();
    record.attempts[0].ended_at = "2026-11-23T00:59:00.000Z";
    expect(refusal(record)).toBe("RESEARCH_ATTEMPT_TIME_ORDER");
    record.attempts[0].ended_at = "2026-11-23T02:00:01.000Z";
    expect(refusal(record)).toBe("RESEARCH_ATTEMPT_TIME_ORDER");
  });
});

describe("research experiment confirmatory holdout simultaneous-contamination refusals", () => {
  // attempt-2 is declared contaminated on task-a and starts at the very
  // instant attempt-1 (same lineage) ends its included task-a run. The
  // record's millisecond time arithmetic cannot show the contamination
  // postdated the included measurement.
  function simultaneousContamination(): ResearchExperimentRecord {
    const record = fixture();
    const first = record.attempts.find((item) => item.attempt_id === "attempt-1")!;
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.task_id = "task-a";
    exposed.holdout_exposure = "contaminated";
    exposed.started_at = "2026-11-23T01:03:00.000Z";
    exposed.ended_at = "2026-11-23T01:04:00.000Z";
    first.started_at = "2026-11-23T01:02:00.000Z";
    first.ended_at = "2026-11-23T01:03:00.000Z";
    record.analyses[0].included_attempt_ids = ["attempt-1", "attempt-3", "attempt-4"];
    record.analyses[0].excluded_attempts = [
      { attempt_id: "attempt-2", reason: "Contaminated holdout exposure at the included attempt's end." },
    ];
    return register(record);
  }

  it("refuses confirmatory evidence when contamination begins at the instant the included attempt ended", () => {
    const record = simultaneousContamination();
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("refuses the same shape when the contaminated attempt ran an alias listing of the heldout content", () => {
    const record = simultaneousContamination();
    const taskA = record.preregistration.tasks.find((item) => item.task_id === "task-a")!;
    record.preregistration.tasks.push({ ...structuredClone(taskA), task_id: "task-a-repeat" });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.task_id = "task-a-repeat";
    register(record);
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses simultaneous contamination against a zero-duration included attempt", () => {
    const record = simultaneousContamination();
    const first = record.attempts.find((item) => item.attempt_id === "attempt-1")!;
    first.ended_at = "2026-11-23T01:02:00.000Z";
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.started_at = "2026-11-23T01:02:00.000Z";
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("refuses simultaneous contamination spelled without fractional seconds", () => {
    const record = simultaneousContamination();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.started_at = "2026-11-23T01:03:00Z";
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses contamination whose start differs only below millisecond precision", () => {
    const record = simultaneousContamination();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.started_at = "2026-11-23T01:03:00.0004Z";
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("refuses simultaneous contamination shared across assignments of one lineage", () => {
    const record = simultaneousContamination();
    record.preregistration.assignment.unit = "cohort";
    record.preregistration.assignment.analysis_unit = "cohort";
    record.assignments[0].attempt_ids = ["attempt-1"];
    record.assignments.push({
      assignment_id: "assignment-3",
      unit_id: "cohort-3",
      lineage_id: "lineage-1",
      condition_id: "retrieval",
      eligibility: "eligible",
      eligibility_reason: "Synthetic eligible cohort.",
      attempt_ids: ["attempt-2"],
    });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.assignment_id = "assignment-3";
    register(record);
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("accepts contamination whose recorded start strictly postdates the included attempt", () => {
    const record = simultaneousContamination();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.started_at = "2026-11-23T01:03:00.001Z";
    expect(refusal(record)).toBe("accepted");
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
  });

  it("accepts simultaneous contamination on different heldout content", () => {
    const record = simultaneousContamination();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.task_id = "task-b";
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts simultaneous contamination in another lineage", () => {
    const record = simultaneousContamination();
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.holdout_exposure = "unexposed";
    const other = record.attempts.find((item) => item.attempt_id === "attempt-4")!;
    other.task_id = "task-a";
    other.holdout_exposure = "contaminated";
    other.started_at = "2026-11-23T01:03:00.000Z";
    other.ended_at = "2026-11-23T01:04:00.000Z";
    // attempt-3 (lineage-2) measures task-b, so lineage-2's task-a
    // contamination taints no included attempt; attempt-1 runs task-a
    // in lineage-1, which the lineage-2 exposure never reached.
    record.attempts.find((item) => item.attempt_id === "attempt-3")!.task_id = "task-b";
    record.analyses[0].included_attempt_ids = ["attempt-1", "attempt-3"];
    record.analyses[0].excluded_attempts = [
      { attempt_id: "attempt-2", reason: "Missing outcome." },
      { attempt_id: "attempt-4", reason: "Contaminated holdout exposure at the included attempt's end." },
    ];
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts an unknown-exposure sibling starting at the included attempt's end", () => {
    const record = simultaneousContamination();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.holdout_exposure = "unknown";
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a contaminated sibling that provably never started", () => {
    const record = simultaneousContamination();
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.status = "not_started";
    exposed.started_at = null;
    exposed.ended_at = null;
    exposed.measurements = [
      { endpoint_id: "transfer-success", observation: { status: "missing", reason: "Attempt never started." } },
    ];
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts the cross-assignment shape without sharing interference", () => {
    const record = simultaneousContamination();
    record.preregistration.assignment.unit = "cohort";
    record.preregistration.assignment.analysis_unit = "cohort";
    record.preregistration.assignment.sharing_interference = false;
    record.assignments[0].attempt_ids = ["attempt-1"];
    record.assignments.push({
      assignment_id: "assignment-3",
      unit_id: "cohort-3",
      lineage_id: "lineage-1",
      condition_id: "retrieval",
      eligibility: "eligible",
      eligibility_reason: "Synthetic eligible cohort.",
      attempt_ids: ["attempt-2"],
    });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.assignment_id = "assignment-3";
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts the simultaneous-contamination shape in a pilot record", () => {
    const record = simultaneousContamination();
    record.preregistration.phase = "pilot";
    record.preregistration.sampling = {
      kind: "pilot",
      feasibility_rule: { ref: "feasibility-rule", sha256: "sha256:" + "66".repeat(32), version: "synthetic-v1" },
    };
    register(record);
    expect(refusal(record)).toBe("accepted");
  });
});

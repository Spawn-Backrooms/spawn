import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  researchExperimentRecord,
  researchPreregistration,
  type ResearchExperimentRecord,
} from "../../../src/api/researchExperimentSchemas";
import {
  hashResearchAssignmentManifest,
  hashResearchPreregistration,
  summarizeResearchExperiment,
  validateResearchExperimentRecord,
  validateResearchPreregistration,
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

describe("research experiment condition definition refusals", () => {
  /** List the control arm a second time and compare it against itself. */
  function selfComparison(record: ResearchExperimentRecord): ResearchExperimentRecord {
    const copy = structuredClone(record.preregistration.conditions[0]);
    copy.condition_id = "retrieval-copy";
    copy.description = "Retrieval arm run a second time under a fresh label.";
    record.preregistration.conditions.push(copy);
    record.preregistration.endpoints[0].treatment_condition_id = copy.condition_id;
    record.assignments[1].condition_id = copy.condition_id;
    record.analyses[0].finding = "positive";
    record.analyses[0].estimate = 0.5;
    record.analyses[0].uncertainty = { kind: "interval", lower: 0, upper: 1, level: 0.95 };
    return record;
  }

  /** Copy the treatment arm and add a second endpoint against the copy. */
  function copiedArm(record: ResearchExperimentRecord): ResearchExperimentRecord {
    const copy = structuredClone(record.preregistration.conditions[1]);
    copy.condition_id = "accepted-knowledge-copy";
    copy.description = "Accepted knowledge arm listed again.";
    record.preregistration.conditions.push(copy);
    const endpoint = structuredClone(record.preregistration.endpoints[0]);
    endpoint.endpoint_id = "transfer-success-copy";
    endpoint.treatment_condition_id = copy.condition_id;
    record.preregistration.endpoints.push(endpoint);
    for (const attempt of record.attempts) {
      const measurement = structuredClone(attempt.measurements[0]);
      measurement.endpoint_id = endpoint.endpoint_id;
      attempt.measurements.push(measurement);
    }
    for (const [index, source] of [record.attempts[2], record.attempts[3]].entries()) {
      const attempt = structuredClone(source);
      attempt.attempt_id = `attempt-${5 + index}`;
      attempt.assignment_id = "assignment-3";
      record.attempts.push(attempt);
    }
    record.assignments.push({
      assignment_id: "assignment-3",
      unit_id: "lineage-3",
      lineage_id: "lineage-3",
      condition_id: copy.condition_id,
      eligibility: "eligible",
      eligibility_reason: "Synthetic eligible unit.",
      attempt_ids: ["attempt-5", "attempt-6"],
    });
    record.analyses[0].excluded_attempts = [
      { attempt_id: "attempt-5", reason: "Outside this comparison." },
      { attempt_id: "attempt-6", reason: "Outside this comparison." },
    ];
    const analysis = structuredClone(record.analyses[0]);
    analysis.endpoint_id = endpoint.endpoint_id;
    analysis.finding = "positive";
    analysis.estimate = 0.5;
    analysis.uncertainty = { kind: "interval", lower: 0, upper: 1, level: 0.95 };
    analysis.included_attempt_ids = ["attempt-1", "attempt-2", "attempt-5", "attempt-6"];
    analysis.excluded_attempts = [
      { attempt_id: "attempt-3", reason: "Outside this comparison." },
      { attempt_id: "attempt-4", reason: "Outside this comparison." },
    ];
    record.analyses.push(analysis);
    return record;
  }

  it("refuses one arm listed twice beneath a decisive self-comparison", () => {
    const record = selfComparison(fixture());
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_CONDITION");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(researchPreregistration.safeParse(record.preregistration).success).toBe(false);
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_DUPLICATE_CONDITION");
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_CONDITION");
  });

  it("refuses a copied arm carrying a contradictory decisive endpoint", () => {
    const record = copiedArm(fixture());
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_CONDITION");
  });

  it("refuses the copied arm when its model is copied under a second id", () => {
    const record = selfComparison(fixture());
    const model = structuredClone(record.preregistration.models[0]);
    model.id = "fixture-model-copy";
    record.preregistration.models.push(model);
    record.preregistration.conditions[2].model_ids = [model.id];
    record.preregistration.matching.find((item) => item.dimension === "model_versions")!.status = "unmatched";
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_CONDITION");
  });

  it("refuses the copied arm when only the intervention reference and version differ", () => {
    const record = selfComparison(fixture());
    record.preregistration.conditions[2].intervention.ref = "intervention-retrieval-alias";
    record.preregistration.conditions[2].intervention.version = "synthetic-v2";
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_CONDITION");
  });

  it("keeps the endpoint comparison refusal ahead of the repeated arm", () => {
    const record = selfComparison(fixture());
    record.preregistration.endpoints[0].treatment_condition_id =
      record.preregistration.endpoints[0].control_condition_id;
    expect(refusal(record)).toBe("RESEARCH_ENDPOINT_COMPARISON");
  });

  it("keeps the control coverage refusal ahead of the repeated arm", () => {
    const record = selfComparison(fixture());
    record.preregistration.controls[1].control = record.preregistration.controls[0].control;
    expect(refusal(record)).toBe("RESEARCH_CONTROL_COVERAGE");
  });

  it("accepts a genuine third arm with its own intervention", () => {
    const record = copiedArm(fixture());
    record.preregistration.conditions[2].intervention.sha256 = `sha256:${"b".repeat(64)}`;
    expect(refusal(register(record))).toBe("accepted");
    expect(summarizeResearchExperiment(record).findings).toEqual([
      { endpoint_id: "transfer-success", finding: "negative" },
      { endpoint_id: "transfer-success-copy", finding: "positive" },
    ]);
  });

  it("accepts a copied arm running a different pinned model revision", () => {
    const record = selfComparison(fixture());
    const model = structuredClone(record.preregistration.models[0]);
    model.id = "fixture-model-v2";
    model.revision = { status: "pinned", value: "fixture-v2" };
    record.preregistration.models.push(model);
    record.preregistration.conditions[2].model_ids = [model.id];
    record.preregistration.matching.find((item) => item.dimension === "model_versions")!.status = "unmatched";
    expect(refusal(register(record))).toBe("accepted");
  });
});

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

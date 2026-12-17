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

describe("research experiment re-listed execution refusals", () => {
  /** List task-a's heldout content a second time under a fresh task id. */
  function aliasTask(record: ResearchExperimentRecord): void {
    const taskA = record.preregistration.tasks.find((item) => item.task_id === "task-a")!;
    record.preregistration.tasks.push({
      ...structuredClone(taskA),
      task_id: "task-a-repeat",
      artifact: { ...taskA.artifact, ref: "task-a-repeat" },
    });
  }

  // attempt-3 (accepted-knowledge) re-lists attempt-1's execution on
  // the alias listing: same evidence and measurement digests under
  // alias references, so one execution stands in both arms and the
  // two-unit confirmatory target is met by a single run.
  function relistedObserved(): ResearchExperimentRecord {
    const record = fixture();
    aliasTask(record);
    const source = record.attempts[0];
    const relisted = record.attempts[2];
    relisted.task_id = "task-a-repeat";
    relisted.evidence = source.evidence.map((item, i) => ({ ...item, ref: `attempt-evidence-relisted-${i}`, version: "relisted-v1" }));
    relisted.measurements = source.measurements.map((item) => item.observation.status === "observed"
      ? { endpoint_id: item.endpoint_id, observation: { status: "observed" as const, value: item.observation.value, evidence: { ...item.observation.evidence, ref: "measurement-relisted", version: "relisted-v1" } } }
      : item);
    relisted.status_reason = "The first execution re-listed on an alias listing.";
    return register(record);
  }

  // attempt-4 re-lists attempt-2's failed execution: same evidence
  // digests, a missing measurement whose reason the caller spells.
  function relistedMissing(reason: string, taskId: string): ResearchExperimentRecord {
    const record = fixture();
    const taskB = record.preregistration.tasks.find((item) => item.task_id === "task-b")!;
    record.preregistration.tasks.push({
      ...structuredClone(taskB),
      task_id: "task-b-repeat",
      artifact: { ...taskB.artifact, ref: "task-b-repeat" },
    });
    const source = record.attempts[1];
    source.measurements = [
      { endpoint_id: "transfer-success", observation: { status: "missing", reason: "Evaluator produced no score." } },
    ];
    const relisted = record.attempts[3];
    relisted.task_id = taskId;
    relisted.status = "failed";
    relisted.status_reason = "The failed execution re-listed under a second attempt id.";
    relisted.evidence = source.evidence.map((item, i) => ({ ...item, ref: `attempt-evidence-relisted-${i}`, version: "relisted-v1" }));
    relisted.measurements = [
      { endpoint_id: "transfer-success", observation: { status: "missing", reason } },
    ];
    record.analyses[0].included_attempt_ids = ["attempt-1", "attempt-3"];
    record.analyses[0].excluded_attempts = [
      { attempt_id: "attempt-2", reason: "Missing outcome." },
      { attempt_id: "attempt-4", reason: "Missing outcome." },
    ];
    return register(record);
  }

  it("refuses one execution re-listed on an alias listing of the same heldout content", () => {
    const record = relistedObserved();
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ATTEMPT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ATTEMPT");
  });

  it("refuses the alias re-listing when its missing reason is respelled", () => {
    const record = relistedMissing("Evaluator produced\u200b no score.", "task-b-repeat");
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ATTEMPT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses the alias re-listing when the same evidence is listed twice", () => {
    const record = relistedObserved();
    const relisted = record.attempts[2];
    relisted.evidence = [...relisted.evidence, { ...relisted.evidence[0], ref: "attempt-evidence-relisted-again" }];
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ATTEMPT");
  });

  it("refuses the alias re-listing when an evidence class is listed twice", () => {
    const record = relistedObserved();
    const relisted = record.attempts[2];
    relisted.evidence_classes = [...relisted.evidence_classes, relisted.evidence_classes[0]];
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ATTEMPT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses the alias re-listing when two measurements on one endpoint are swapped", () => {
    const record = relistedObserved();
    const observed = (value: number, ref: string, digit: string) => ({
      endpoint_id: "transfer-success",
      observation: { status: "observed" as const, value, evidence: { ref, sha256: `sha256:${digit.repeat(32)}`, version: "synthetic-v1" } },
    });
    record.attempts[0].measurements = [observed(1, "measurement-1", "11"), observed(2, "measurement-2", "22")];
    record.attempts[2].measurements = [observed(2, "measurement-2-relisted", "22"), observed(1, "measurement-1-relisted", "11")];
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ATTEMPT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses a same-task re-listing with a respelled missing reason and a duplicated native reference", () => {
    const record = relistedMissing("Evaluator  produced no score.", "task-b");
    const settlement = { kind: "settlement" as const, artifact: { ref: "settlement-1", sha256: `sha256:${"44".repeat(32)}`, version: "synthetic-v1" } };
    record.attempts[1].native_references = [settlement];
    record.attempts[3].native_references = [settlement, { ...settlement, artifact: { ...settlement.artifact, ref: "settlement-1-repeat" } }];
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ATTEMPT");
  });

  it("refuses an incomplete ledger before a re-listed execution", () => {
    const record = relistedObserved();
    record.attempts = record.attempts.filter((item) => item.attempt_id !== "attempt-2");
    expect(refusal(register(record))).toBe("RESEARCH_ATTEMPT_LEDGER_INCOMPLETE");
  });

  it("accepts a genuine rerun on the alias listing carrying its own evidence", () => {
    const record = fixture();
    aliasTask(record);
    record.attempts[2].task_id = "task-a-repeat";
    expect(refusal(register(record))).toBe("accepted");
    expect(summarizeResearchExperiment(register(record)).findings).toEqual([
      { endpoint_id: "transfer-success", finding: "negative" },
    ]);
  });

  it("accepts the alias listing sharing batch evidence beside a distinct measurement", () => {
    const record = relistedObserved();
    record.attempts[2].measurements = structuredClone(fixture().attempts[2].measurements);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts the same evidence and measurements on different heldout content", () => {
    const record = relistedObserved();
    record.attempts[2].task_id = "task-b";
    expect(refusal(register(record))).toBe("accepted");
  });

  it("accepts a missing reason with genuinely different text", () => {
    const record = relistedMissing("Evaluator timed out.", "task-b-repeat");
    expect(refusal(record)).toBe("accepted");
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
  });

  it("accepts planned attempts repeating one task before any execution", () => {
    const record = fixture();
    record.record_status = "collecting";
    record.analyses[0].finding = "inconclusive";
    for (const n of [5, 6]) {
      record.attempts.push({
        attempt_id: `attempt-${n}`, assignment_id: "assignment-1", task_id: "task-a",
        status: "planned", status_reason: "Planned retry of the same task.",
        started_at: null, ended_at: null, holdout_exposure: "unexposed",
        evidence_classes: ["synthetic"], evidence: [], native_references: [],
        measurements: [{ endpoint_id: "transfer-success", observation: { status: "missing", reason: n === 5 ? "Not started." : "Not\u200b started." } }],
      });
      record.assignments[0].attempt_ids.push(`attempt-${n}`);
      record.analyses[0].excluded_attempts.push({ attempt_id: `attempt-${n}`, reason: "Planned." });
    }
    expect(refusal(register(record))).toBe("accepted");
  });

  it("leaves an exact re-listing under the same task and labels to the exact-repeat refusal", () => {
    const record = fixture();
    record.attempts[2].evidence = structuredClone(record.attempts[0].evidence);
    record.attempts[2].measurements = structuredClone(record.attempts[0].measurements);
    expect(refusal(record)).toBe("accepted");
  });
});

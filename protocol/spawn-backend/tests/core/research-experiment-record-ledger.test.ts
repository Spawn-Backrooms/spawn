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

  it("refuses recorded coordination coverage backed only by token usage", () => {
    const record = fixture();
    // The coordination entry records only input tokens beside
    // not_applicable money: token consumption is generation, so no
    // coordination quantity is recorded, yet presence alone credits
    // recorded coverage while the summary reports a complete actual
    // total.
    const coordination = record.resources.entries.find((item) => item.entry_id === "coordination")!;
    coordination.usage = [{ unit: "input_tokens", amount: "100" }];
    coordination.money = { kind: "not_applicable", reason: "Tokens only." };
    expect(refusal(record)).toBe("RESEARCH_RECORDED_WORK_SUBSTANCE_MISSING");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_RECORDED_WORK_SUBSTANCE_MISSING");
  });

  it("refuses recorded retrieval coverage backed only by storage usage beside a zero amount", () => {
    const record = fixture();
    const retrieval = record.resources.entries.find((item) => item.entry_id === "retrieval")!;
    retrieval.usage = [{ unit: "storage_byte_seconds", amount: "5000" }];
    retrieval.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: retrieval.source };
    expect(refusal(record)).toBe("RESEARCH_RECORDED_WORK_SUBSTANCE_MISSING");
  });

  it("refuses recorded proof coverage backed only by storage usage beside zero wall time", () => {
    const record = fixture();
    record.resources.coverage.find((item) => item.category === "proof")!.status = "recorded";
    const proofEntry = structuredClone(record.resources.entries[0]);
    proofEntry.entry_id = "proof-storage-entry";
    proofEntry.economic_fact_id = "proof-storage-fact";
    proofEntry.attempt_id = null;
    proofEntry.category = "proof";
    proofEntry.scope = "experiment";
    proofEntry.knowledge_artifact = null;
    proofEntry.usage = [
      { unit: "storage_byte_seconds", amount: "5000" },
      { unit: "wall_ms", amount: "0" },
    ];
    proofEntry.money = { kind: "not_applicable", reason: "Storage only." };
    record.resources.entries.push(proofEntry);
    expect(refusal(record)).toBe("RESEARCH_RECORDED_WORK_SUBSTANCE_MISSING");
  });

  it("accepts recorded work coverage with work-dimension, amount or unknown-money substance", () => {
    // Token usage beside positive requests is multi-dimension
    // recording: the requests are coordination substance and the
    // tokens sum into the reported usage.
    const beside = fixture();
    const besideCoordination = beside.resources.entries.find((item) => item.entry_id === "coordination")!;
    besideCoordination.usage = [
      { unit: "requests", amount: "1" },
      { unit: "input_tokens", amount: "100" },
    ];
    besideCoordination.money = { kind: "not_applicable", reason: "Free coordination." };
    expect(refusal(beside)).toBe("accepted");
    const summary = summarizeResearchExperiment(beside);
    expect(summary.usage.input_tokens).toBe("1500");
    expect(summary.full_actual_external_micro_usd).toBe("1001800");
    // A positive external amount is recorded substance even when the
    // usage rows carry only another category's dimension.
    const paid = fixture();
    paid.resources.entries.find((item) => item.entry_id === "coordination")!.usage =
      [{ unit: "input_tokens", amount: "100" }];
    expect(refusal(paid)).toBe("accepted");
    expect(summarizeResearchExperiment(paid).full_actual_external_micro_usd).toBe("1002000");
    // Unknown money stays substance: the summary reports no
    // complete total beside it.
    const unresolved = fixture();
    const unresolvedCoordination = unresolved.resources.entries.find((item) => item.entry_id === "coordination")!;
    unresolvedCoordination.usage = [{ unit: "input_tokens", amount: "100" }];
    unresolvedCoordination.money = { kind: "unknown", reason: "Coordination bill unresolved." };
    expect(refusal(unresolved)).toBe("accepted");
    expect(summarizeResearchExperiment(unresolved).full_actual_external_micro_usd).toBeNull();
    // The token-only shape under honest unknown coordination
    // coverage stays accepted with no complete total.
    const unknown = fixture();
    const unknownCoordination = unknown.resources.entries.find((item) => item.entry_id === "coordination")!;
    unknownCoordination.usage = [{ unit: "input_tokens", amount: "100" }];
    unknownCoordination.money = { kind: "not_applicable", reason: "Tokens only." };
    unknown.resources.coverage.find((item) => item.category === "coordination")!.status = "unknown";
    expect(refusal(unknown)).toBe("accepted");
    expect(summarizeResearchExperiment(unknown).full_actual_external_micro_usd).toBeNull();
    // Generic compute alone is work substance (free local
    // coordination).
    const local = fixture();
    const localCoordination = local.resources.entries.find((item) => item.entry_id === "coordination")!;
    localCoordination.usage = [{ unit: "cpu_ms", amount: "9000" }];
    localCoordination.money = { kind: "not_applicable", reason: "Local coordination." };
    expect(refusal(local)).toBe("accepted");
    expect(summarizeResearchExperiment(local).full_actual_external_micro_usd).toBe("1001800");
    // "Other" is the catch-all category: storage usage recorded
    // there beside recorded storage coverage stays accepted and
    // sums into the reported usage.
    const other = fixture();
    other.resources.coverage.find((item) => item.category === "other")!.status = "recorded";
    const otherEntry = structuredClone(other.resources.entries[0]);
    otherEntry.entry_id = "other-storage-entry";
    otherEntry.economic_fact_id = "other-storage-fact";
    otherEntry.attempt_id = null;
    otherEntry.category = "other";
    otherEntry.scope = "experiment";
    otherEntry.knowledge_artifact = null;
    otherEntry.usage = [{ unit: "storage_byte_seconds", amount: "5000" }];
    otherEntry.money = { kind: "not_applicable", reason: "Storage only." };
    other.resources.entries.push(otherEntry);
    expect(refusal(other)).toBe("accepted");
    expect(summarizeResearchExperiment(other).usage.storage_byte_seconds).toBe("5001");
    expect(summarizeResearchExperiment(other).full_actual_external_micro_usd).toBe("1002000");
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

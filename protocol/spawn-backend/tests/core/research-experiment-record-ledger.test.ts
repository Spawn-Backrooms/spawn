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

  // Attempt-4 becomes an attempt of unknown outcome whose dispatch is
  // unknown: no timestamps, missing measurements, excluded from the
  // analysis. Its generation entry (100 input tokens, observed cost)
  // is left bound to it unless a case changes it.
  function unknownRecord(
    evidenceClass: "real_provider" | "production_serving" | "native_execution",
  ): ResearchExperimentRecord {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = [evidenceClass];
    const attempt = record.attempts[3];
    attempt.status = "unknown";
    attempt.started_at = null;
    attempt.ended_at = null;
    attempt.measurements = attempt.measurements.map((item) => ({
      endpoint_id: item.endpoint_id,
      observation: { status: "missing" as const, reason: "attempt outcome unknown" },
    }));
    const analysis = record.analyses[0];
    analysis.included_attempt_ids = analysis.included_attempt_ids.filter((id) => id !== attempt.attempt_id);
    analysis.excluded_attempts.push({ attempt_id: attempt.attempt_id, reason: "attempt outcome unknown" });
    return record;
  }

  it("refuses unknown provider dispatch accounted only by zero consumption", () => {
    const record = unknownRecord("real_provider");
    const entry = record.resources.entries.find((item) => item.entry_id === "generation-4")!;
    entry.usage = [
      { unit: "input_tokens", amount: "0" },
      { unit: "requests", amount: "0" },
    ];
    entry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: entry.source };
    expect(refusal(record)).toBe("RESEARCH_PROVIDER_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_PROVIDER_COST_UNACCOUNTED");
  });

  it("refuses unknown serving dispatch accounted only by zero consumption", () => {
    const record = unknownRecord("production_serving");
    const entry = record.resources.entries.find((item) => item.entry_id === "generation-4")!;
    entry.usage = [{ unit: "wall_ms", amount: "0" }];
    entry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: entry.source };
    expect(refusal(record)).toBe("RESEARCH_SERVING_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_SERVING_COST_UNACCOUNTED");
  });

  it("refuses unknown provider dispatch when generation money is bound to another attempt", () => {
    const record = unknownRecord("real_provider");
    record.resources.entries.find((item) => item.entry_id === "generation-4")!.attempt_id = "attempt-2";
    expect(refusal(record)).toBe("RESEARCH_PROVIDER_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses unknown native dispatch accounted only by a zero-amount entry", () => {
    const record = unknownRecord("native_execution");
    for (const entry of record.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment") {
        entry.usage = [{ unit: "cpu_ms", amount: "5000" }];
        entry.money = { kind: "not_applicable", reason: "Native hardware; no external cost." };
      }
    record.resources.entries.find((item) => item.entry_id === "generation-4")!.usage = [
      { unit: "cpu_ms", amount: "0" },
    ];
    expect(refusal(record)).toBe("RESEARCH_NATIVE_GENERATION_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_NATIVE_GENERATION_UNACCOUNTED");
  });

  it("accepts unknown dispatch accounted by substance or kept honestly unknown", () => {
    const accounted = unknownRecord("real_provider");
    const accountedEntry = accounted.resources.entries.find((item) => item.entry_id === "generation-4")!;
    accountedEntry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: accountedEntry.source };
    expect(refusal(accounted)).toBe("accepted");
    expect(summarizeResearchExperiment(accounted).full_actual_external_micro_usd).toBe("1001600");
    const unresolved = unknownRecord("real_provider");
    const unresolvedEntry = unresolved.resources.entries.find((item) => item.entry_id === "generation-4")!;
    unresolvedEntry.usage = [{ unit: "input_tokens", amount: "0" }];
    unresolvedEntry.money = { kind: "unknown", reason: "Provider dispatch unresolved." };
    expect(refusal(unresolved)).toBe("accepted");
    expect(summarizeResearchExperiment(unresolved).full_actual_external_micro_usd).toBeNull();
    const unmeasured = unknownRecord("real_provider");
    const unmeasuredEntry = unmeasured.resources.entries.find((item) => item.entry_id === "generation-4")!;
    unmeasuredEntry.usage = [{ unit: "requests", amount: "0" }];
    unmeasuredEntry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: unmeasuredEntry.source };
    unmeasured.resources.coverage.find((item) => item.category === "generation")!.status = "unknown";
    expect(refusal(unmeasured)).toBe("accepted");
    expect(summarizeResearchExperiment(unmeasured).full_actual_external_micro_usd).toBeNull();
    const classless = unknownRecord("real_provider");
    classless.attempts[3].evidence_classes = [];
    classless.resources.entries.find((item) => item.entry_id === "generation-4")!.attempt_id = "attempt-2";
    expect(refusal(classless)).toBe("accepted");
  });

  it("keeps the provider refusal ahead of the serving refusal for unknown dispatch", () => {
    const record = unknownRecord("real_provider");
    for (const attempt of record.attempts) attempt.evidence_classes = ["real_provider", "production_serving"];
    const entry = record.resources.entries.find((item) => item.entry_id === "generation-4")!;
    entry.usage = [{ unit: "requests", amount: "0" }];
    entry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: entry.source };
    expect(refusal(record)).toBe("RESEARCH_PROVIDER_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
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

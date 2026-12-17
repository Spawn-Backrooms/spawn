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

describe("research experiment re-listed economic fact refusals", () => {
  /** Re-list the fixture human entry under fresh ids with the given money. */
  function relistedHuman(reason: string): ResearchExperimentRecord {
    const record = fixture();
    const relisted = structuredClone(
      record.resources.entries.find((item) => item.category === "human")!,
    );
    relisted.entry_id = "human-relisted";
    relisted.economic_fact_id = "fact-human-relisted";
    relisted.money = { kind: "not_applicable", reason };
    record.resources.entries.push(relisted);
    return record;
  }

  /** Re-list generation-1's receipt under fresh ids as an estimate. */
  function relistedEstimate(): ResearchExperimentRecord {
    const record = fixture();
    const relisted = structuredClone(record.resources.entries[1]);
    relisted.entry_id = "generation-1-relisted";
    relisted.economic_fact_id = "fact-generation-1-relisted";
    if (relisted.money.kind === "external_cost")
      relisted.money = { ...relisted.money, basis: "estimated" };
    record.resources.entries.push(relisted);
    return record;
  }

  it("refuses one economic fact re-listed under a respelled unresolved-money reason", () => {
    const record = relistedHuman(
      "Human effort is recorded  in\tmilliseconds; this fixture does not impute a cash valuation.",
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the re-listing when its reason carries an invisible format character", () => {
    const record = relistedHuman(
      "Human effort is recorded\u200b in milliseconds; this fixture does not impute a cash valuation.",
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses an unknown-money fact re-listed under a respelled reason", () => {
    const record = fixture();
    record.resources.entries.find((item) => item.category === "storage")!.money =
      { kind: "unknown", reason: "Storage bill unresolved." };
    const relisted = structuredClone(
      record.resources.entries.find((item) => item.category === "storage")!,
    );
    relisted.entry_id = "storage-relisted";
    relisted.economic_fact_id = "fact-storage-relisted";
    relisted.money = { kind: "unknown", reason: "Storage  bill\tunresolved." };
    record.resources.entries.push(relisted);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses the same receipt re-listed as an estimate", () => {
    const record = relistedEstimate();
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the estimated re-listing under an alias evidence reference", () => {
    const record = relistedEstimate();
    const relisted = record.resources.entries[record.resources.entries.length - 1];
    if (relisted.money.kind === "external_cost")
      relisted.money = {
        ...relisted.money,
        evidence: { ...relisted.money.evidence, ref: "cost-generation-1-alias", version: "relisted-v1" },
      };
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses a respelled re-listing under an alias source reference", () => {
    const record = relistedHuman(
      "Human effort is recorded  in milliseconds; this fixture does not impute a cash valuation.",
    );
    const relisted = record.resources.entries[record.resources.entries.length - 1];
    relisted.source = { ...relisted.source, ref: "source-human-alias", version: "relisted-v1" };
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses an incomplete ledger before a re-listed fact", () => {
    const record = relistedEstimate();
    record.attempts = record.attempts.filter((item) => item.attempt_id !== "attempt-2");
    expect(refusal(register(record))).toBe("RESEARCH_ATTEMPT_LEDGER_INCOMPLETE");
  });

  it("accepts a second receipt for the same amount under its own source", () => {
    const record = fixture();
    const second = structuredClone(record.resources.entries[1]);
    second.entry_id = "generation-1-second";
    second.economic_fact_id = "fact-generation-1-second";
    second.attempt_id = "attempt-2";
    second.source = { ...second.source, sha256: `sha256:${"a".repeat(64)}` };
    if (second.money.kind === "external_cost")
      second.money = { ...second.money, evidence: { ...second.money.evidence, sha256: `sha256:${"b".repeat(64)}` } };
    record.resources.entries.push(second);
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.full_actual_external_micro_usd).toBe("1002100");
    expect(summary.usage.input_tokens).toBe("1500");
  });

  it("accepts the same source split across two attempts with split amounts", () => {
    const record = fixture();
    const split = structuredClone(record.resources.entries[1]);
    split.entry_id = "generation-1-split";
    split.economic_fact_id = "fact-generation-1-split";
    split.attempt_id = "attempt-2";
    split.usage = [{ unit: "input_tokens", amount: "50" }];
    if (split.money.kind === "external_cost")
      split.money = { ...split.money, micro_usd: "50" };
    record.resources.entries.push(split);
    expect(refusal(record)).toBe("accepted");
    expect(summarizeResearchExperiment(record).full_actual_external_micro_usd).toBe("1002050");
  });

  it("accepts an estimated entry carrying its own estimate artifact", () => {
    const record = relistedEstimate();
    const relisted = record.resources.entries[record.resources.entries.length - 1];
    if (relisted.money.kind === "external_cost")
      relisted.money = {
        ...relisted.money,
        evidence: { ...relisted.money.evidence, sha256: `sha256:${"d".repeat(64)}` },
      };
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.estimated_external_micro_usd_subtotal).toBe("100");
    expect(summary.full_actual_external_micro_usd).toBeNull();
  });

  it("accepts a second human fact under its own source and reason", () => {
    const record = relistedHuman("Second reviewer effort; no cash valuation imputed.");
    const relisted = record.resources.entries[record.resources.entries.length - 1];
    relisted.source = { ...relisted.source, sha256: `sha256:${"c".repeat(64)}` };
    expect(refusal(record)).toBe("accepted");
    expect(summarizeResearchExperiment(record).usage.human_ms).toBe("120000");
  });

  it("accepts a reason differing only by case", () => {
    const record = relistedHuman(
      "human effort is recorded in milliseconds; this fixture does not impute a cash valuation.",
    );
    expect(refusal(record)).toBe("accepted");
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
  });

  it("refuses an exact re-listing under fresh entry and fact ids", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[1]),
      entry_id: "generation-1-relisted",
      economic_fact_id: "fact-generation-1-relisted",
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("leaves a fact re-bound to a second attempt to the attempt-binding partition", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[1]),
      entry_id: "generation-1-relisted",
      economic_fact_id: "fact-generation-1-relisted",
      attempt_id: "attempt-2",
    });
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

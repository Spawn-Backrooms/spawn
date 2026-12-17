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

describe("research experiment second-artifact economic fact refusals", () => {
  /** Credit the inherited production receipt at full amount to a second artifact. */
  function secondArtifactProduction(): ResearchExperimentRecord {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[0]),
      entry_id: "knowledge-production-second-artifact",
      economic_fact_id: "fact-knowledge-production-second-artifact",
      knowledge_artifact: {
        ref: "inherited-procedure-second",
        sha256: `sha256:${"c".repeat(64)}`,
        version: "synthetic-v1",
      },
    });
    return record;
  }

  /** Credit the human fact to a second artifact under the given money reason. */
  function secondArtifactHuman(reason: string): ResearchExperimentRecord {
    const record = fixture();
    const human = record.resources.entries.find((item) => item.category === "human")!;
    human.knowledge_artifact = {
      ref: "human-artifact",
      sha256: `sha256:${"e".repeat(64)}`,
      version: "synthetic-v1",
    };
    const credited = structuredClone(human);
    credited.entry_id = "human-second-artifact";
    credited.economic_fact_id = "fact-human-second-artifact";
    credited.knowledge_artifact = {
      ref: "human-artifact-second",
      sha256: `sha256:${"d".repeat(64)}`,
      version: "synthetic-v1",
    };
    credited.money = { kind: "not_applicable", reason };
    record.resources.entries.push(credited);
    return record;
  }

  it("refuses the inherited production cost credited at full amount to a second knowledge artifact", () => {
    const record = secondArtifactProduction();
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the second-artifact crediting under alias references with usage rows in another order", () => {
    const record = fixture();
    const entry = record.resources.entries[0];
    entry.usage = [
      { unit: "input_tokens", amount: "1000" },
      { unit: "output_tokens", amount: "40" },
    ];
    const credited = structuredClone(entry);
    credited.entry_id = "knowledge-production-second-artifact";
    credited.economic_fact_id = "fact-knowledge-production-second-artifact";
    credited.knowledge_artifact = {
      ref: "inherited-procedure-second",
      sha256: `sha256:${"c".repeat(64)}`,
      version: "synthetic-v1",
    };
    credited.usage = [...credited.usage].reverse();
    credited.source = { ...credited.source, ref: "source-knowledge-production-alias", version: "second-v1" };
    if (credited.money.kind === "external_cost")
      credited.money = {
        ...credited.money,
        evidence: { ...credited.money.evidence, ref: "cost-knowledge-production-alias", version: "second-v1" },
      };
    record.resources.entries.push(credited);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses the same receipt credited to a second artifact as an estimate", () => {
    const record = secondArtifactProduction();
    const credited = record.resources.entries[record.resources.entries.length - 1];
    if (credited.money.kind === "external_cost")
      credited.money = { ...credited.money, basis: "estimated" };
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses an experiment generation receipt bound to a knowledge artifact at full amount beside its unbound listing", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[1]),
      entry_id: "generation-1-second-artifact",
      economic_fact_id: "fact-generation-1-second-artifact",
      knowledge_artifact: {
        ref: "generation-artifact",
        sha256: `sha256:${"c".repeat(64)}`,
        version: "synthetic-v1",
      },
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses one economic fact credited to a second artifact under a respelled unresolved-money reason", () => {
    const record = secondArtifactHuman(
      "Human effort is recorded  in\tmilliseconds; this fixture does not impute a cash valuation.",
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the second-artifact crediting when its reason carries an invisible format character", () => {
    const record = secondArtifactHuman(
      "Human effort is recorded\u200b in milliseconds; this fixture does not impute a cash valuation.",
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses an unknown-money fact credited to a second artifact under a respelled reason", () => {
    const record = fixture();
    const storage = record.resources.entries.find((item) => item.category === "storage")!;
    storage.knowledge_artifact = {
      ref: "storage-artifact",
      sha256: `sha256:${"e".repeat(64)}`,
      version: "synthetic-v1",
    };
    storage.money = { kind: "unknown", reason: "Storage bill unresolved." };
    const credited = structuredClone(storage);
    credited.entry_id = "storage-second-artifact";
    credited.economic_fact_id = "fact-storage-second-artifact";
    credited.knowledge_artifact = {
      ref: "storage-artifact-second",
      sha256: `sha256:${"d".repeat(64)}`,
      version: "synthetic-v1",
    };
    credited.money = { kind: "unknown", reason: "Storage  bill\tunresolved." };
    record.resources.entries.push(credited);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses a transfer annotation credited to a second artifact", () => {
    const record = fixture();
    const transfer: ResearchExperimentRecord["resources"]["entries"][number] = {
      entry_id: "transfer-1",
      economic_fact_id: "fact-transfer-1",
      attempt_id: null,
      category: "coordination",
      scope: "experiment",
      knowledge_artifact: {
        ref: "transfer-artifact",
        sha256: `sha256:${"a".repeat(64)}`,
        version: "synthetic-v1",
      },
      usage: [],
      money: {
        kind: "internal_transfer",
        micro_usd: "5000",
        evidence: { ref: "transfer-evidence", sha256: `sha256:${"f".repeat(64)}`, version: "synthetic-v1" },
      },
      source: { ref: "transfer-source", sha256: `sha256:${"1".repeat(64)}`, version: "synthetic-v1" },
    };
    record.resources.entries.push(transfer, {
      ...structuredClone(transfer),
      entry_id: "transfer-1-second-artifact",
      economic_fact_id: "fact-transfer-1-second-artifact",
      knowledge_artifact: {
        ref: "transfer-artifact-second",
        sha256: `sha256:${"b".repeat(64)}`,
        version: "synthetic-v1",
      },
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses an incomplete ledger before a second-artifact crediting", () => {
    const record = secondArtifactProduction();
    record.attempts = record.attempts.filter((item) => item.attempt_id !== "attempt-2");
    expect(refusal(register(record))).toBe("RESEARCH_ATTEMPT_LEDGER_INCOMPLETE");
  });

  it("keeps the duplicate entry refusal ahead of the second-artifact refusal", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[0]),
      economic_fact_id: "fact-knowledge-production-second-artifact",
      knowledge_artifact: {
        ref: "inherited-procedure-second",
        sha256: `sha256:${"c".repeat(64)}`,
        version: "synthetic-v1",
      },
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_RESOURCE_ENTRY");
  });

  it("accepts a divided joint-production split across two artifacts", () => {
    const record = secondArtifactProduction();
    const split = record.resources.entries[record.resources.entries.length - 1];
    split.usage = [{ unit: "input_tokens", amount: "400" }];
    if (split.money.kind === "external_cost")
      split.money = { ...split.money, micro_usd: "400000" };
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.full_actual_external_micro_usd).toBe("1402000");
    expect(summary.usage.input_tokens).toBe("1800");
    expect(summary.amortized_actual_per_eligible_scheduled_attempt).toEqual({
      numerator_micro_usd: "1402000",
      denominator_attempts: 4,
    });
  });

  it("accepts a second receipt credited to a second artifact under its own source", () => {
    const record = secondArtifactProduction();
    const second = record.resources.entries[record.resources.entries.length - 1];
    second.source = { ...second.source, sha256: `sha256:${"a".repeat(64)}` };
    if (second.money.kind === "external_cost")
      second.money = { ...second.money, evidence: { ...second.money.evidence, sha256: `sha256:${"b".repeat(64)}` } };
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.full_actual_external_micro_usd).toBe("2002000");
    expect(summary.usage.input_tokens).toBe("2400");
  });

  it("accepts an estimated entry credited to a second artifact carrying its own estimate evidence", () => {
    const record = secondArtifactProduction();
    const estimated = record.resources.entries[record.resources.entries.length - 1];
    if (estimated.money.kind === "external_cost")
      estimated.money = {
        ...estimated.money,
        basis: "estimated",
        evidence: { ...estimated.money.evidence, sha256: `sha256:${"d".repeat(64)}` },
      };
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.estimated_external_micro_usd_subtotal).toBe("1000000");
    expect(summary.full_actual_external_micro_usd).toBeNull();
  });

  it("accepts a subsidy beside a transfer of the same receipt credited to a second artifact", () => {
    const record = fixture();
    const transfer: ResearchExperimentRecord["resources"]["entries"][number] = {
      entry_id: "transfer-1",
      economic_fact_id: "fact-transfer-1",
      attempt_id: null,
      category: "coordination",
      scope: "experiment",
      knowledge_artifact: {
        ref: "transfer-artifact",
        sha256: `sha256:${"a".repeat(64)}`,
        version: "synthetic-v1",
      },
      usage: [],
      money: {
        kind: "internal_transfer",
        micro_usd: "5000",
        evidence: { ref: "transfer-evidence", sha256: `sha256:${"f".repeat(64)}`, version: "synthetic-v1" },
      },
      source: { ref: "transfer-source", sha256: `sha256:${"1".repeat(64)}`, version: "synthetic-v1" },
    };
    record.resources.entries.push(transfer, {
      ...structuredClone(transfer),
      entry_id: "subsidy-1",
      economic_fact_id: "fact-subsidy-1",
      knowledge_artifact: {
        ref: "transfer-artifact-second",
        sha256: `sha256:${"b".repeat(64)}`,
        version: "synthetic-v1",
      },
      money: { kind: "subsidy", micro_usd: "5000", evidence: transfer.money.kind === "internal_transfer" ? transfer.money.evidence : transfer.source },
    });
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.internal_transfer_micro_usd).toBe("5000");
    expect(summary.subsidy_micro_usd).toBe("5000");
  });

  it("accepts a reason differing only by case credited to a second artifact", () => {
    const record = secondArtifactHuman(
      "human effort is recorded in milliseconds; this fixture does not impute a cash valuation.",
    );
    expect(refusal(record)).toBe("accepted");
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
    expect(summarizeResearchExperiment(record).usage.human_ms).toBe("120000");
  });

  it("accepts an exact re-listing under the same artifact binding (a same-binding refusal is out of scope here)", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[0]),
      entry_id: "knowledge-production-second-artifact",
      economic_fact_id: "fact-knowledge-production-second-artifact",
    });
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a respelled re-listing under the same artifact binding (a same-binding refusal is out of scope here)", () => {
    const record = fixture();
    const human = record.resources.entries.find((item) => item.category === "human")!;
    human.knowledge_artifact = {
      ref: "human-artifact",
      sha256: `sha256:${"e".repeat(64)}`,
      version: "synthetic-v1",
    };
    const relisted = structuredClone(human);
    relisted.entry_id = "human-second-artifact";
    relisted.economic_fact_id = "fact-human-second-artifact";
    relisted.money = {
      kind: "not_applicable",
      reason: "Human effort is recorded  in milliseconds; this fixture does not impute a cash valuation.",
    };
    record.resources.entries.push(relisted);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a receipt re-filed under a second category and scope (a classification refusal is out of scope here)", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[0]),
      entry_id: "knowledge-production-second-artifact",
      economic_fact_id: "fact-knowledge-production-second-artifact",
      category: "retrieval",
      scope: "experiment",
      knowledge_artifact: null,
    });
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a receipt re-bound to a second attempt and credited to an artifact (an attempt-binding partition is out of scope here)", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[1]),
      entry_id: "generation-1-second-artifact",
      economic_fact_id: "fact-generation-1-second-artifact",
      attempt_id: "attempt-2",
      knowledge_artifact: {
        ref: "generation-artifact",
        sha256: `sha256:${"c".repeat(64)}`,
        version: "synthetic-v1",
      },
    });
    expect(refusal(record)).toBe("accepted");
  });
});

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

describe("research experiment cross-attempt partial-overlap economic fact refusals", () => {
  /** Split the generation-1 receipt (100 input tokens, 100 micro-USD) across two bindings. */
  function splitGeneration(
    first: { usage: string; microUsd: string },
    second: { attemptId: string | null; usage: string; microUsd: string; basis?: "observed" | "estimated"; evidenceSha?: string; category?: "generation" | "review" },
  ): ResearchExperimentRecord {
    const record = fixture();
    const entry = record.resources.entries[1];
    entry.usage = [{ unit: "input_tokens", amount: first.usage }];
    if (entry.money.kind === "external_cost") entry.money.micro_usd = first.microUsd;
    const share = structuredClone(entry);
    share.entry_id = "generation-1-cross-share";
    share.economic_fact_id = "fact-generation-1-cross-share";
    share.attempt_id = second.attemptId;
    share.usage = [{ unit: "input_tokens", amount: second.usage }];
    if (share.money.kind === "external_cost") {
      share.money.micro_usd = second.microUsd;
      if (second.basis) share.money.basis = second.basis;
      if (second.evidenceSha) share.money.evidence.sha256 = second.evidenceSha;
    }
    if (second.category) share.category = second.category;
    record.resources.entries.push(share);
    return record;
  }

  it("refuses the full amount re-bound to a second attempt with only the usage divided", () => {
    const record = splitGeneration(
      { usage: "60", microUsd: "100" },
      { attemptId: "attempt-2", usage: "40", microUsd: "100" },
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the full usage re-bound to a second attempt with only the amount divided", () => {
    const record = splitGeneration(
      { usage: "100", microUsd: "60" },
      { attemptId: "attempt-2", usage: "100", microUsd: "40" },
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses equal usage shares across attempts with the amount divided unevenly", () => {
    // Usage 50+50 with amounts 60+40 could divide a 100-token receipt,
    // but the record carries no receipt total, so the equal shares
    // cannot be told from the full 50-token usage repeated under a
    // second attempt; the ledger refuses rather than guess.
    const record = splitGeneration(
      { usage: "50", microUsd: "60" },
      { attemptId: "attempt-2", usage: "50", microUsd: "40" },
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses equal amount shares across attempts with the usage divided unevenly", () => {
    const record = splitGeneration(
      { usage: "60", microUsd: "50" },
      { attemptId: "attempt-2", usage: "40", microUsd: "50" },
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses the full amount re-bound as shared with only the usage divided", () => {
    const record = splitGeneration(
      { usage: "60", microUsd: "100" },
      { attemptId: null, usage: "40", microUsd: "100" },
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the full usage re-bound to a second attempt and re-stated as an estimate", () => {
    const record = splitGeneration(
      { usage: "100", microUsd: "60" },
      { attemptId: "attempt-2", usage: "100", microUsd: "40", basis: "estimated" },
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses the full amount re-bound to a second attempt under a second category", () => {
    const record = splitGeneration(
      { usage: "60", microUsd: "100" },
      { attemptId: "attempt-2", usage: "40", microUsd: "100", category: "review" },
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses a shared receipt re-bound to an attempt with only the usage divided", () => {
    const record = fixture();
    const coordination = structuredClone(record.resources.entries.find((item) => item.category === "coordination")!);
    coordination.entry_id = "coordination-cross-share";
    coordination.economic_fact_id = "fact-coordination-cross-share";
    coordination.attempt_id = "attempt-1";
    coordination.usage = [{ unit: "requests", amount: "2" }];
    record.resources.entries.push(coordination);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the inherited receipt re-bound to an attempt with only the usage divided", () => {
    const record = fixture();
    const entry = record.resources.entries[0];
    entry.usage = [{ unit: "input_tokens", amount: "600" }];
    const share = structuredClone(entry);
    share.entry_id = "knowledge-production-cross-share";
    share.economic_fact_id = "fact-knowledge-production-cross-share";
    share.scope = "experiment";
    share.knowledge_artifact = null;
    share.attempt_id = "attempt-1";
    share.usage = [{ unit: "input_tokens", amount: "400" }];
    record.resources.entries.push(share);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses the full human effort re-bound to a second attempt under a reworded reason", () => {
    const record = fixture();
    const human = structuredClone(record.resources.entries.find((item) => item.category === "human")!);
    human.entry_id = "human-cross-share";
    human.economic_fact_id = "fact-human-cross-share";
    human.attempt_id = "attempt-2";
    human.money = { kind: "not_applicable", reason: "Operator time logged by hand; no cash value assigned." };
    record.resources.entries.push(human);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses the full amount re-bound to a second attempt with the usage recorded on one side only", () => {
    const record = fixture();
    const entry = record.resources.entries[1];
    entry.usage = [];
    const share = structuredClone(entry);
    share.entry_id = "generation-1-cross-share";
    share.economic_fact_id = "fact-generation-1-cross-share";
    share.attempt_id = "attempt-2";
    share.usage = [{ unit: "input_tokens", amount: "100" }];
    record.resources.entries.push(share);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("accepts a receipt divided across two attempts dividing usage and amount in the same shares", () => {
    const record = splitGeneration(
      { usage: "60", microUsd: "60" },
      { attemptId: "attempt-2", usage: "40", microUsd: "40" },
    );
    expect(refusal(record)).toBe("accepted");
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
    const summary = summarizeResearchExperiment(record);
    expect(summary.usage.input_tokens).toBe("1400");
    expect(summary.full_actual_external_micro_usd).toBe("1002000");
  });

  it("accepts a usage repeated on a second attempt under a separate money evidence", () => {
    const record = splitGeneration(
      { usage: "60", microUsd: "100" },
      { attemptId: "attempt-2", usage: "40", microUsd: "100", evidenceSha: `sha256:${"b".repeat(64)}` },
    );
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a money-only split across attempts recording no usage", () => {
    const record = fixture();
    const entry = record.resources.entries[1];
    entry.usage = [];
    if (entry.money.kind === "external_cost") entry.money.micro_usd = "60";
    const share = structuredClone(entry);
    share.entry_id = "generation-1-cross-share";
    share.economic_fact_id = "fact-generation-1-cross-share";
    share.attempt_id = "attempt-2";
    if (share.money.kind === "external_cost") share.money.micro_usd = "40";
    record.resources.entries.push(share);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts human effort split across attempts under one reason", () => {
    const record = fixture();
    const human = record.resources.entries.find((item) => item.category === "human")!;
    human.usage = [{ unit: "human_ms", amount: "36000" }];
    const share = structuredClone(human);
    share.entry_id = "human-cross-share";
    share.economic_fact_id = "fact-human-cross-share";
    share.attempt_id = "attempt-2";
    share.usage = [{ unit: "human_ms", amount: "24000" }];
    record.resources.entries.push(share);
    expect(refusal(record)).toBe("accepted");
    expect(summarizeResearchExperiment(record).usage.human_ms).toBe("60000");
  });

  it("leaves a same-attempt partial overlap to its own refusal", () => {
    const record = splitGeneration(
      { usage: "60", microUsd: "100" },
      { attemptId: "attempt-1", usage: "40", microUsd: "100" },
    );
    expect(refusal(record)).toBe("accepted");
  });

  it("leaves a full re-binding to a second attempt to its own refusal", () => {
    const record = splitGeneration(
      { usage: "100", microUsd: "100" },
      { attemptId: "attempt-2", usage: "100", microUsd: "100" },
    );
    expect(refusal(record)).toBe("accepted");
  });

  it("leaves an inherited receipt bound to an attempt to the binding refusal", () => {
    const record = fixture();
    const entry = record.resources.entries[0];
    entry.usage = [{ unit: "input_tokens", amount: "600" }];
    const share = structuredClone(entry);
    share.entry_id = "knowledge-production-cross-share";
    share.economic_fact_id = "fact-knowledge-production-cross-share";
    share.attempt_id = "attempt-1";
    share.usage = [{ unit: "input_tokens", amount: "400" }];
    record.resources.entries.push(share);
    expect(refusal(record)).toBe("RESEARCH_INHERITED_COST_BINDING");
  });
});

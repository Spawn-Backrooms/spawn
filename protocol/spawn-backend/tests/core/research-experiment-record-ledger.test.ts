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

describe("research experiment re-bound reclassified economic fact refusals", () => {
  /** Re-bind a fixture entry's receipt to another attempt under fresh ids, with optional reclassification. */
  function rebound(
    index: number,
    attemptId: string | null,
    changes: {
      category?: ResearchExperimentRecord["resources"]["entries"][number]["category"];
      scope?: "experiment" | "inherited_knowledge_production";
      artifact?: { ref: string; sha256: string; version: string } | null;
      basis?: "observed" | "estimated";
      evidenceSha?: string;
    } = {},
  ): ResearchExperimentRecord {
    const record = fixture();
    const entry = structuredClone(record.resources.entries[index]);
    entry.entry_id = `${entry.entry_id}-rebound`;
    entry.economic_fact_id = `${entry.economic_fact_id}-rebound`;
    entry.attempt_id = attemptId;
    if (changes.category) entry.category = changes.category;
    if (changes.scope) entry.scope = changes.scope;
    if (changes.artifact !== undefined) entry.knowledge_artifact = changes.artifact;
    if (entry.money.kind === "external_cost") {
      if (changes.basis) entry.money.basis = changes.basis;
      if (changes.evidenceSha) entry.money.evidence.sha256 = changes.evidenceSha;
    }
    record.resources.entries.push(entry);
    return record;
  }

  const secondArtifact = {
    ref: "second-artifact",
    sha256: `sha256:${"c".repeat(64)}`,
    version: "synthetic-v1",
  };

  it("refuses one economic fact re-bound in full to a second attempt under a second category", () => {
    const record = rebound(1, "attempt-2", { category: "review" });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the inherited production receipt re-bound to an attempt as experiment scope", () => {
    const record = rebound(0, "attempt-1", { scope: "experiment" });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses one economic fact re-bound to a second attempt and credited to a second artifact", () => {
    const record = rebound(1, "attempt-2", { artifact: secondArtifact });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses a shared receipt re-bound to an attempt under a second category", () => {
    const coordination = fixture().resources.entries.findIndex((item) => item.category === "coordination");
    expect(refusal(rebound(coordination, "attempt-1", { category: "review" }))).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses an attempt receipt re-bound as shared and credited to a second artifact", () => {
    expect(refusal(rebound(1, null, { artifact: secondArtifact }))).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the re-binding under a second category when the receipt is re-stated as an estimate", () => {
    const record = rebound(1, "attempt-2", { category: "review", basis: "estimated" });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses the inherited receipt re-bound as an attempt entry under another category", () => {
    const record = rebound(0, "attempt-1", { category: "retrieval", scope: "experiment", artifact: null });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses a human fact re-bound to an attempt and credited to a second artifact under a respelled reason", () => {
    const record = fixture();
    const human = structuredClone(record.resources.entries.find((item) => item.category === "human")!);
    human.entry_id = "human-rebound";
    human.economic_fact_id = "fact-human-rebound";
    human.attempt_id = "attempt-2";
    human.knowledge_artifact = secondArtifact;
    human.money = { kind: "not_applicable", reason: "Human effort is recorded  in\tmilliseconds; this fixture does not impute a cash valuation." };
    record.resources.entries.push(human);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses a transfer re-bound in full to a second attempt under a second category", () => {
    const record = fixture();
    const transfer = structuredClone(record.resources.entries[1]);
    transfer.entry_id = "transfer-1";
    transfer.economic_fact_id = "fact-transfer-1";
    transfer.usage = [];
    if (transfer.money.kind === "external_cost")
      transfer.money = { kind: "internal_transfer", micro_usd: "5000", evidence: transfer.money.evidence };
    record.resources.entries.push(transfer);
    const reboundTransfer = structuredClone(transfer);
    reboundTransfer.entry_id = "transfer-1-rebound";
    reboundTransfer.economic_fact_id = "fact-transfer-1-rebound";
    reboundTransfer.attempt_id = "attempt-2";
    reboundTransfer.category = "review";
    record.resources.entries.push(reboundTransfer);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses a money-only receipt re-bound in full to a second attempt under a second category", () => {
    const record = fixture();
    record.resources.entries[1].usage = [];
    const share = structuredClone(record.resources.entries[1]);
    share.entry_id = "generation-1-rebound";
    share.economic_fact_id = "fact-generation-1-rebound";
    share.attempt_id = "attempt-2";
    share.category = "review";
    record.resources.entries.push(share);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("accepts a receipt divided across two attempts and two categories in the same shares", () => {
    const record = fixture();
    const entry = record.resources.entries[1];
    entry.usage = [{ unit: "input_tokens", amount: "60" }];
    if (entry.money.kind === "external_cost") entry.money.micro_usd = "60";
    const share = structuredClone(entry);
    share.entry_id = "generation-1-share";
    share.economic_fact_id = "fact-generation-1-share";
    share.attempt_id = "attempt-2";
    share.category = "review";
    share.usage = [{ unit: "input_tokens", amount: "40" }];
    if (share.money.kind === "external_cost") share.money.micro_usd = "40";
    record.resources.entries.push(share);
    expect(refusal(record)).toBe("accepted");
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
    const summary = summarizeResearchExperiment(record);
    expect(summary.usage.input_tokens).toBe("1400");
    expect(summary.full_actual_external_micro_usd).toBe("1002000");
  });

  it("accepts a second receipt on another attempt under a second category under its own evidence", () => {
    const record = rebound(1, "attempt-2", { category: "review", evidenceSha: `sha256:${"b".repeat(64)}` });
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts human effort split across attempts and artifacts under one reason", () => {
    const record = fixture();
    const human = record.resources.entries.find((item) => item.category === "human")!;
    human.usage = [{ unit: "human_ms", amount: "36000" }];
    const share = structuredClone(human);
    share.entry_id = "human-share";
    share.economic_fact_id = "fact-human-share";
    share.attempt_id = "attempt-2";
    share.knowledge_artifact = secondArtifact;
    share.usage = [{ unit: "human_ms", amount: "24000" }];
    record.resources.entries.push(share);
    expect(refusal(record)).toBe("accepted");
    expect(summarizeResearchExperiment(record).usage.human_ms).toBe("60000");
  });

  it("leaves a same-attempt re-filing under a second category to its own refusal", () => {
    expect(refusal(rebound(1, "attempt-1", { category: "review" }))).toBe("accepted");
  });

  it("leaves a same-attempt second-artifact crediting to its own refusal", () => {
    expect(refusal(rebound(1, "attempt-1", { artifact: secondArtifact }))).toBe("accepted");
  });

  it("leaves a full re-binding to a second attempt under the same classification to its own refusal", () => {
    expect(refusal(rebound(1, "attempt-2"))).toBe("accepted");
  });

  it("leaves a partial overlap across attempts under a second category to its own refusal", () => {
    const record = fixture();
    const entry = record.resources.entries[1];
    entry.usage = [{ unit: "input_tokens", amount: "60" }];
    const share = structuredClone(entry);
    share.entry_id = "generation-1-share";
    share.economic_fact_id = "fact-generation-1-share";
    share.attempt_id = "attempt-2";
    share.category = "review";
    share.usage = [{ unit: "input_tokens", amount: "40" }];
    record.resources.entries.push(share);
    expect(refusal(record)).toBe("accepted");
  });

  it("leaves an inherited receipt bound to an attempt to the binding refusal", () => {
    expect(refusal(rebound(0, "attempt-1"))).toBe("RESEARCH_INHERITED_COST_BINDING");
  });
});

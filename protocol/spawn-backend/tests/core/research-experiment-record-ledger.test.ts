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

  it("refuses one economic fact listed twice under two minted identities", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[1]),
      entry_id: "generation-1-retry",
      economic_fact_id: "fact-generation-1-retry",
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses one economic fact whose usage rows are listed in another order", () => {
    const record = fixture();
    const entry = record.resources.entries[1];
    entry.usage = [
      { unit: "input_tokens", amount: "100" },
      { unit: "output_tokens", amount: "40" },
    ];
    const retry = structuredClone(entry);
    retry.entry_id = "generation-1-reordered";
    retry.economic_fact_id = "fact-generation-1-reordered";
    retry.usage = [...retry.usage].reverse();
    record.resources.entries.push(retry);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses the same receipt under an alias source reference", () => {
    const record = fixture();
    const retry = structuredClone(record.resources.entries[1]);
    retry.entry_id = "generation-1-mirror";
    retry.economic_fact_id = "fact-generation-1-mirror";
    retry.source = { ...retry.source, ref: "source-generation-1-mirror", version: "v2" };
    record.resources.entries.push(retry);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the inherited production cost listed twice", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[0]),
      entry_id: "knowledge-production-retry",
      economic_fact_id: "fact-knowledge-production-retry",
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("accepts a second receipt for the same amount under its own source", () => {
    const record = fixture();
    const second = structuredClone(record.resources.entries[1]);
    second.entry_id = "generation-1-second";
    second.economic_fact_id = "fact-generation-1-second";
    second.source = { ...second.source, sha256: `sha256:${"a".repeat(64)}` };
    if (second.money.kind === "external_cost")
      second.money = { ...second.money, evidence: { ...second.money.evidence, sha256: `sha256:${"b".repeat(64)}` } };
    record.resources.entries.push(second);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts the same receipt split across two attempts", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[1]),
      entry_id: "generation-1-split",
      economic_fact_id: "fact-generation-1-split",
      attempt_id: "attempt-2",
    });
    expect(refusal(record)).toBe("accepted");
  });

  it("keeps the duplicate entry refusal ahead of the duplicate fact refusal", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[1]),
      economic_fact_id: "fact-generation-1-retry",
    });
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

  // Attempt-4 becomes an attempt that never started: no timestamps,
  // missing measurements, excluded from the analysis. Its generation
  // entry (100 input tokens, observed cost) is left bound to it unless
  // a case rebinds or empties it.
  function unstartedRecord(status: "not_started" | "unknown"): ResearchExperimentRecord {
    const record = fixture();
    const attempt = record.attempts[3];
    attempt.status = status;
    attempt.started_at = null;
    attempt.ended_at = null;
    attempt.measurements = attempt.measurements.map((item) => ({
      endpoint_id: item.endpoint_id,
      observation: { status: "missing" as const, reason: "attempt did not run" },
    }));
    const analysis = record.analyses[0];
    analysis.included_attempt_ids = analysis.included_attempt_ids.filter((id) => id !== attempt.attempt_id);
    analysis.excluded_attempts.push({ attempt_id: attempt.attempt_id, reason: "attempt did not run" });
    return record;
  }

  it("refuses resource usage bound to an attempt that never started", () => {
    const record = unstartedRecord("not_started");
    expect(refusal(record)).toBe("RESEARCH_UNSTARTED_RESOURCE_USAGE");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_UNSTARTED_RESOURCE_USAGE");
  });

  it("accepts the same consumption as a shared entry or a money-only entry", () => {
    const shared = unstartedRecord("not_started");
    shared.resources.entries.find((item) => item.entry_id === "generation-4")!.attempt_id = null;
    expect(refusal(shared)).toBe("accepted");
    expect(summarizeResearchExperiment(shared).full_actual_external_micro_usd)
      .toBe(summarizeResearchExperiment(fixture()).full_actual_external_micro_usd);
    const moneyOnly = unstartedRecord("not_started");
    moneyOnly.resources.entries.find((item) => item.entry_id === "generation-4")!.usage = [];
    expect(refusal(moneyOnly)).toBe("accepted");
  });

  it("accepts resource usage bound to an unknown attempt, whose dispatch may have happened", () => {
    expect(refusal(unstartedRecord("unknown"))).toBe("accepted");
  });

  it("refuses human_ms usage filed outside the human category", () => {
    const record = fixture();
    // The fixture's human entry (60000 human_ms) is refiled as "other"
    // and human coverage declared not applicable, so the record would
    // report human_ms consumption beside a claim of no human effort.
    record.resources.entries.find((item) => item.entry_id === "human")!.category = "other";
    record.resources.coverage.find((item) => item.category === "human")!.status = "not_applicable";
    record.resources.coverage.find((item) => item.category === "other")!.status = "recorded";
    expect(refusal(record)).toBe("RESEARCH_HUMAN_EFFORT_MISFILED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_HUMAN_EFFORT_MISFILED");
  });

  it("refuses human_ms usage appended to a generation entry", () => {
    const record = fixture();
    record.resources.entries = record.resources.entries.filter((item) => item.entry_id !== "human");
    record.resources.entries.find((item) => item.entry_id === "generation-1")!.usage
      .push({ unit: "human_ms", amount: "60000" });
    record.resources.coverage.find((item) => item.category === "human")!.status = "not_applicable";
    expect(refusal(record)).toBe("RESEARCH_HUMAN_EFFORT_MISFILED");
  });

  it("accepts paid human effort recorded in the human entry", () => {
    const record = fixture();
    const human = record.resources.entries.find((item) => item.entry_id === "human")!;
    human.money = { kind: "external_cost", micro_usd: "5000", basis: "observed", evidence: human.source };
    expect(refusal(record)).toBe("accepted");
    expect(summarizeResearchExperiment(record).full_actual_external_micro_usd).toBe("1007000");
    expect(summarizeResearchExperiment(record).usage.human_ms).toBe("60000");
  });

  it("still refuses a transfer annotation carrying human_ms as duplicated usage", () => {
    const record = fixture();
    const human = record.resources.entries.find((item) => item.entry_id === "human")!;
    human.category = "other";
    human.money = { kind: "internal_transfer", micro_usd: "5000", evidence: human.source };
    record.resources.coverage.find((item) => item.category === "human")!.status = "not_applicable";
    record.resources.coverage.find((item) => item.category === "other")!.status = "recorded";
    expect(refusal(record)).toBe("RESEARCH_TRANSFER_DUPLICATES_USAGE");
  });

  it("refuses production serving evidence while generation cost is declared not applicable", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["production_serving"];
    record.resources.entries = record.resources.entries.filter((item) => item.category !== "generation");
    record.resources.coverage.find((item) => item.category === "generation")!.status = "not_applicable";
    expect(refusal(record)).toBe("RESEARCH_SERVING_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_SERVING_COST_UNACCOUNTED");
  });

  it("refuses production serving evidence when every generation entry declares its money not applicable", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["production_serving"];
    for (const entry of record.resources.entries)
      if (entry.category === "generation")
        entry.money = { kind: "not_applicable", reason: "Serving cost declared not applicable." };
    expect(refusal(record)).toBe("RESEARCH_SERVING_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_SERVING_COST_UNACCOUNTED");
  });

  it("accepts production serving evidence with generation cost recorded or unresolved", () => {
    const recorded = fixture();
    recorded.evidence_mode = "observed";
    for (const attempt of recorded.attempts) attempt.evidence_classes = ["production_serving"];
    expect(refusal(recorded)).toBe("accepted");
    expect(summarizeResearchExperiment(recorded).full_actual_external_micro_usd).toBe("1002000");
    const unresolved = fixture();
    unresolved.evidence_mode = "observed";
    for (const attempt of unresolved.attempts) attempt.evidence_classes = ["production_serving"];
    for (const entry of unresolved.resources.entries)
      if (entry.category === "generation")
        entry.money = { kind: "unknown", reason: "Serving bill unresolved." };
    expect(refusal(unresolved)).toBe("accepted");
    expect(summarizeResearchExperiment(unresolved).full_actual_external_micro_usd).toBeNull();
    expect(summarizeResearchExperiment(unresolved).usage.input_tokens).toBe("1400");
  });

  it("keeps provider and transfer refusals ahead of the serving refusal", () => {
    const both = fixture();
    both.evidence_mode = "observed";
    for (const attempt of both.attempts) attempt.evidence_classes = ["real_provider", "production_serving"];
    both.resources.entries = both.resources.entries.filter((item) => item.category !== "generation");
    both.resources.coverage.find((item) => item.category === "generation")!.status = "not_applicable";
    expect(refusal(both)).toBe("RESEARCH_PROVIDER_COST_UNACCOUNTED");
    const transfer = fixture();
    transfer.evidence_mode = "observed";
    for (const attempt of transfer.attempts) attempt.evidence_classes = ["production_serving"];
    transfer.resources.entries = transfer.resources.entries.filter((item) => item.category !== "generation");
    transfer.resources.coverage.find((item) => item.category === "generation")!.status = "not_applicable";
    const coordination = transfer.resources.entries.find((item) => item.entry_id === "coordination")!;
    coordination.money = { kind: "internal_transfer", micro_usd: "5000", evidence: coordination.source };
    expect(refusal(transfer)).toBe("RESEARCH_TRANSFER_DUPLICATES_USAGE");
  });

  it("refuses provider generation accounted only by zero-amount entries with no usage", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["real_provider"];
    // Every generation entry keeps an observed external_cost kind but
    // records neither consumption nor an amount: presence alone must
    // not account provider generation in a complete actual total.
    for (const entry of record.resources.entries)
      if (entry.category === "generation") {
        entry.usage = [];
        entry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: entry.source };
      }
    expect(refusal(record)).toBe("RESEARCH_RECORDED_RESOURCE_ZERO");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_RECORDED_RESOURCE_ZERO");
  });

  it("refuses recorded coverage backed only by zero usage", () => {
    const storage = fixture();
    const storageEntry = storage.resources.entries.find((item) => item.entry_id === "storage")!;
    storageEntry.usage = [{ unit: "storage_byte_seconds", amount: "0" }];
    storageEntry.money = { kind: "not_applicable", reason: "Storage measured at zero." };
    expect(refusal(storage)).toBe("RESEARCH_RECORDED_RESOURCE_ZERO");
    const human = fixture();
    human.resources.entries.find((item) => item.entry_id === "human")!.usage =
      [{ unit: "human_ms", amount: "0" }];
    expect(refusal(human)).toBe("RESEARCH_RECORDED_RESOURCE_ZERO");
  });

  it("accepts recorded coverage with positive usage or a positive amount", () => {
    // A zero provider price beside positive token usage is an honest
    // free-tier filing: the usage is the recorded substance.
    const freeTier = fixture();
    freeTier.evidence_mode = "observed";
    for (const attempt of freeTier.attempts) attempt.evidence_classes = ["real_provider"];
    for (const entry of freeTier.resources.entries)
      if (entry.category === "generation")
        entry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: entry.source };
    expect(refusal(freeTier)).toBe("accepted");
    const summary = summarizeResearchExperiment(freeTier);
    expect(summary.usage.input_tokens).toBe("1400");
    expect(summary.full_actual_external_micro_usd).toBe("1000");
    // A positive amount without usage rows is recorded substance too.
    const amountOnly = fixture();
    amountOnly.resources.entries.find((item) => item.entry_id === "storage")!.usage = [];
    expect(refusal(amountOnly)).toBe("accepted");
  });

  it("accepts a zero entry under unknown coverage and beside a positive entry", () => {
    const unknown = fixture();
    const storageEntry = unknown.resources.entries.find((item) => item.entry_id === "storage")!;
    storageEntry.usage = [{ unit: "storage_byte_seconds", amount: "0" }];
    storageEntry.money = { kind: "not_applicable", reason: "Storage measured at zero." };
    unknown.resources.coverage.find((item) => item.category === "storage")!.status = "unknown";
    expect(refusal(unknown)).toBe("accepted");
    expect(summarizeResearchExperiment(unknown).full_actual_external_micro_usd).toBeNull();
    const beside = fixture();
    beside.resources.coverage.find((item) => item.category === "proof")!.status = "recorded";
    const zeroProof = structuredClone(beside.resources.entries[0]);
    zeroProof.entry_id = "proof-zero-entry";
    zeroProof.economic_fact_id = "proof-zero-fact";
    zeroProof.attempt_id = null;
    zeroProof.category = "proof";
    zeroProof.scope = "experiment";
    zeroProof.knowledge_artifact = null;
    zeroProof.usage = [{ unit: "cpu_ms", amount: "0" }];
    zeroProof.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: zeroProof.source };
    beside.resources.entries.push(zeroProof);
    expect(refusal(beside)).toBe("RESEARCH_RECORDED_RESOURCE_ZERO");
    const positiveProof = structuredClone(zeroProof);
    positiveProof.entry_id = "proof-positive-entry";
    positiveProof.economic_fact_id = "proof-positive-fact";
    positiveProof.usage = [{ unit: "cpu_ms", amount: "10" }];
    beside.resources.entries.push(positiveProof);
    expect(refusal(beside)).toBe("accepted");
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

  it("refuses real provider evidence when only inherited cost accounts generation", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["real_provider"];
    for (const entry of record.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment")
        entry.money = { kind: "not_applicable", reason: "Provider cost declared not applicable." };
    expect(refusal(record)).toBe("RESEARCH_PROVIDER_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_PROVIDER_COST_UNACCOUNTED");
  });

  it("refuses real provider evidence when recorded generation rests on inherited cost alone", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["real_provider"];
    record.resources.entries = record.resources.entries.filter(
      (item) => !(item.category === "generation" && item.scope === "experiment"),
    );
    expect(refusal(record)).toBe("RESEARCH_PROVIDER_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses production serving evidence when only inherited cost accounts generation", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["production_serving"];
    for (const entry of record.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment")
        entry.money = { kind: "not_applicable", reason: "Serving cost declared not applicable." };
    expect(refusal(record)).toBe("RESEARCH_SERVING_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_SERVING_COST_UNACCOUNTED");
  });

  it("accepts provider and serving evidence with experiment generation recorded or unresolved", () => {
    const provider = fixture();
    provider.evidence_mode = "observed";
    for (const attempt of provider.attempts) attempt.evidence_classes = ["real_provider"];
    expect(refusal(provider)).toBe("accepted");
    expect(summarizeResearchExperiment(provider).full_actual_external_micro_usd).toBe("1002000");
    const unresolved = fixture();
    unresolved.evidence_mode = "observed";
    for (const attempt of unresolved.attempts) attempt.evidence_classes = ["production_serving"];
    for (const entry of unresolved.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment")
        entry.money = { kind: "unknown", reason: "Serving bill unresolved." };
    expect(refusal(unresolved)).toBe("accepted");
    expect(summarizeResearchExperiment(unresolved).full_actual_external_micro_usd).toBeNull();
    const local = fixture();
    for (const entry of local.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment")
        entry.money = { kind: "not_applicable", reason: "Local generation; no external cost." };
    expect(refusal(local)).toBe("accepted");
    expect(summarizeResearchExperiment(local).full_actual_external_micro_usd).toBe("1001000");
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

  it("refuses real provider evidence accounted only by zero-consumption generation entries", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["real_provider"];
    for (const entry of record.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment") {
        entry.usage = [
          { unit: "input_tokens", amount: "0" },
          { unit: "output_tokens", amount: "0" },
          { unit: "requests", amount: "0" },
        ];
        entry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: entry.source };
      }
    expect(refusal(record)).toBe("RESEARCH_PROVIDER_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_PROVIDER_COST_UNACCOUNTED");
  });

  it("refuses production serving evidence accounted only by zero-consumption generation entries", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["production_serving"];
    for (const entry of record.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment") {
        entry.usage = [{ unit: "storage_byte_seconds", amount: "5000" }];
        entry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: entry.source };
      }
    expect(refusal(record)).toBe("RESEARCH_SERVING_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_SERVING_COST_UNACCOUNTED");
  });

  it("refuses real provider evidence when one started attempt is accounted only by zero consumption", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["real_provider"];
    record.resources.entries = record.resources.entries.filter((item) => item.entry_id !== "knowledge-production");
    const zero = record.resources.entries.find((item) => item.entry_id === "generation-2")!;
    zero.usage = [{ unit: "input_tokens", amount: "0" }];
    zero.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: zero.source };
    expect(refusal(record)).toBe("RESEARCH_PROVIDER_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("accepts provider and serving zero bills beside recorded consumption or a positive amount", () => {
    const zeroBill = fixture();
    zeroBill.evidence_mode = "observed";
    for (const attempt of zeroBill.attempts) attempt.evidence_classes = ["real_provider"];
    for (const entry of zeroBill.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment")
        entry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: entry.source };
    expect(refusal(zeroBill)).toBe("accepted");
    expect(summarizeResearchExperiment(zeroBill).full_actual_external_micro_usd).toBe("1001000");
    const dispatched = fixture();
    dispatched.evidence_mode = "observed";
    for (const attempt of dispatched.attempts) attempt.evidence_classes = ["production_serving"];
    for (const entry of dispatched.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment") {
        entry.usage = [{ unit: "requests", amount: "1" }, { unit: "input_tokens", amount: "0" }];
        entry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: entry.source };
      }
    expect(refusal(dispatched)).toBe("accepted");
    const billed = fixture();
    billed.evidence_mode = "observed";
    for (const attempt of billed.attempts) attempt.evidence_classes = ["real_provider"];
    for (const entry of billed.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment") {
        entry.usage = [{ unit: "input_tokens", amount: "0" }];
        entry.money = { kind: "external_cost", micro_usd: "700", basis: "observed", evidence: entry.source };
      }
    expect(refusal(billed)).toBe("accepted");
    const unresolved = fixture();
    unresolved.evidence_mode = "observed";
    for (const attempt of unresolved.attempts) attempt.evidence_classes = ["production_serving"];
    for (const entry of unresolved.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment") {
        entry.usage = [{ unit: "wall_ms", amount: "0" }];
        entry.money = { kind: "unknown", reason: "Serving bill unresolved." };
      }
    expect(refusal(unresolved)).toBe("accepted");
    expect(summarizeResearchExperiment(unresolved).full_actual_external_micro_usd).toBeNull();
  });

  it("keeps the provider refusal ahead of the serving refusal for zero-consumption accounting", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["real_provider", "production_serving"];
    for (const entry of record.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment") {
        entry.usage = [{ unit: "requests", amount: "0" }];
        entry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: entry.source };
      }
    expect(refusal(record)).toBe("RESEARCH_PROVIDER_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses recorded storage coverage backed only by generic compute usage", () => {
    const record = fixture();
    const storageEntry = record.resources.entries.find((item) => item.entry_id === "storage")!;
    storageEntry.usage = [{ unit: "cpu_ms", amount: "5000" }];
    storageEntry.money = { kind: "not_applicable", reason: "Local storage." };
    expect(refusal(record)).toBe("RESEARCH_RECORDED_DIMENSION_MISSING");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_RECORDED_DIMENSION_MISSING");
  });

  it("refuses recorded human coverage backed only by zero human_ms beside generic usage", () => {
    const record = fixture();
    record.resources.entries.find((item) => item.entry_id === "human")!.usage = [
      { unit: "human_ms", amount: "0" },
      { unit: "cpu_ms", amount: "5000" },
    ];
    expect(refusal(record)).toBe("RESEARCH_RECORDED_DIMENSION_MISSING");
    const requests = fixture();
    const humanEntry = requests.resources.entries.find((item) => item.entry_id === "human")!;
    humanEntry.usage = [
      { unit: "human_ms", amount: "0" },
      { unit: "requests", amount: "2" },
    ];
    humanEntry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: humanEntry.source };
    expect(refusal(requests)).toBe("RESEARCH_RECORDED_DIMENSION_MISSING");
    // Non-canonical zero spellings are still zero substance and
    // cannot credit recorded coverage: main's parse stage refuses a
    // non-canonical amount ("00", "0.0") as RESEARCH_RECORD_INVALID
    // before the domain dimension check, so the refusal lands there.
    for (const zero of ["00", "0.0"]) {
      const spelled = fixture();
      spelled.resources.entries.find((item) => item.entry_id === "human")!.usage = [
        { unit: "human_ms", amount: zero },
        { unit: "cpu_ms", amount: "5000" },
      ];
      expect(refusal(spelled)).toBe("RESEARCH_RECORD_INVALID");
      expect(researchExperimentRecord.safeParse(spelled).success).toBe(false);
    }
    const zeroFee = fixture();
    const zeroFeeEntry = zeroFee.resources.entries.find((item) => item.entry_id === "human")!;
    zeroFeeEntry.usage = [{ unit: "human_ms", amount: "0" }];
    zeroFeeEntry.money = { kind: "external_cost", micro_usd: "00", basis: "observed", evidence: zeroFeeEntry.source };
    // Same parse-stage refusal as the spelled usage zeros above.
    expect(refusal(zeroFee)).toBe("RESEARCH_RECORD_INVALID");
  });

  it("accepts recorded human and storage coverage with dimension or amount substance", () => {
    // A positive external amount is recorded substance without the
    // defining unit: a paid storage bill and a human fee both stay
    // accepted, as does positive defining-unit usage beside
    // not_applicable money (zero-cost storage, unpaid human effort).
    const paidStorage = fixture();
    paidStorage.resources.entries.find((item) => item.entry_id === "storage")!.usage =
      [{ unit: "cpu_ms", amount: "5000" }];
    expect(refusal(paidStorage)).toBe("accepted");
    const fee = fixture();
    const humanEntry = fee.resources.entries.find((item) => item.entry_id === "human")!;
    humanEntry.usage = [{ unit: "human_ms", amount: "0" }];
    humanEntry.money = { kind: "external_cost", micro_usd: "5000", basis: "observed", evidence: humanEntry.source };
    expect(refusal(fee)).toBe("accepted");
    expect(summarizeResearchExperiment(fee).full_actual_external_micro_usd).toBe("1007000");
    const freeStorage = fixture();
    freeStorage.resources.entries.find((item) => item.entry_id === "storage")!.money =
      { kind: "not_applicable", reason: "Local storage." };
    expect(refusal(freeStorage)).toBe("accepted");
  });

  it("accepts generic-unit entries under unknown coverage and beside a dimension entry", () => {
    const unknown = fixture();
    const storageEntry = unknown.resources.entries.find((item) => item.entry_id === "storage")!;
    storageEntry.usage = [{ unit: "cpu_ms", amount: "5000" }];
    storageEntry.money = { kind: "not_applicable", reason: "Local storage." };
    unknown.resources.coverage.find((item) => item.category === "storage")!.status = "unknown";
    expect(refusal(unknown)).toBe("accepted");
    expect(summarizeResearchExperiment(unknown).full_actual_external_micro_usd).toBeNull();
    const beside = fixture();
    beside.resources.entries.push({
      ...beside.resources.entries.find((item) => item.entry_id === "human")!,
      entry_id: "human-compute",
      economic_fact_id: "fact-human-compute",
      usage: [
        { unit: "human_ms", amount: "0" },
        { unit: "cpu_ms", amount: "5000" },
      ],
    });
    expect(refusal(beside)).toBe("accepted");
    // Generation has no single defining unit: cpu-only native
    // generation beside not_applicable money stays recorded.
    const native = fixture();
    for (const entry of native.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment") {
        entry.usage = [{ unit: "cpu_ms", amount: "9000" }];
        entry.money = { kind: "not_applicable", reason: "Local generation." };
      }
    expect(refusal(native)).toBe("accepted");
  });

  it("refuses recorded generation coverage backed only by storage-dimension usage", () => {
    const record = fixture();
    // Every generation entry records only storage consumption beside
    // not_applicable money: no generation quantity is recorded, yet
    // presence alone credits recorded coverage on the base validator
    // while the summary reports a complete actual total.
    for (const entry of record.resources.entries)
      if (entry.category === "generation") {
        entry.usage = [{ unit: "storage_byte_seconds", amount: "5000" }];
        entry.money = { kind: "not_applicable", reason: "Storage only." };
      }
    expect(refusal(record)).toBe("RESEARCH_GENERATION_SUBSTANCE_MISSING");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_GENERATION_SUBSTANCE_MISSING");
  });

  it("refuses recorded generation coverage with storage usage beside zero generation usage and a zero amount", () => {
    const record = fixture();
    for (const entry of record.resources.entries)
      if (entry.category === "generation") {
        entry.usage = [
          { unit: "storage_byte_seconds", amount: "5000" },
          { unit: "cpu_ms", amount: "0" },
        ];
        entry.money = { kind: "external_cost", micro_usd: "0", basis: "observed", evidence: entry.source };
      }
    expect(refusal(record)).toBe("RESEARCH_GENERATION_SUBSTANCE_MISSING");
  });

  it("accepts recorded generation coverage with generation-dimension, amount or unknown-money substance", () => {
    // Positive generation-dimension usage beside not_applicable money
    // is recorded substance (free local generation).
    const native = fixture();
    for (const entry of native.resources.entries)
      if (entry.category === "generation") {
        entry.usage = [{ unit: "cpu_ms", amount: "9000" }];
        entry.money = { kind: "not_applicable", reason: "Local generation." };
      }
    expect(refusal(native)).toBe("accepted");
    // A positive external amount is recorded substance even when the
    // usage rows carry only another dimension.
    const paid = fixture();
    for (const entry of paid.resources.entries)
      if (entry.category === "generation") {
        entry.usage = [{ unit: "storage_byte_seconds", amount: "5000" }];
        entry.money = { kind: "external_cost", micro_usd: "5000", basis: "observed", evidence: entry.source };
      }
    expect(refusal(paid)).toBe("accepted");
    // Unknown money stays accepted: the summary reports no complete
    // total beside it.
    const unresolved = fixture();
    for (const entry of unresolved.resources.entries)
      if (entry.category === "generation") {
        entry.usage = [{ unit: "storage_byte_seconds", amount: "5000" }];
        entry.money = { kind: "unknown", reason: "provider bill unresolved" };
      }
    expect(refusal(unresolved)).toBe("accepted");
    expect(summarizeResearchExperiment(unresolved).full_actual_external_micro_usd).toBeNull();
    // Storage-dimension usage under unknown coverage stays accepted.
    const unknown = fixture();
    for (const entry of unknown.resources.entries)
      if (entry.category === "generation") {
        entry.usage = [{ unit: "storage_byte_seconds", amount: "5000" }];
        entry.money = { kind: "not_applicable", reason: "Storage only." };
      }
    unknown.resources.coverage.find((item) => item.category === "generation")!.status = "unknown";
    expect(refusal(unknown)).toBe("accepted");
    expect(summarizeResearchExperiment(unknown).full_actual_external_micro_usd).toBeNull();
    // A storage-dimension generation entry beside entries recording
    // generation stays accepted.
    const beside = fixture();
    beside.resources.entries.push({
      ...beside.resources.entries.find((item) => item.entry_id === "generation-1")!,
      entry_id: "generation-storage",
      economic_fact_id: "fact-generation-storage",
      attempt_id: null,
      usage: [{ unit: "storage_byte_seconds", amount: "5000" }],
      money: { kind: "not_applicable", reason: "Storage only." },
    });
    expect(refusal(beside)).toBe("accepted");
  });

  it("refuses storage declared not applicable while another category records storage usage", () => {
    const record = fixture();
    // The fixture's storage entry is refiled as "other" and storage
    // coverage declared not applicable, so the record would report
    // storage_byte_seconds consumption beside a complete actual total
    // while claiming no storage was involved.
    record.resources.entries.find((item) => item.entry_id === "storage")!.category = "other";
    record.resources.coverage.find((item) => item.category === "storage")!.status = "not_applicable";
    record.resources.coverage.find((item) => item.category === "other")!.status = "recorded";
    expect(refusal(record)).toBe("RESEARCH_STORAGE_COVERAGE_CONTRADICTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_STORAGE_COVERAGE_CONTRADICTED");
  });

  it("refuses storage declared not applicable while a generation entry records storage usage", () => {
    const record = fixture();
    record.resources.entries = record.resources.entries.filter((item) => item.entry_id !== "storage");
    record.resources.entries.find((item) => item.entry_id === "generation-1")!.usage
      .push({ unit: "storage_byte_seconds", amount: "5000" });
    record.resources.coverage.find((item) => item.category === "storage")!.status = "not_applicable";
    expect(refusal(record)).toBe("RESEARCH_STORAGE_COVERAGE_CONTRADICTED");
  });

  it("accepts storage usage filed under another category beside recorded or unknown storage coverage", () => {
    // An entry may record several dimensions at once: storage usage
    // on a generation entry beside recorded storage coverage stays
    // accepted and sums into the reported usage.
    const beside = fixture();
    beside.resources.entries.find((item) => item.entry_id === "generation-1")!.usage
      .push({ unit: "storage_byte_seconds", amount: "5000" });
    expect(refusal(beside)).toBe("accepted");
    const summary = summarizeResearchExperiment(beside);
    expect(summary.usage.storage_byte_seconds).toBe("5001");
    expect(summary.full_actual_external_micro_usd).toBe("1002000");
    // The refiled shape under honest unknown storage coverage stays
    // accepted with no complete total.
    const unknown = fixture();
    unknown.resources.entries.find((item) => item.entry_id === "storage")!.category = "other";
    unknown.resources.coverage.find((item) => item.category === "storage")!.status = "unknown";
    unknown.resources.coverage.find((item) => item.category === "other")!.status = "recorded";
    expect(refusal(unknown)).toBe("accepted");
    expect(summarizeResearchExperiment(unknown).full_actual_external_micro_usd).toBeNull();
    // A zero storage row records no consumption and stays
    // consistent with a not-applicable declaration.
    const zero = fixture();
    zero.resources.entries = zero.resources.entries.filter((item) => item.entry_id !== "storage");
    zero.resources.entries.find((item) => item.entry_id === "generation-1")!.usage
      .push({ unit: "storage_byte_seconds", amount: "0" });
    zero.resources.coverage.find((item) => item.category === "storage")!.status = "not_applicable";
    expect(refusal(zero)).toBe("accepted");
    expect(summarizeResearchExperiment(zero).usage.storage_byte_seconds).toBe("0");
    // Storage declared not applicable with no storage usage anywhere
    // stays accepted.
    const absent = fixture();
    absent.resources.entries = absent.resources.entries.filter((item) => item.entry_id !== "storage");
    absent.resources.coverage.find((item) => item.category === "storage")!.status = "not_applicable";
    expect(refusal(absent)).toBe("accepted");
    expect(summarizeResearchExperiment(absent).full_actual_external_micro_usd).toBe("1001900");
  });

  it("refuses a provider attempt whose generation entry is missing beside other attempts' entries", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["real_provider"];
    record.resources.entries = record.resources.entries.filter(
      (item) => !(item.category === "generation" && item.attempt_id === "attempt-4"),
    );
    expect(refusal(record)).toBe("RESEARCH_PROVIDER_COST_UNACCOUNTED");
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_PROVIDER_COST_UNACCOUNTED");
    const parsed = researchExperimentRecord.safeParse(record);
    expect(parsed.success).toBe(false);
    if (!parsed.success)
      expect(parsed.error.issues.some((issue) =>
        (issue as { params?: { researchCode?: unknown } }).params?.researchCode ===
          "RESEARCH_PROVIDER_COST_UNACCOUNTED")).toBe(true);
  });

  it("refuses a serving attempt whose generation money is declared not applicable", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts) attempt.evidence_classes = ["production_serving"];
    record.resources.entries.find(
      (item) => item.category === "generation" && item.attempt_id === "attempt-4",
    )!.money = { kind: "not_applicable", reason: "declared away" };
    expect(refusal(record)).toBe("RESEARCH_SERVING_COST_UNACCOUNTED");
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_SERVING_COST_UNACCOUNTED");
  });

  it("refuses provider attempts accounted only by an entry bound to an attempt that never started", () => {
    const record = fixture();
    record.evidence_mode = "observed";
    for (const attempt of record.attempts.slice(0, 3)) attempt.evidence_classes = ["real_provider"];
    const unstarted = record.attempts[3];
    unstarted.status = "not_started";
    unstarted.started_at = null;
    unstarted.ended_at = null;
    unstarted.evidence_classes = [];
    unstarted.evidence = [];
    for (const measurement of unstarted.measurements)
      measurement.observation = { status: "missing", reason: "never started" };
    for (const analysis of record.analyses) {
      analysis.included_attempt_ids = analysis.included_attempt_ids.filter((item) => item !== "attempt-4");
      analysis.excluded_attempts.push({ attempt_id: "attempt-4", reason: "never started" });
    }
    for (const entry of record.resources.entries)
      if (entry.category === "generation" && entry.scope === "experiment" && entry.attempt_id !== "attempt-4")
        entry.money = { kind: "not_applicable", reason: "declared away" };
    record.resources.entries.find(
      (item) => item.category === "generation" && item.attempt_id === "attempt-4",
    )!.usage = [];
    expect(refusal(record)).toBe("RESEARCH_PROVIDER_COST_UNACCOUNTED");
  });

  it("accepts shared generation entries and attempts that never started", () => {
    const shared = fixture();
    shared.evidence_mode = "observed";
    for (const attempt of shared.attempts) attempt.evidence_classes = ["real_provider"];
    shared.resources.entries = shared.resources.entries.filter(
      (item) => !(item.category === "generation" && item.scope === "experiment" && item.attempt_id !== "attempt-1"),
    );
    const sharedEntry = shared.resources.entries.find(
      (item) => item.category === "generation" && item.attempt_id === "attempt-1",
    )!;
    sharedEntry.attempt_id = null;
    if (sharedEntry.money.kind === "external_cost") sharedEntry.money.micro_usd = "1000";
    expect(refusal(shared)).toBe("accepted");
    expect(summarizeResearchExperiment(shared).full_actual_external_micro_usd).toBe("1002000");

    const unresolved = fixture();
    unresolved.evidence_mode = "observed";
    for (const attempt of unresolved.attempts) attempt.evidence_classes = ["real_provider"];
    unresolved.resources.entries.find(
      (item) => item.category === "generation" && item.attempt_id === "attempt-4",
    )!.money = { kind: "unknown", reason: "provider bill unresolved" };
    expect(refusal(unresolved)).toBe("accepted");
    expect(summarizeResearchExperiment(unresolved).full_actual_external_micro_usd).toBeNull();

    const unstarted = fixture();
    unstarted.evidence_mode = "observed";
    for (const attempt of unstarted.attempts.slice(0, 3)) attempt.evidence_classes = ["real_provider"];
    const idle = unstarted.attempts[3];
    idle.status = "not_started";
    idle.started_at = null;
    idle.ended_at = null;
    idle.evidence_classes = [];
    idle.evidence = [];
    for (const measurement of idle.measurements)
      measurement.observation = { status: "missing", reason: "never started" };
    for (const analysis of unstarted.analyses) {
      analysis.included_attempt_ids = analysis.included_attempt_ids.filter((item) => item !== "attempt-4");
      analysis.excluded_attempts.push({ attempt_id: "attempt-4", reason: "never started" });
    }
    unstarted.resources.entries = unstarted.resources.entries.filter(
      (item) => !(item.category === "generation" && item.attempt_id === "attempt-4"),
    );
    expect(refusal(unstarted)).toBe("accepted");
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

  it("refuses the same receipt re-listed as an estimate", () => {
    const record = relistedEstimate();
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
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

  it("refuses one execution listed twice under two attempt IDs", () => {
    const record = fixture();
    const source = record.attempts[0];
    const relisted = record.attempts[2];
    relisted.evidence = source.evidence.map((item, i) => ({ ...item, ref: `attempt-evidence-relisted-${i}`, version: "relisted-v1" }));
    relisted.measurements = source.measurements.map((item) => item.observation.status === "observed"
      ? { endpoint_id: item.endpoint_id, observation: { status: "observed" as const, value: item.observation.value, evidence: { ...item.observation.evidence, ref: "measurement-relisted", version: "relisted-v1" } } }
      : item);
    relisted.status_reason = "The first execution re-listed under a second attempt id.";
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ATTEMPT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ATTEMPT");
  });

  it("refuses a re-listed execution even when its timestamps shift", () => {
    const record = fixture();
    const source = record.attempts[0];
    const relisted = record.attempts[2];
    relisted.evidence = structuredClone(source.evidence);
    relisted.measurements = structuredClone(source.measurements);
    relisted.started_at = "2026-11-23T01:00:30.000Z";
    relisted.ended_at = "2026-11-23T01:01:30.000Z";
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ATTEMPT");
  });

  it("accepts a genuine rerun carrying its own evidence", () => {
    const record = fixture();
    const rerun = record.attempts[2];
    rerun.measurements[0].observation = { status: "observed", value: 1, evidence: rerun.measurements[0].observation.status === "observed" ? rerun.measurements[0].observation.evidence : rerun.evidence[0] };
    expect(refusal(record)).toBe("accepted");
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
        measurements: [{ endpoint_id: "transfer-success", observation: { status: "missing", reason: "Not started." } }],
      });
      record.assignments[0].attempt_ids.push(`attempt-${n}`);
      record.analyses[0].excluded_attempts.push({ attempt_id: `attempt-${n}`, reason: "Planned." });
    }
    expect(refusal(register(record))).toBe("accepted");
  });

  it("refuses an incomplete ledger before a re-listed execution", () => {
    const record = fixture();
    record.attempts[2].evidence = structuredClone(record.attempts[0].evidence);
    record.attempts[2].measurements = structuredClone(record.attempts[0].measurements);
    record.attempts = record.attempts.filter((item) => item.attempt_id !== "attempt-2");
    expect(refusal(register(record))).toBe("RESEARCH_ATTEMPT_LEDGER_INCOMPLETE");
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

describe("research experiment decisive finding refusals", () => {
  it("refuses a positive finding whose interval never rises above zero under higher_is_better", () => {
    const record = fixture();
    record.analyses[0].finding = "positive";
    expect(refusal(record)).toBe("RESEARCH_DECISIVE_FINDING_CONTRADICTED");
  });

  it("refuses a decisive finding carried by a zero-width zero interval", () => {
    const record = fixture();
    record.analyses[0].estimate = 0;
    record.analyses[0].uncertainty = { kind: "interval", lower: 0, upper: 0, level: 0.95 };
    record.analyses[0].finding = "positive";
    expect(refusal(record)).toBe("RESEARCH_DECISIVE_FINDING_CONTRADICTED");
    record.analyses[0].finding = "negative";
    expect(refusal(record)).toBe("RESEARCH_DECISIVE_FINDING_CONTRADICTED");
  });

  it("refuses a negative finding whose interval never falls below zero under higher_is_better", () => {
    const record = fixture();
    record.analyses[0].estimate = 0.5;
    record.analyses[0].uncertainty = { kind: "interval", lower: 0, upper: 1, level: 0.95 };
    expect(refusal(record)).toBe("RESEARCH_DECISIVE_FINDING_CONTRADICTED");
  });

  it("reads the claimed side through the endpoint direction", () => {
    const record = fixture();
    record.preregistration.endpoints[0].direction = "lower_is_better";
    register(record);
    expect(refusal(record)).toBe("RESEARCH_DECISIVE_FINDING_CONTRADICTED");
    record.analyses[0].finding = "positive";
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts decisive findings whose interval reaches the claimed side, straddling zero included", () => {
    const record = fixture();
    record.analyses[0].finding = "positive";
    record.analyses[0].estimate = 0.1;
    record.analyses[0].uncertainty = { kind: "interval", lower: -0.5, upper: 0.5, level: 0.95 };
    expect(refusal(record)).toBe("accepted");
    record.analyses[0].finding = "negative";
    record.analyses[0].estimate = -0.1;
    expect(refusal(record)).toBe("accepted");
    record.analyses[0].finding = "inconclusive";
    record.analyses[0].estimate = -0.5;
    record.analyses[0].uncertainty = { kind: "interval", lower: -1, upper: 0, level: 0.95 };
    expect(refusal(record)).toBe("accepted");
  });
});

describe("research experiment inherited production cost refusals", () => {
  it("refuses inherited production recorded only as an internal transfer", () => {
    const record = fixture();
    const inherited = record.resources.entries[0];
    inherited.money = {
      kind: "internal_transfer",
      micro_usd: "1000000",
      evidence: inherited.source,
    };
    inherited.usage = [];
    expect(refusal(record)).toBe("RESEARCH_INHERITED_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow(
      "RESEARCH_INHERITED_COST_UNACCOUNTED",
    );
  });

  it("refuses inherited production recorded only as a subsidy", () => {
    const record = fixture();
    const inherited = record.resources.entries[0];
    inherited.money = {
      kind: "subsidy",
      micro_usd: "1000000",
      evidence: inherited.source,
    };
    inherited.usage = [];
    expect(refusal(record)).toBe("RESEARCH_INHERITED_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses an inherited entry recording neither usage nor an amount", () => {
    const record = fixture();
    const inherited = record.resources.entries[0];
    inherited.money = {
      kind: "not_applicable",
      reason: "Production cost declared not applicable.",
    };
    inherited.usage = [];
    expect(refusal(record)).toBe("RESEARCH_INHERITED_COST_UNACCOUNTED");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("accepts a transfer annotation beside an accounted inherited entry", () => {
    const record = fixture();
    const inherited = record.resources.entries[0];
    record.resources.entries.push({
      ...inherited,
      entry_id: "knowledge-production-transfer",
      economic_fact_id: "fact-knowledge-production-transfer",
      usage: [],
      money: {
        kind: "internal_transfer",
        micro_usd: "1000000",
        evidence: inherited.source,
      },
    });
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.full_actual_external_micro_usd).toBe("1002000");
    expect(summary.internal_transfer_micro_usd).toBe("1000000");
    expect(summary.amortized_actual_per_eligible_scheduled_attempt).toEqual({
      numerator_micro_usd: "1002000",
      denominator_attempts: 4,
    });
  });

  it("accepts inherited production recorded as usage with no cash valuation", () => {
    const record = fixture();
    record.resources.entries[0].money = {
      kind: "not_applicable",
      reason: "Internal production; no external cost.",
    };
    expect(refusal(record)).toBe("accepted");
    expect(summarizeResearchExperiment(record).full_actual_external_micro_usd).toBe(
      "2000",
    );
  });

  it("accepts unresolved inherited production money with no complete total", () => {
    const record = fixture();
    record.resources.entries[0].money = {
      kind: "unknown",
      reason: "Production bill unresolved.",
    };
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.unknown_money_entries).toBe(1);
    expect(summary.full_actual_external_micro_usd).toBeNull();
    expect(summary.amortized_actual_per_eligible_scheduled_attempt).toBeNull();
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

  it("refuses an exact re-listing under the same task and labels", () => {
    const record = fixture();
    record.attempts[2].evidence = structuredClone(record.attempts[0].evidence);
    record.attempts[2].measurements = structuredClone(record.attempts[0].measurements);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ATTEMPT");
  });
});

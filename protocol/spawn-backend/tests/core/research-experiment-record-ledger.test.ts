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

describe("research experiment re-filed economic fact refusals", () => {
  /** Re-file generation-1's receipt under fresh ids and the given classification. */
  function refiledGeneration(category: ResearchExperimentRecord["resources"]["entries"][number]["category"]): ResearchExperimentRecord {
    const record = fixture();
    const refiled = structuredClone(record.resources.entries[1]);
    refiled.entry_id = "generation-1-refiled";
    refiled.economic_fact_id = "fact-generation-1-refiled";
    refiled.category = category;
    record.resources.entries.push(refiled);
    return record;
  }

  /** Re-file the human entry under fresh ids, category and money reason. */
  function refiledHuman(
    category: ResearchExperimentRecord["resources"]["entries"][number]["category"],
    reason: string,
  ): ResearchExperimentRecord {
    const record = fixture();
    const refiled = structuredClone(
      record.resources.entries.find((item) => item.category === "human")!,
    );
    refiled.entry_id = "human-refiled";
    refiled.economic_fact_id = "fact-human-refiled";
    refiled.category = category;
    refiled.money = { kind: "not_applicable", reason };
    record.resources.entries.push(refiled);
    return record;
  }

  it("refuses one economic fact re-filed at full amount under a second category", () => {
    const record = refiledGeneration("coordination");
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the inherited production cost re-filed as experiment scope", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[0]),
      entry_id: "knowledge-production-refiled",
      economic_fact_id: "fact-knowledge-production-refiled",
      scope: "experiment",
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the inherited production cost re-filed under another category and scope", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[0]),
      entry_id: "knowledge-production-refiled",
      economic_fact_id: "fact-knowledge-production-refiled",
      category: "retrieval",
      scope: "experiment",
      knowledge_artifact: null,
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the re-filing under alias references with usage rows in another order", () => {
    const record = fixture();
    const entry = record.resources.entries[1];
    entry.usage = [
      { unit: "input_tokens", amount: "100" },
      { unit: "output_tokens", amount: "40" },
    ];
    const refiled = structuredClone(entry);
    refiled.entry_id = "generation-1-refiled";
    refiled.economic_fact_id = "fact-generation-1-refiled";
    refiled.category = "coordination";
    refiled.usage = [...refiled.usage].reverse();
    refiled.source = { ...refiled.source, ref: "source-generation-1-alias", version: "refiled-v1" };
    if (refiled.money.kind === "external_cost")
      refiled.money = {
        ...refiled.money,
        evidence: { ...refiled.money.evidence, ref: "cost-generation-1-alias", version: "refiled-v1" },
      };
    record.resources.entries.push(refiled);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses the same receipt re-filed as an estimate under a second category", () => {
    const record = refiledGeneration("coordination");
    const refiled = record.resources.entries[record.resources.entries.length - 1];
    if (refiled.money.kind === "external_cost")
      refiled.money = { ...refiled.money, basis: "estimated" };
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses one economic fact re-filed under a respelled unresolved-money reason", () => {
    const record = refiledHuman(
      "review",
      "Human effort is recorded  in\tmilliseconds; this fixture does not impute a cash valuation.",
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the re-filing when its reason carries an invisible format character", () => {
    const record = refiledHuman(
      "review",
      "Human effort is recorded\u200b in milliseconds; this fixture does not impute a cash valuation.",
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses an unknown-money fact re-filed as inherited scope under a respelled reason", () => {
    const record = fixture();
    const storage = record.resources.entries.find((item) => item.category === "storage")!;
    storage.knowledge_artifact = {
      ref: "storage-artifact",
      sha256: `sha256:${"e".repeat(64)}`,
      version: "synthetic-v1",
    };
    storage.money = { kind: "unknown", reason: "Storage bill unresolved." };
    const refiled = structuredClone(storage);
    refiled.entry_id = "storage-refiled";
    refiled.economic_fact_id = "fact-storage-refiled";
    refiled.scope = "inherited_knowledge_production";
    refiled.money = { kind: "unknown", reason: "Storage  bill\tunresolved." };
    record.resources.entries.push(refiled);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses a transfer annotation re-filed under a second category", () => {
    const record = fixture();
    const transfer: ResearchExperimentRecord["resources"]["entries"][number] = {
      entry_id: "transfer-1",
      economic_fact_id: "fact-transfer-1",
      attempt_id: null,
      category: "coordination",
      scope: "experiment",
      knowledge_artifact: null,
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
      entry_id: "transfer-1-refiled",
      economic_fact_id: "fact-transfer-1-refiled",
      category: "review",
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses a re-filed receipt satisfying recorded coverage for a second category", () => {
    const record = refiledGeneration("proof");
    record.resources.coverage.find((item) => item.category === "proof")!.status = "recorded";
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses an incomplete ledger before a re-filed fact", () => {
    const record = refiledGeneration("coordination");
    record.attempts = record.attempts.filter((item) => item.attempt_id !== "attempt-2");
    expect(refusal(register(record))).toBe("RESEARCH_ATTEMPT_LEDGER_INCOMPLETE");
  });

  it("keeps the duplicate entry refusal ahead of the re-filed fact refusal", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[1]),
      economic_fact_id: "fact-generation-1-refiled",
      category: "coordination",
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_RESOURCE_ENTRY");
  });

  it("accepts one receipt divided across two categories with split amounts", () => {
    const record = refiledGeneration("coordination");
    const split = record.resources.entries[record.resources.entries.length - 1];
    split.usage = [{ unit: "input_tokens", amount: "40" }];
    if (split.money.kind === "external_cost")
      split.money = { ...split.money, micro_usd: "40" };
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.full_actual_external_micro_usd).toBe("1002040");
    expect(summary.usage.input_tokens).toBe("1440");
  });

  it("accepts a second receipt under a second category under its own source", () => {
    const record = refiledGeneration("coordination");
    const second = record.resources.entries[record.resources.entries.length - 1];
    second.source = { ...second.source, sha256: `sha256:${"a".repeat(64)}` };
    if (second.money.kind === "external_cost")
      second.money = { ...second.money, evidence: { ...second.money.evidence, sha256: `sha256:${"b".repeat(64)}` } };
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.full_actual_external_micro_usd).toBe("1002100");
    expect(summary.usage.input_tokens).toBe("1500");
  });

  it("accepts the inherited receipt split into experiment scope with divided amounts", () => {
    const record = fixture();
    const split = structuredClone(record.resources.entries[0]);
    split.entry_id = "knowledge-production-split";
    split.economic_fact_id = "fact-knowledge-production-split";
    split.scope = "experiment";
    split.usage = [{ unit: "input_tokens", amount: "400" }];
    if (split.money.kind === "external_cost")
      split.money = { ...split.money, micro_usd: "400000" };
    record.resources.entries.push(split);
    expect(refusal(record)).toBe("accepted");
    expect(summarizeResearchExperiment(record).full_actual_external_micro_usd).toBe("1402000");
  });

  it("accepts an estimated entry under a second category carrying its own estimate artifact", () => {
    const record = refiledGeneration("coordination");
    const estimated = record.resources.entries[record.resources.entries.length - 1];
    if (estimated.money.kind === "external_cost")
      estimated.money = {
        ...estimated.money,
        basis: "estimated",
        evidence: { ...estimated.money.evidence, sha256: `sha256:${"d".repeat(64)}` },
      };
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.estimated_external_micro_usd_subtotal).toBe("100");
    expect(summary.full_actual_external_micro_usd).toBeNull();
  });

  it("accepts a subsidy beside a transfer of the same receipt under a second category", () => {
    const record = fixture();
    const transfer: ResearchExperimentRecord["resources"]["entries"][number] = {
      entry_id: "transfer-1",
      economic_fact_id: "fact-transfer-1",
      attempt_id: null,
      category: "coordination",
      scope: "experiment",
      knowledge_artifact: null,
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
      category: "review",
      money: { kind: "subsidy", micro_usd: "5000", evidence: transfer.money.kind === "internal_transfer" ? transfer.money.evidence : transfer.source },
    });
    expect(refusal(record)).toBe("accepted");
    const summary = summarizeResearchExperiment(record);
    expect(summary.internal_transfer_micro_usd).toBe("5000");
    expect(summary.subsidy_micro_usd).toBe("5000");
  });

  it("accepts a reason differing only by case under the other scope", () => {
    const record = refiledHuman(
      "human",
      "human effort is recorded in milliseconds; this fixture does not impute a cash valuation.",
    );
    const refiled = record.resources.entries[record.resources.entries.length - 1];
    refiled.scope = "inherited_knowledge_production";
    refiled.attempt_id = null;
    refiled.knowledge_artifact = record.resources.entries[0].knowledge_artifact;
    expect(refusal(record)).toBe("accepted");
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
    expect(summarizeResearchExperiment(record).usage.human_ms).toBe("120000");
  });

  it("refuses an exact re-listing under the same category and scope via the exact-fact refusal", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[1]),
      entry_id: "generation-1-refiled",
      economic_fact_id: "fact-generation-1-refiled",
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("leaves a respelled re-listing under the same category and scope to the same-classification refusal", () => {
    const record = refiledHuman(
      "human",
      "Human effort is recorded  in milliseconds; this fixture does not impute a cash valuation.",
    );
    expect(refusal(record)).toBe("accepted");
  });

  it("leaves a receipt re-bound to a second attempt to the attempt-binding partition", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[1]),
      entry_id: "generation-1-refiled",
      economic_fact_id: "fact-generation-1-refiled",
      attempt_id: "attempt-2",
      category: "coordination",
    });
    expect(refusal(record)).toBe("accepted");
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

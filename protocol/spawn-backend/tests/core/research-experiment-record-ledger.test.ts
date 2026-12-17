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

describe("research experiment partial-overlap economic fact refusals", () => {
  /** Split the inherited production receipt across two artifacts, usage and amount as given. */
  function splitProduction(
    first: { usage: string; microUsd: string },
    second: { usage: string; microUsd: string; basis?: "observed" | "estimated"; evidenceSha?: string; artifactSha?: string },
  ): ResearchExperimentRecord {
    const record = fixture();
    const entry = record.resources.entries[0];
    entry.usage = [{ unit: "input_tokens", amount: first.usage }];
    if (entry.money.kind === "external_cost") entry.money.micro_usd = first.microUsd;
    const credited = structuredClone(entry);
    credited.entry_id = "knowledge-production-split";
    credited.economic_fact_id = "fact-knowledge-production-split";
    credited.usage = [{ unit: "input_tokens", amount: second.usage }];
    if (credited.money.kind === "external_cost") {
      credited.money.micro_usd = second.microUsd;
      if (second.basis) credited.money.basis = second.basis;
      if (second.evidenceSha) credited.money.evidence.sha256 = second.evidenceSha;
    }
    if (second.artifactSha) {
      credited.knowledge_artifact = {
        ref: "inherited-procedure-split",
        sha256: second.artifactSha,
        version: "synthetic-v1",
      };
    }
    record.resources.entries.push(credited);
    return record;
  }

  const SECOND = `sha256:${"c".repeat(64)}`;

  it("refuses the full amount credited to a second artifact with only the usage divided", () => {
    const record = splitProduction(
      { usage: "600", microUsd: "1000000" },
      { usage: "400", microUsd: "1000000", artifactSha: SECOND },
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the full amount re-listed under the same artifact with only the usage divided", () => {
    const record = splitProduction(
      { usage: "600", microUsd: "1000000" },
      { usage: "400", microUsd: "1000000" },
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the full usage credited to a second artifact with only the amount divided", () => {
    const record = splitProduction(
      { usage: "1000", microUsd: "600000" },
      { usage: "1000", microUsd: "400000", artifactSha: SECOND },
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses the full usage re-listed under the same artifact with only the amount divided", () => {
    const record = splitProduction(
      { usage: "1000", microUsd: "600000" },
      { usage: "1000", microUsd: "400000" },
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the full amount re-stated as an estimate with only the usage divided", () => {
    const record = splitProduction(
      { usage: "600", microUsd: "1000000" },
      { usage: "400", microUsd: "1000000", basis: "estimated", artifactSha: SECOND },
    );
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses the full human effort credited to a second artifact under a reworded reason", () => {
    const record = fixture();
    const human = record.resources.entries.find((item) => item.category === "human")!;
    human.knowledge_artifact = {
      ref: "human-artifact",
      sha256: `sha256:${"e".repeat(64)}`,
      version: "synthetic-v1",
    };
    const credited = structuredClone(human);
    credited.entry_id = "human-split";
    credited.economic_fact_id = "fact-human-split";
    credited.knowledge_artifact = {
      ref: "human-artifact-split",
      sha256: SECOND,
      version: "synthetic-v1",
    };
    credited.money = { kind: "not_applicable", reason: "A person reviewed the output by hand for a full minute." };
    record.resources.entries.push(credited);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("accepts a divided joint-production split dividing usage and amount in the same shares", () => {
    const record = splitProduction(
      { usage: "600", microUsd: "600000" },
      { usage: "400", microUsd: "400000", artifactSha: SECOND },
    );
    expect(refusal(record)).toBe("accepted");
    expect(summarizeResearchExperiment(record).full_actual_external_micro_usd).toBe("1002000");
  });

  it("accepts a usage repeated under a separate money evidence", () => {
    const record = splitProduction(
      { usage: "1000", microUsd: "600000" },
      { usage: "1000", microUsd: "400000", evidenceSha: `sha256:${"f".repeat(64)}`, artifactSha: SECOND },
    );
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts an amount repeated under a separate money evidence", () => {
    const record = splitProduction(
      { usage: "600", microUsd: "1000000" },
      { usage: "400", microUsd: "1000000", evidenceSha: `sha256:${"f".repeat(64)}`, artifactSha: SECOND },
    );
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a money-only split recording no usage", () => {
    const record = splitProduction(
      { usage: "0", microUsd: "600000" },
      { usage: "0", microUsd: "400000", artifactSha: SECOND },
    );
    record.resources.entries[0].usage = [];
    record.resources.entries[record.resources.entries.length - 1].usage = [];
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts human effort split across artifacts under one reason", () => {
    const record = fixture();
    const human = record.resources.entries.find((item) => item.category === "human")!;
    human.usage = [{ unit: "human_ms", amount: "20000" }];
    human.knowledge_artifact = {
      ref: "human-artifact",
      sha256: `sha256:${"e".repeat(64)}`,
      version: "synthetic-v1",
    };
    const credited = structuredClone(human);
    credited.entry_id = "human-split";
    credited.economic_fact_id = "fact-human-split";
    credited.usage = [{ unit: "human_ms", amount: "40000" }];
    credited.knowledge_artifact = {
      ref: "human-artifact-split",
      sha256: SECOND,
      version: "synthetic-v1",
    };
    record.resources.entries.push(credited);
    expect(refusal(record)).toBe("accepted");
  });
});

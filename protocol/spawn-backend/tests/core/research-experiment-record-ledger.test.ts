import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  researchExperimentRecord,
  researchPreregistration,
  type ResearchExperimentRecord,
} from "../../../src/api/researchExperimentSchemas";
import { hash } from "../../src/common";
import {
  hashResearchAssignmentManifest,
  hashResearchPreregistration,
  summarizeResearchExperiment,
  validateResearchExperimentRecord,
  validateResearchPreregistration,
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

/**
 * Re-freeze a negative fixture without validating the plan:
 * hashResearchPreregistration refuses the very defect under test
 * during setup, so the digests are taken over the raw plan and
 * the assertions below observe the validator's own refusal.
 */
function freezeRaw(record: ResearchExperimentRecord): ResearchExperimentRecord {
  record.preregistration.assignment_manifest_sha256 = hashResearchAssignmentManifest(record);
  record.preregistration_sha256 = hash(record.preregistration);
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

describe("research experiment aliased respelled endpoint refusals", () => {
  /** List the fixture comparison again under alias references, with the metric or unit respelled. */
  function aliasedRespelledEndpoint(
    record: ResearchExperimentRecord,
    mutate: (endpoint: ResearchExperimentRecord["preregistration"]["endpoints"][number]) => void,
    freeze: (record: ResearchExperimentRecord) => ResearchExperimentRecord = freezeRaw,
  ): ResearchExperimentRecord {
    const endpoint = structuredClone(record.preregistration.endpoints[0]);
    endpoint.endpoint_id = "transfer-success-alias-copy";
    endpoint.evaluator.ref = `${endpoint.evaluator.ref}-alias`;
    mutate(endpoint);
    record.preregistration.endpoints.push(endpoint);
    for (const attempt of record.attempts) {
      const measurement = structuredClone(attempt.measurements[0]);
      measurement.endpoint_id = endpoint.endpoint_id;
      attempt.measurements.push(measurement);
    }
    const analysis = structuredClone(record.analyses[0]);
    analysis.endpoint_id = endpoint.endpoint_id;
    analysis.finding = "positive";
    analysis.estimate = 0.5;
    analysis.uncertainty = { kind: "interval", lower: 0, upper: 1, level: 0.95 };
    record.analyses.push(analysis);
    return freeze(record);
  }

  it("refuses an aliased endpoint under a respelled metric beneath contradictory findings", () => {
    const record = aliasedRespelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.replace("task success", "task  success");
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(researchPreregistration.safeParse(record.preregistration).success).toBe(false);
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_DUPLICATE_ENDPOINT");
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("refuses the aliased respelled repeat when a tab separates the metric words", () => {
    const record = aliasedRespelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.replace("task success", "task\tsuccess");
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("refuses the aliased respelled repeat mirrored under a respelled unit", () => {
    const record = aliasedRespelledEndpoint(fixture(), (endpoint) => {
      [endpoint.control_condition_id, endpoint.treatment_condition_id] =
        [endpoint.treatment_condition_id, endpoint.control_condition_id];
      endpoint.unit = "success  proportion difference";
    });
    record.preregistration.endpoints[0].unit = "success proportion difference";
    freezeRaw(record);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("keeps the endpoint comparison refusal ahead of the aliased respelled repeat", () => {
    // A genuine aliased respelled pair plus an independent invalid
    // comparison: the domain validator refuses the comparison
    // first, so the duplicate never masks it.
    const record = aliasedRespelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.replace("task success", "task  success");
    });
    const invalid = structuredClone(record.preregistration.endpoints[0]);
    invalid.endpoint_id = "self-comparison-endpoint";
    invalid.metric = "Held-out task completion time under a frozen checker";
    invalid.treatment_condition_id = invalid.control_condition_id;
    record.preregistration.endpoints.push(invalid);
    for (const attempt of record.attempts) {
      const measurement = structuredClone(attempt.measurements[0]);
      measurement.endpoint_id = invalid.endpoint_id;
      attempt.measurements.push(measurement);
    }
    const analysis = structuredClone(record.analyses[0]);
    analysis.endpoint_id = invalid.endpoint_id;
    record.analyses.push(analysis);
    freezeRaw(record);
    expect(() => validateResearchPreregistration(record.preregistration))
      .toThrow("RESEARCH_ENDPOINT_COMPARISON");
    expect(refusal(record)).not.toBe("accepted");
  });

  it("refuses the three-endpoint alias and respelling split in either order", () => {
    // Original first: an evaluator-version-only alias and a
    // nonbreaking-space-only metric copy each share one field
    // with the original yet differ from each other in both.
    // First-candidate-only comparison accepted this order.
    for (const respelledFirst of [false, true]) {
      const record = fixture();
      const original = record.preregistration.endpoints[0];
      const alias = structuredClone(original);
      alias.endpoint_id = "version-alias-endpoint";
      alias.evaluator.version = `${alias.evaluator.version}-alias`;
      const respelled = structuredClone(original);
      respelled.endpoint_id = "respelled-endpoint";
      respelled.metric = original.metric.replace("task success", "task\u00A0success");
      for (const endpoint of [alias, respelled]) {
        record.preregistration.endpoints.push(endpoint);
        for (const attempt of record.attempts) {
          const measurement = structuredClone(attempt.measurements[0]);
          measurement.endpoint_id = endpoint.endpoint_id;
          attempt.measurements.push(measurement);
        }
        const analysis = structuredClone(record.analyses[0]);
        analysis.endpoint_id = endpoint.endpoint_id;
        record.analyses.push(analysis);
      }
      if (respelledFirst)
        record.preregistration.endpoints = [respelled, original, alias];
      freezeRaw(record);
      expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
      expect(researchPreregistration.safeParse(record.preregistration).success).toBe(false);
      expect(() => validateResearchPreregistration(record.preregistration))
        .toThrow("RESEARCH_DUPLICATE_ENDPOINT");
      expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ENDPOINT");
    }
  });

  it("accepts an aliased pair measuring a different metric", () => {
    const record = aliasedRespelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = "Held-out task completion time under a frozen checker";
    }, register);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts an aliased respelled pair with its own decision rule", () => {
    const record = aliasedRespelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.replace("task success", "task  success");
      endpoint.decision_rule = {
        ref: "noninferiority-margin-rule",
        sha256: `sha256:${"a".repeat(64)}`,
        version: "synthetic-v1",
      };
    }, register);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts an aliased pair whose metric differs only by case", () => {
    const record = aliasedRespelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.toLowerCase();
    }, register);
    expect(refusal(record)).toBe("accepted");
  });
});

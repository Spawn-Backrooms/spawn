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

/** Re-freeze without validating the plan: hashResearchPreregistration would
 * refuse the very defect under test during setup. */
function freezeRaw(record: ResearchExperimentRecord): ResearchExperimentRecord {
  record.preregistration.assignment_manifest_sha256 = hashResearchAssignmentManifest(record);
  record.preregistration_sha256 = hash(record.preregistration);
  return record;
}
const register = freezeRaw;
/** An attempt that never started used nothing. */
function dropUsage(record: ResearchExperimentRecord, attemptId: string): void {
  record.resources.entries = record.resources.entries.filter((item) => item.attempt_id !== attemptId);
}

function refusal(record: ResearchExperimentRecord): string {
  try {
    validateResearchExperimentRecord(record);
  } catch (error) {
    return (error as Error).message;
  }
  return "accepted";
}

// #5005
describe("research experiment endpoint definition refusals", () => {
  /** List the fixture endpoint a second time under a new id, with its own measurements and analysis. */
  function duplicateEndpoint(record: ResearchExperimentRecord): ResearchExperimentRecord {
    const endpoint = structuredClone(record.preregistration.endpoints[0]);
    endpoint.endpoint_id = "transfer-success-copy";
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
    return record;
  }

  it("refuses one endpoint listed twice beneath contradictory decisive findings", () => {
    const record = duplicateEndpoint(fixture());
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(researchPreregistration.safeParse(record.preregistration).success).toBe(false);
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_DUPLICATE_ENDPOINT");
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("refuses the repeated definition when only the reporting role differs", () => {
    const record = duplicateEndpoint(fixture());
    record.preregistration.endpoints[1].role = "secondary";
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("refuses the repeated definition when only metric whitespace differs", () => {
    const record = duplicateEndpoint(fixture());
    record.preregistration.endpoints[1].metric = `  ${record.preregistration.endpoints[1].metric}  `;
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("keeps the endpoint comparison refusal ahead of the repeated definition", () => {
    const record = duplicateEndpoint(fixture());
    record.preregistration.endpoints[1].treatment_condition_id =
      record.preregistration.endpoints[1].control_condition_id;
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_ENDPOINT_COMPARISON");
  });

  it("accepts a second endpoint measuring a different metric", () => {
    const record = duplicateEndpoint(fixture());
    record.preregistration.endpoints[1].metric = "Held-out task completion time under a frozen checker";
    expect(refusal(register(record))).toBe("accepted");
    expect(summarizeResearchExperiment(record).findings).toEqual([
      { endpoint_id: "transfer-success", finding: "negative" },
      { endpoint_id: "transfer-success-copy", finding: "positive" },
    ]);
  });

  it("accepts a second endpoint with its own decision rule", () => {
    const record = duplicateEndpoint(fixture());
    record.preregistration.endpoints[1].decision_rule = {
      ref: "noninferiority-margin-rule",
      sha256: `sha256:${"a".repeat(64)}`,
      version: "synthetic-v1",
    };
    expect(refusal(register(record))).toBe("accepted");
  });
});

// #5115
describe("research experiment mirrored endpoint refusals", () => {
  /** List the fixture comparison again under a new id with control and treatment swapped. */
  function mirrorEndpoint(record: ResearchExperimentRecord): ResearchExperimentRecord {
    const endpoint = structuredClone(record.preregistration.endpoints[0]);
    endpoint.endpoint_id = "transfer-success-mirror";
    [endpoint.control_condition_id, endpoint.treatment_condition_id] =
      [endpoint.treatment_condition_id, endpoint.control_condition_id];
    record.preregistration.endpoints.push(endpoint);
    for (const attempt of record.attempts) {
      const measurement = structuredClone(attempt.measurements[0]);
      measurement.endpoint_id = endpoint.endpoint_id;
      attempt.measurements.push(measurement);
    }
    const analysis = structuredClone(record.analyses[0]);
    analysis.endpoint_id = endpoint.endpoint_id;
    record.analyses.push(analysis);
    return record;
  }

  it("refuses a mirrored endpoint beneath findings that report both arms as losing", () => {
    const record = mirrorEndpoint(fixture());
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(researchPreregistration.safeParse(record.preregistration).success).toBe(false);
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_DUPLICATE_ENDPOINT");
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("refuses the mirror when the direction flips with the order", () => {
    const record = mirrorEndpoint(fixture());
    record.preregistration.endpoints[1].direction = "lower_is_better";
    record.analyses[1].finding = "positive";
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("refuses the same pair listed again with only the direction flipped", () => {
    const record = mirrorEndpoint(fixture());
    const endpoint = record.preregistration.endpoints[1];
    [endpoint.control_condition_id, endpoint.treatment_condition_id] =
      [endpoint.treatment_condition_id, endpoint.control_condition_id];
    endpoint.direction = "lower_is_better";
    record.analyses[1].finding = "positive";
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("keeps the endpoint comparison refusal ahead of the mirror", () => {
    const record = mirrorEndpoint(fixture());
    record.preregistration.endpoints[1].treatment_condition_id =
      record.preregistration.endpoints[1].control_condition_id;
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_ENDPOINT_COMPARISON");
  });

  it("accepts a mirrored pair measuring a different metric", () => {
    const record = mirrorEndpoint(fixture());
    record.preregistration.endpoints[1].metric = "Held-out task completion time under a frozen checker";
    expect(refusal(register(record))).toBe("accepted");
    expect(summarizeResearchExperiment(record).findings).toEqual([
      { endpoint_id: "transfer-success", finding: "negative" },
      { endpoint_id: "transfer-success-mirror", finding: "negative" },
    ]);
  });

  it("accepts a mirrored pair with its own decision rule", () => {
    const record = mirrorEndpoint(fixture());
    record.preregistration.endpoints[1].decision_rule = {
      ref: "noninferiority-margin-rule",
      sha256: `sha256:${"a".repeat(64)}`,
      version: "synthetic-v1",
    };
    expect(refusal(register(record))).toBe("accepted");
  });
});

// #5763
describe("research experiment aliased endpoint refusals", () => {
  function aliasedEndpoint(
    record: ResearchExperimentRecord,
    mutate: (endpoint: ResearchExperimentRecord["preregistration"]["endpoints"][number]) => void,
    mirror = false,
  ): ResearchExperimentRecord {
    const endpoint = structuredClone(record.preregistration.endpoints[0]);
    endpoint.endpoint_id = "transfer-success-copy";
    if (mirror) {
      const control = endpoint.control_condition_id;
      endpoint.control_condition_id = endpoint.treatment_condition_id;
      endpoint.treatment_condition_id = control;
    }
    mutate(endpoint);
    record.preregistration.endpoints.push(endpoint);
    for (const attempt of record.attempts) {
      const measurement = structuredClone(attempt.measurements[0]);
      measurement.endpoint_id = "transfer-success-copy";
      attempt.measurements.push(measurement);
    }
    const analysis = structuredClone(record.analyses[0]);
    analysis.endpoint_id = "transfer-success-copy";
    if (mirror) {
      analysis.finding = "negative";
      analysis.estimate = -0.5;
      analysis.uncertainty = { kind: "interval", lower: -1, upper: 0, level: 0.95 };
    } else {
      analysis.finding = "positive";
      analysis.estimate = 0.5;
      analysis.uncertainty = { kind: "interval", lower: 0, upper: 1, level: 0.95 };
    }
    record.analyses.push(analysis);
    // Hash the mutated data directly: register() would validate the
    // preregistration while freezing it and throw the very refusal
    // these cases assert, before any assertion could run.
    record.preregistration.assignment_manifest_sha256 = hashResearchAssignmentManifest(record);
    record.preregistration_sha256 = hash(record.preregistration);
    return record;
  }

  it("refuses one endpoint listed twice under an alias evaluator reference beneath contradictory decisive findings", () => {
    const record = aliasedEndpoint(fixture(), (endpoint) => {
      endpoint.evaluator.ref = "frozen-checker-alias";
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(researchPreregistration.safeParse(record.preregistration).success).toBe(false);
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_DUPLICATE_ENDPOINT");
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("refuses the aliased repeat when only an artifact version label differs", () => {
    const record = aliasedEndpoint(fixture(), (endpoint) => {
      endpoint.evaluator.version = "synthetic-v1-alias";
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("refuses the mirrored comparison under an alias evaluator reference", () => {
    const record = aliasedEndpoint(fixture(), (endpoint) => {
      endpoint.evaluator.ref = "frozen-checker-alias";
    }, true);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("keeps the endpoint comparison refusal ahead of the aliased repeat", () => {
    // The alias pair shares the same self-comparison, so both
    // refusals are in play; the comparison refusal keeps its place
    // ahead of the aliased repeat at the preregistration boundary.
    const input = fixture();
    const original = input.preregistration.endpoints[0]!;
    original.treatment_condition_id = original.control_condition_id;
    const record = aliasedEndpoint(input, (endpoint) => {
      endpoint.evaluator.ref = "frozen-checker-alias";
    });
    const parsed = researchPreregistration.safeParse(record.preregistration);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({ params: { researchCode: "RESEARCH_DUPLICATE_ENDPOINT" } }),
        expect.objectContaining({ params: { research_endpoint_comparison: true } }),
      ]));
    }
    expect(() => validateResearchPreregistration(record.preregistration))
      .toThrow("RESEARCH_ENDPOINT_COMPARISON");
  });

  it("accepts a second endpoint with a different evaluator digest", () => {
    const record = aliasedEndpoint(fixture(), (endpoint) => {
      endpoint.evaluator = {
        ref: "frozen-checker-alias",
        sha256: `sha256:${"a".repeat(64)}`,
        version: "synthetic-v1",
      };
    });
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a second endpoint measuring a different metric", () => {
    const record = aliasedEndpoint(fixture(), (endpoint) => {
      endpoint.evaluator.ref = "frozen-checker-alias";
      endpoint.metric = "Held-out task completion time under a frozen checker";
    });
    expect(refusal(record)).toBe("accepted");
  });
});

// #5805
describe("research experiment respelled endpoint refusals", () => {
  function respelledEndpoint(
    record: ResearchExperimentRecord,
    mutate: (endpoint: ResearchExperimentRecord["preregistration"]["endpoints"][number]) => void,
  ): ResearchExperimentRecord {
    const endpoint = structuredClone(record.preregistration.endpoints[0]);
    endpoint.endpoint_id = "transfer-success-copy";
    mutate(endpoint);
    record.preregistration.endpoints.push(endpoint);
    for (const attempt of record.attempts) {
      const measurement = structuredClone(attempt.measurements[0]);
      measurement.endpoint_id = "transfer-success-copy";
      attempt.measurements.push(measurement);
    }
    const analysis = structuredClone(record.analyses[0]);
    analysis.endpoint_id = "transfer-success-copy";
    analysis.finding = "positive";
    analysis.estimate = 0.5;
    analysis.uncertainty = { kind: "interval", lower: 0, upper: 1, level: 0.95 };
    record.analyses.push(analysis);
    return register(record);
  }

  it("refuses one endpoint listed twice under a respelled metric beneath contradictory decisive findings", () => {
    const record = respelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.replace("task success", "task  success");
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(researchPreregistration.safeParse(record.preregistration).success).toBe(false);
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_DUPLICATE_ENDPOINT");
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("refuses the respelled repeat when a tab separates the metric words", () => {
    const record = respelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.replace("task success", "task\tsuccess");
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("refuses the respelled repeat when an invisible character hides inside the metric", () => {
    const record = respelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.replace("success", "succ\u200bess");
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("refuses the respelled repeat when only the unit spacing differs", () => {
    const record = respelledEndpoint(fixture(), (endpoint) => {
      endpoint.unit = "success  proportion difference";
    });
    record.preregistration.endpoints[0].unit = "success proportion difference";
    register(record);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("keeps the endpoint comparison refusal ahead of the respelled repeat", () => {
    const record = respelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.replace("task success", "task  success");
      endpoint.treatment_condition_id = endpoint.control_condition_id;
    });
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_ENDPOINT_COMPARISON");
  });

  it("accepts a second endpoint measuring a different metric", () => {
    const record = respelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = "Held-out task completion time under a frozen checker";
    });
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a second endpoint whose metric differs only by case", () => {
    const record = respelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.toLowerCase();
    });
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a second endpoint whose unit quantity differs by superscript position", () => {
    const record = respelledEndpoint(fixture(), (endpoint) => {
      endpoint.unit = "success-proportion-difference per m\u00b2";
    });
    record.preregistration.endpoints[0].unit = "success-proportion-difference per m2";
    register(record);
    expect(refusal(record)).toBe("accepted");
  });
});

// #5863
describe("research experiment mirrored respelled endpoint refusals", () => {
  /** List the fixture comparison again mirrored, with the metric or unit respelled. */
  function mirroredRespelledEndpoint(
    record: ResearchExperimentRecord,
    mutate: (endpoint: ResearchExperimentRecord["preregistration"]["endpoints"][number]) => void,
  ): ResearchExperimentRecord {
    const endpoint = structuredClone(record.preregistration.endpoints[0]);
    endpoint.endpoint_id = "transfer-success-mirror-copy";
    [endpoint.control_condition_id, endpoint.treatment_condition_id] =
      [endpoint.treatment_condition_id, endpoint.control_condition_id];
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
    return register(record);
  }

  it("refuses a mirrored endpoint under a respelled metric beneath findings that report both arms as winning", () => {
    const record = mirroredRespelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.replace("task success", "task  success");
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(researchPreregistration.safeParse(record.preregistration).success).toBe(false);
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_DUPLICATE_ENDPOINT");
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("refuses the mirrored respelled repeat when a tab separates the metric words", () => {
    const record = mirroredRespelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.replace("task success", "task\tsuccess");
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("refuses the mirrored respelled repeat when only the direction flips and the unit spacing differs", () => {
    const record = mirroredRespelledEndpoint(fixture(), (endpoint) => {
      [endpoint.control_condition_id, endpoint.treatment_condition_id] =
        [endpoint.treatment_condition_id, endpoint.control_condition_id];
      endpoint.direction = "lower_is_better";
      endpoint.unit = "success  proportion difference";
    });
    record.preregistration.endpoints[0].unit = "success proportion difference";
    register(record);
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ENDPOINT");
  });

  it("keeps the endpoint comparison refusal ahead of the mirrored respelled repeat", () => {
    const record = mirroredRespelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.replace("task success", "task  success");
      endpoint.treatment_condition_id = endpoint.control_condition_id;
    });
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_ENDPOINT_COMPARISON");
  });

  it("accepts a mirrored pair measuring a different metric", () => {
    const record = mirroredRespelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = "Held-out task completion time under a frozen checker";
    });
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a mirrored respelled pair with its own decision rule", () => {
    const record = mirroredRespelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.replace("task success", "task  success");
      endpoint.decision_rule = {
        ref: "noninferiority-margin-rule",
        sha256: `sha256:${"a".repeat(64)}`,
        version: "synthetic-v1",
      };
    });
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a mirrored pair whose metric differs only by case", () => {
    const record = mirroredRespelledEndpoint(fixture(), (endpoint) => {
      endpoint.metric = endpoint.metric.toLowerCase();
    });
    expect(refusal(record)).toBe("accepted");
  });
});

// #6086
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

// #5054
describe("research experiment condition definition refusals", () => {
  /** List the control arm a second time and compare it against itself. */
  function selfComparison(record: ResearchExperimentRecord): ResearchExperimentRecord {
    const copy = structuredClone(record.preregistration.conditions[0]);
    copy.condition_id = "retrieval-copy";
    copy.description = "Retrieval arm run a second time under a fresh label.";
    record.preregistration.conditions.push(copy);
    record.preregistration.endpoints[0].treatment_condition_id = copy.condition_id;
    record.assignments[1].condition_id = copy.condition_id;
    record.analyses[0].finding = "positive";
    record.analyses[0].estimate = 0.5;
    record.analyses[0].uncertainty = { kind: "interval", lower: 0, upper: 1, level: 0.95 };
    return record;
  }

  /** Copy the treatment arm and add a second endpoint against the copy. */
  function copiedArm(record: ResearchExperimentRecord): ResearchExperimentRecord {
    const copy = structuredClone(record.preregistration.conditions[1]);
    copy.condition_id = "accepted-knowledge-copy";
    copy.description = "Accepted knowledge arm listed again.";
    record.preregistration.conditions.push(copy);
    const endpoint = structuredClone(record.preregistration.endpoints[0]);
    endpoint.endpoint_id = "transfer-success-copy";
    endpoint.treatment_condition_id = copy.condition_id;
    record.preregistration.endpoints.push(endpoint);
    for (const attempt of record.attempts) {
      const measurement = structuredClone(attempt.measurements[0]);
      measurement.endpoint_id = endpoint.endpoint_id;
      attempt.measurements.push(measurement);
    }
    for (const [index, source] of [record.attempts[2], record.attempts[3]].entries()) {
      const attempt = structuredClone(source);
      attempt.attempt_id = `attempt-${5 + index}`;
      attempt.assignment_id = "assignment-3";
      record.attempts.push(attempt);
    }
    record.assignments.push({
      assignment_id: "assignment-3",
      unit_id: "lineage-3",
      lineage_id: "lineage-3",
      condition_id: copy.condition_id,
      eligibility: "eligible",
      eligibility_reason: "Synthetic eligible unit.",
      attempt_ids: ["attempt-5", "attempt-6"],
    });
    record.analyses[0].excluded_attempts = [
      { attempt_id: "attempt-5", reason: "Outside this comparison." },
      { attempt_id: "attempt-6", reason: "Outside this comparison." },
    ];
    const analysis = structuredClone(record.analyses[0]);
    analysis.endpoint_id = endpoint.endpoint_id;
    analysis.finding = "positive";
    analysis.estimate = 0.5;
    analysis.uncertainty = { kind: "interval", lower: 0, upper: 1, level: 0.95 };
    analysis.included_attempt_ids = ["attempt-1", "attempt-2", "attempt-5", "attempt-6"];
    analysis.excluded_attempts = [
      { attempt_id: "attempt-3", reason: "Outside this comparison." },
      { attempt_id: "attempt-4", reason: "Outside this comparison." },
    ];
    record.analyses.push(analysis);
    return record;
  }

  it("refuses one arm listed twice beneath a decisive self-comparison", () => {
    const record = selfComparison(fixture());
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_CONDITION");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(researchPreregistration.safeParse(record.preregistration).success).toBe(false);
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_DUPLICATE_CONDITION");
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_CONDITION");
  });

  it("refuses a copied arm carrying a contradictory decisive endpoint", () => {
    const record = copiedArm(fixture());
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_CONDITION");
  });

  it("refuses the copied arm when its model is copied under a second id", () => {
    const record = selfComparison(fixture());
    const model = structuredClone(record.preregistration.models[0]);
    model.id = "fixture-model-copy";
    record.preregistration.models.push(model);
    record.preregistration.conditions[2].model_ids = [model.id];
    record.preregistration.matching.find((item) => item.dimension === "model_versions")!.status = "unmatched";
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_CONDITION");
  });

  it("refuses the copied arm when only the intervention reference and version differ", () => {
    const record = selfComparison(fixture());
    record.preregistration.conditions[2].intervention.ref = "intervention-retrieval-alias";
    record.preregistration.conditions[2].intervention.version = "synthetic-v2";
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_CONDITION");
  });

  it("keeps the endpoint comparison refusal ahead of the repeated arm", () => {
    const record = selfComparison(fixture());
    record.preregistration.endpoints[0].treatment_condition_id =
      record.preregistration.endpoints[0].control_condition_id;
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_ENDPOINT_COMPARISON");
  });

  it("keeps the control coverage refusal ahead of the repeated arm", () => {
    const record = selfComparison(fixture());
    record.preregistration.controls[1].control = record.preregistration.controls[0].control;
    expect(refusal(record)).toBe("RESEARCH_CONTROL_COVERAGE");
  });

  it("accepts a genuine third arm with its own intervention", () => {
    const record = copiedArm(fixture());
    record.preregistration.conditions[2].intervention.sha256 = `sha256:${"b".repeat(64)}`;
    // Each attempt is its own run, so the copied arm carries its own evidence.
    record.attempts.forEach((attempt, i) => attempt.evidence.forEach((item) => {
      item.sha256 = `sha256:${String(i + 1).padStart(64, "0")}`;
    }));
    expect(refusal(register(record))).toBe("accepted");
    expect(summarizeResearchExperiment(record).findings).toEqual([
      { endpoint_id: "transfer-success", finding: "negative" },
      { endpoint_id: "transfer-success-copy", finding: "positive" },
    ]);
  });

  it("accepts a copied arm running a different pinned model revision", () => {
    const record = selfComparison(fixture());
    const model = structuredClone(record.preregistration.models[0]);
    model.id = "fixture-model-v2";
    model.revision = { status: "pinned", value: "fixture-v2" };
    record.preregistration.models.push(model);
    record.preregistration.conditions[2].model_ids = [model.id];
    record.preregistration.matching.find((item) => item.dimension === "model_versions")!.status = "unmatched";
    expect(refusal(register(record))).toBe("accepted");
  });
});

// #6133
describe("research experiment respelled condition definition refusals", () => {
  /** List the control arm a second time and compare it against itself. */
  function selfComparison(record: ResearchExperimentRecord): ResearchExperimentRecord {
    const copy = structuredClone(record.preregistration.conditions[0]);
    copy.condition_id = "retrieval-copy";
    copy.description = "Retrieval arm run a second time under a fresh label.";
    record.preregistration.conditions.push(copy);
    record.preregistration.endpoints[0].treatment_condition_id = copy.condition_id;
    record.assignments[1].condition_id = copy.condition_id;
    record.analyses[0].finding = "positive";
    record.analyses[0].estimate = 0.5;
    record.analyses[0].uncertainty = { kind: "interval", lower: 0, upper: 1, level: 0.95 };
    return record;
  }

  /** Copy the fixture model under a second id and point the copied arm at it. */
  function copiedModel(record: ResearchExperimentRecord, mutate: (model: ResearchExperimentRecord["preregistration"]["models"][number]) => void): ResearchExperimentRecord {
    const model = structuredClone(record.preregistration.models[0]);
    model.id = "fixture-model-copy";
    mutate(model);
    record.preregistration.models.push(model);
    record.preregistration.conditions[2].model_ids = [model.id];
    record.preregistration.matching.find((item) => item.dimension === "model_versions")!.status = "unmatched";
    return record;
  }

  it("refuses one arm listed twice beneath a decisive self-comparison when its model provider is respelled", () => {
    const record = copiedModel(selfComparison(fixture()), (model) => {
      model.provider = "synthe\u200btic";
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_CONDITION");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(researchPreregistration.safeParse(record.preregistration).success).toBe(false);
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_DUPLICATE_CONDITION");
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_DUPLICATE_CONDITION");
  });

  it("refuses the copied arm when its model name uses a compatibility spelling", () => {
    const record = copiedModel(selfComparison(fixture()), (model) => {
      model.name = "\uff46ixture-model";
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_CONDITION");
  });

  it("refuses the copied arm when its tool revision uses a compatibility spelling", () => {
    const record = selfComparison(fixture());
    const tool = structuredClone(record.preregistration.tools[0]);
    tool.id = "fixture-checker-copy";
    tool.revision = { status: "pinned", value: "fixture-v\uff11" };
    record.preregistration.tools.push(tool);
    record.preregistration.conditions[2].tool_ids = [tool.id];
    record.preregistration.matching.find((item) => item.dimension === "tool_versions")!.status = "unmatched";
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_CONDITION");
  });

  it("refuses the copied arm when the same model is listed twice under two ids", () => {
    const record = copiedModel(selfComparison(fixture()), () => {});
    record.preregistration.conditions[2].model_ids = ["fixture-model", "fixture-model-copy"];
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_CONDITION");
  });

  it("keeps the endpoint comparison refusal ahead of the respelled arm", () => {
    const record = copiedModel(selfComparison(fixture()), (model) => {
      model.provider = "synthe\u200btic";
    });
    record.preregistration.endpoints[0].treatment_condition_id =
      record.preregistration.endpoints[0].control_condition_id;
    expect(() => validateResearchPreregistration(record.preregistration)).toThrow("RESEARCH_ENDPOINT_COMPARISON");
  });

  it("keeps the control coverage refusal ahead of the respelled arm", () => {
    const record = copiedModel(selfComparison(fixture()), (model) => {
      model.provider = "synthe\u200btic";
    });
    record.preregistration.controls[1].control = record.preregistration.controls[0].control;
    expect(refusal(record)).toBe("RESEARCH_CONTROL_COVERAGE");
  });

  it("accepts a genuine third arm with its own intervention", () => {
    const record = copiedModel(selfComparison(fixture()), (model) => {
      model.provider = "synthe\u200btic";
    });
    record.preregistration.conditions[2].intervention.sha256 = `sha256:${"b".repeat(64)}`;
    // Each attempt is its own run, so the copied arm carries its own evidence.
    record.attempts.forEach((attempt, i) => attempt.evidence.forEach((item) => {
      item.sha256 = `sha256:${String(i + 1).padStart(64, "0")}`;
    }));
    expect(refusal(register(record))).toBe("accepted");
  });

  it("accepts a copied arm running a different pinned model revision", () => {
    const record = copiedModel(selfComparison(fixture()), (model) => {
      model.revision = { status: "pinned", value: "fixture-v2" };
    });
    expect(refusal(register(record))).toBe("accepted");
  });

  it("accepts a copied arm whose model provider differs in case", () => {
    const record = copiedModel(selfComparison(fixture()), (model) => {
      model.provider = "Synthetic";
    });
    expect(refusal(register(record))).toBe("accepted");
  });
});

// #5548
describe("research experiment confirmatory holdout exposure refusals", () => {
  // attempt-2 runs task-a contaminated and is excluded; attempt-1 of the
  // same lineage then runs task-a "unexposed" and stays included.
  function exposedLineage(): ResearchExperimentRecord {
    const record = fixture();
    const first = record.attempts.find((item) => item.attempt_id === "attempt-1")!;
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.task_id = "task-a";
    exposed.holdout_exposure = "contaminated";
    first.started_at = "2026-11-23T01:02:00.000Z";
    first.ended_at = "2026-11-23T01:03:00.000Z";
    record.analyses[0].included_attempt_ids = ["attempt-1", "attempt-3", "attempt-4"];
    record.analyses[0].excluded_attempts = [
      { attempt_id: "attempt-2", reason: "Contaminated holdout exposure." },
    ];
    return register(record);
  }

  it("refuses confirmatory evidence from a lineage already exposed to the same task", () => {
    const record = exposedLineage();
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("accepts a contaminated sibling attempt on a different task", () => {
    const record = exposedLineage();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.task_id = "task-b";
    register(record);
    expect(refusal(record)).toBe("accepted");
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
  });

  it("accepts a contaminated same-task attempt that starts after the included attempt ended", () => {
    const record = exposedLineage();
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.started_at = "2026-11-23T01:04:00.000Z";
    exposed.ended_at = "2026-11-23T01:05:00.000Z";
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a contaminated same-task attempt in another lineage", () => {
    const record = exposedLineage();
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.holdout_exposure = "unexposed";
    const other = record.attempts.find((item) => item.attempt_id === "attempt-4")!;
    other.task_id = "task-a";
    other.holdout_exposure = "contaminated";
    // attempt-3 (lineage-2) measures task-b, so lineage-2's task-a
    // contamination taints no included attempt; attempt-1 runs task-a
    // in lineage-1, which the lineage-2 exposure never reached.
    record.attempts.find((item) => item.attempt_id === "attempt-3")!.task_id = "task-b";
    // attempt-2 carries no observed measurement, so excluding it drops
    // no evaluable attempt from the decisive comparison.
    exposed.measurements = [
      { endpoint_id: "transfer-success", observation: { status: "missing", reason: "Evaluator produced no score." } },
    ];
    record.analyses[0].included_attempt_ids = ["attempt-1", "attempt-3"];
    record.analyses[0].excluded_attempts = [
      { attempt_id: "attempt-2", reason: "Missing outcome." },
      { attempt_id: "attempt-4", reason: "Contaminated holdout exposure." },
    ];
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a contaminated same-task sibling that never started", () => {
    const record = exposedLineage();
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.status = "not_started";
    exposed.started_at = null;
    exposed.ended_at = null;
    exposed.measurements = [
      { endpoint_id: "transfer-success", observation: { status: "missing", reason: "Attempt never started." } },
    ];
    dropUsage(record, "attempt-2");
    expect(refusal(record)).toBe("accepted");
  });

  it("refuses exposure shared across assignments of one lineage under sharing interference", () => {
    const record = exposedLineage();
    record.preregistration.assignment.unit = "cohort";
    record.preregistration.assignment.analysis_unit = "cohort";
    record.assignments[0].attempt_ids = ["attempt-1"];
    record.assignments.push({
      assignment_id: "assignment-3",
      unit_id: "cohort-3",
      lineage_id: "lineage-1",
      condition_id: "retrieval",
      eligibility: "eligible",
      eligibility_reason: "Synthetic eligible cohort.",
      attempt_ids: ["attempt-2"],
    });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.assignment_id = "assignment-3";
    register(record);
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("accepts the same cross-assignment shape without sharing interference", () => {
    const record = exposedLineage();
    record.preregistration.assignment.unit = "cohort";
    record.preregistration.assignment.analysis_unit = "cohort";
    record.preregistration.assignment.sharing_interference = false;
    record.assignments[0].attempt_ids = ["attempt-1"];
    record.assignments.push({
      assignment_id: "assignment-3",
      unit_id: "cohort-3",
      lineage_id: "lineage-1",
      condition_id: "retrieval",
      eligibility: "eligible",
      eligibility_reason: "Synthetic eligible cohort.",
      attempt_ids: ["attempt-2"],
    });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.assignment_id = "assignment-3";
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts the exposed-lineage shape in a pilot record", () => {
    const record = exposedLineage();
    // The contaminated attempt carries no observed measurement, so the
    // decisive pilot finding excludes no evaluable attempt; only the
    // confirmatory holdout rule could refuse this shape.
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.measurements = [
      { endpoint_id: "transfer-success", observation: { status: "missing", reason: "Evaluator produced no score." } },
    ];
    record.preregistration.phase = "pilot";
    record.preregistration.sampling = {
      kind: "pilot",
      feasibility_rule: { ref: "feasibility-rule", sha256: "sha256:" + "66".repeat(32), version: "synthetic-v1" },
    };
    register(record);
    expect(refusal(record)).toBe("accepted");
  });
});

// #5580
describe("research experiment confirmatory holdout content alias refusals", () => {
  // The plan lists task-a's heldout content twice, as task-a and
  // task-a-repeat (same artifact digest). attempt-2 (lineage-1) runs
  // the alias contaminated and is excluded; attempt-1 (same lineage)
  // then runs task-a "unexposed" and stays included.
  function aliasedExposure(): ResearchExperimentRecord {
    const record = fixture();
    const taskA = record.preregistration.tasks.find((item) => item.task_id === "task-a")!;
    record.preregistration.tasks.push({
      task_id: "task-a-repeat",
      split: "heldout",
      artifact: { ...taskA.artifact, ref: "task-a-repeat" },
      rights: taskA.rights,
    });
    const first = record.attempts.find((item) => item.attempt_id === "attempt-1")!;
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.task_id = "task-a-repeat";
    exposed.holdout_exposure = "contaminated";
    first.started_at = "2026-11-23T01:02:00.000Z";
    first.ended_at = "2026-11-23T01:03:00.000Z";
    record.analyses[0].included_attempt_ids = ["attempt-1", "attempt-3", "attempt-4"];
    record.analyses[0].excluded_attempts = [
      { attempt_id: "attempt-2", reason: "Contaminated holdout exposure." },
    ];
    return register(record);
  }

  it("refuses confirmatory evidence when the lineage was contaminated on an alias of the same content", () => {
    const record = aliasedExposure();
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("accepts a contaminated sibling attempt on different heldout content", () => {
    const record = aliasedExposure();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.task_id = "task-b";
    register(record);
    expect(refusal(record)).toBe("accepted");
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
  });

  it("accepts an alias contamination that starts after the included attempt ended", () => {
    const record = aliasedExposure();
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.started_at = "2026-11-23T01:04:00.000Z";
    exposed.ended_at = "2026-11-23T01:05:00.000Z";
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts an alias contamination in another lineage", () => {
    const record = aliasedExposure();
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.holdout_exposure = "unexposed";
    const other = record.attempts.find((item) => item.attempt_id === "attempt-4")!;
    other.task_id = "task-a-repeat";
    other.holdout_exposure = "contaminated";
    // attempt-3 (lineage-2) measures task-b, so lineage-2's alias
    // contamination taints no included attempt; attempt-1 runs task-a
    // in lineage-1, which the lineage-2 exposure never reached.
    record.attempts.find((item) => item.attempt_id === "attempt-3")!.task_id = "task-b";
    // attempt-2 carries no observed measurement, so excluding it drops
    // no evaluable attempt from the decisive comparison.
    exposed.measurements = [
      { endpoint_id: "transfer-success", observation: { status: "missing", reason: "Evaluator produced no score." } },
    ];
    record.analyses[0].included_attempt_ids = ["attempt-1", "attempt-3"];
    record.analyses[0].excluded_attempts = [
      { attempt_id: "attempt-2", reason: "Missing outcome." },
      { attempt_id: "attempt-4", reason: "Contaminated holdout exposure." },
    ];
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a contaminated alias sibling that never started", () => {
    const record = aliasedExposure();
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.status = "not_started";
    exposed.started_at = null;
    exposed.ended_at = null;
    exposed.measurements = [
      { endpoint_id: "transfer-success", observation: { status: "missing", reason: "Attempt never started." } },
    ];
    dropUsage(record, "attempt-2");
    expect(refusal(record)).toBe("accepted");
  });

  it("refuses alias exposure shared across assignments of one lineage under sharing interference", () => {
    const record = aliasedExposure();
    record.preregistration.assignment.unit = "cohort";
    record.preregistration.assignment.analysis_unit = "cohort";
    record.assignments[0].attempt_ids = ["attempt-1"];
    record.assignments.push({
      assignment_id: "assignment-3",
      unit_id: "cohort-3",
      lineage_id: "lineage-1",
      condition_id: "retrieval",
      eligibility: "eligible",
      eligibility_reason: "Synthetic eligible cohort.",
      attempt_ids: ["attempt-2"],
    });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.assignment_id = "assignment-3";
    register(record);
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("accepts the same cross-assignment alias shape without sharing interference", () => {
    const record = aliasedExposure();
    record.preregistration.assignment.unit = "cohort";
    record.preregistration.assignment.analysis_unit = "cohort";
    record.preregistration.assignment.sharing_interference = false;
    record.assignments[0].attempt_ids = ["attempt-1"];
    record.assignments.push({
      assignment_id: "assignment-3",
      unit_id: "cohort-3",
      lineage_id: "lineage-1",
      condition_id: "retrieval",
      eligibility: "eligible",
      eligibility_reason: "Synthetic eligible cohort.",
      attempt_ids: ["attempt-2"],
    });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.assignment_id = "assignment-3";
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts the aliased shape in a pilot record", () => {
    const record = aliasedExposure();
    // The contaminated attempt carries no observed measurement, so the
    // decisive pilot finding excludes no evaluable attempt; only the
    // confirmatory holdout rule could refuse this shape.
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.measurements = [
      { endpoint_id: "transfer-success", observation: { status: "missing", reason: "Evaluator produced no score." } },
    ];
    record.preregistration.phase = "pilot";
    record.preregistration.sampling = {
      kind: "pilot",
      feasibility_rule: { ref: "feasibility-rule", sha256: "sha256:" + "66".repeat(32), version: "synthetic-v1" },
    };
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts repeated heldout content with no contamination", () => {
    const record = fixture();
    const taskA = record.preregistration.tasks.find((item) => item.task_id === "task-a")!;
    record.preregistration.tasks.push({
      task_id: "task-a-repeat",
      split: "heldout",
      artifact: { ...taskA.artifact, ref: "task-a-repeat" },
      rights: taskA.rights,
    });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.task_id = "task-a-repeat";
    register(record);
    expect(refusal(record)).toBe("accepted");
    expect(summarizeResearchExperiment(record).findings).toEqual([
      { endpoint_id: "transfer-success", finding: "negative" },
    ]);
  });
});

// #5626
describe("research experiment confirmatory holdout unrecorded-start refusals", () => {
  // attempt-2 is declared contaminated on task-a but its outcome is
  // unknown and no start was recorded; attempt-1 of the same lineage
  // then runs task-a "unexposed" and stays included. The record cannot
  // show the contamination postdated the included measurement.
  function unrecordedContamination(): ResearchExperimentRecord {
    const record = fixture();
    const first = record.attempts.find((item) => item.attempt_id === "attempt-1")!;
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.task_id = "task-a";
    exposed.holdout_exposure = "contaminated";
    exposed.status = "unknown";
    exposed.started_at = null;
    exposed.ended_at = null;
    exposed.measurements = [
      { endpoint_id: "transfer-success", observation: { status: "missing", reason: "Attempt outcome unknown." } },
    ];
    first.started_at = "2026-11-23T01:02:00.000Z";
    first.ended_at = "2026-11-23T01:03:00.000Z";
    record.analyses[0].included_attempt_ids = ["attempt-1", "attempt-3", "attempt-4"];
    record.analyses[0].excluded_attempts = [
      { attempt_id: "attempt-2", reason: "Contaminated holdout exposure, start unrecorded." },
    ];
    return register(record);
  }

  it("refuses confirmatory evidence when a contaminated sibling attempt has no recorded start", () => {
    const record = unrecordedContamination();
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("refuses the same shape when the contaminated attempt ran an alias listing of the heldout content", () => {
    const record = unrecordedContamination();
    const taskA = record.preregistration.tasks.find((item) => item.task_id === "task-a")!;
    record.preregistration.tasks.push({ ...structuredClone(taskA), task_id: "task-a-repeat" });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.task_id = "task-a-repeat";
    register(record);
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses unrecorded-start contamination shared across assignments of one lineage", () => {
    const record = unrecordedContamination();
    record.preregistration.assignment.unit = "cohort";
    record.preregistration.assignment.analysis_unit = "cohort";
    record.assignments[0].attempt_ids = ["attempt-1"];
    record.assignments.push({
      assignment_id: "assignment-3",
      unit_id: "cohort-3",
      lineage_id: "lineage-1",
      condition_id: "retrieval",
      eligibility: "eligible",
      eligibility_reason: "Synthetic eligible cohort.",
      attempt_ids: ["attempt-2"],
    });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.assignment_id = "assignment-3";
    register(record);
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("accepts a contaminated sibling that provably never started", () => {
    const record = unrecordedContamination();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.status = "not_started";
    dropUsage(record, "attempt-2");
    expect(refusal(record)).toBe("accepted");
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
  });

  it("accepts unknown-outcome contamination whose recorded start postdates the included attempt", () => {
    const record = unrecordedContamination();
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.started_at = "2026-11-23T01:04:00.000Z";
    exposed.ended_at = "2026-11-23T01:05:00.000Z";
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts unrecorded-start contamination on different heldout content", () => {
    const record = unrecordedContamination();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.task_id = "task-b";
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts unrecorded-start contamination in another lineage", () => {
    const record = unrecordedContamination();
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.holdout_exposure = "unexposed";
    const other = record.attempts.find((item) => item.attempt_id === "attempt-4")!;
    other.task_id = "task-a";
    other.holdout_exposure = "contaminated";
    other.status = "unknown";
    other.started_at = null;
    other.ended_at = null;
    other.measurements = [
      { endpoint_id: "transfer-success", observation: { status: "missing", reason: "Attempt outcome unknown." } },
    ];
    // attempt-3 (lineage-2) measures task-b, so lineage-2's task-a
    // contamination taints no included attempt; attempt-1 runs task-a
    // in lineage-1, which the lineage-2 exposure never reached.
    record.attempts.find((item) => item.attempt_id === "attempt-3")!.task_id = "task-b";
    record.analyses[0].included_attempt_ids = ["attempt-1", "attempt-3"];
    record.analyses[0].excluded_attempts = [
      { attempt_id: "attempt-2", reason: "Missing outcome." },
      { attempt_id: "attempt-4", reason: "Contaminated holdout exposure, start unrecorded." },
    ];
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts an unknown-exposure sibling, which establishes no exposure", () => {
    const record = unrecordedContamination();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.holdout_exposure = "unknown";
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts the cross-assignment shape without sharing interference", () => {
    const record = unrecordedContamination();
    record.preregistration.assignment.unit = "cohort";
    record.preregistration.assignment.analysis_unit = "cohort";
    record.preregistration.assignment.sharing_interference = false;
    record.assignments[0].attempt_ids = ["attempt-1"];
    record.assignments.push({
      assignment_id: "assignment-3",
      unit_id: "cohort-3",
      lineage_id: "lineage-1",
      condition_id: "retrieval",
      eligibility: "eligible",
      eligibility_reason: "Synthetic eligible cohort.",
      attempt_ids: ["attempt-2"],
    });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.assignment_id = "assignment-3";
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts the unrecorded-start shape in a pilot record", () => {
    const record = unrecordedContamination();
    record.preregistration.phase = "pilot";
    record.preregistration.sampling = {
      kind: "pilot",
      feasibility_rule: { ref: "feasibility-rule", sha256: "sha256:" + "66".repeat(32), version: "synthetic-v1" },
    };
    register(record);
    expect(refusal(record)).toBe("accepted");
  });
});

// #5674
describe("research experiment confirmatory holdout simultaneous-contamination refusals", () => {
  // attempt-2 is declared contaminated on task-a and starts at the very
  // instant attempt-1 (same lineage) ends its included task-a run. The
  // record's millisecond time arithmetic cannot show the contamination
  // postdated the included measurement.
  function simultaneousContamination(): ResearchExperimentRecord {
    const record = fixture();
    const first = record.attempts.find((item) => item.attempt_id === "attempt-1")!;
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.task_id = "task-a";
    exposed.holdout_exposure = "contaminated";
    exposed.started_at = "2026-11-23T01:03:00.000Z";
    exposed.ended_at = "2026-11-23T01:04:00.000Z";
    first.started_at = "2026-11-23T01:02:00.000Z";
    first.ended_at = "2026-11-23T01:03:00.000Z";
    record.analyses[0].included_attempt_ids = ["attempt-1", "attempt-3", "attempt-4"];
    record.analyses[0].excluded_attempts = [
      { attempt_id: "attempt-2", reason: "Contaminated holdout exposure at the included attempt's end." },
    ];
    return register(record);
  }

  it("refuses confirmatory evidence when contamination begins at the instant the included attempt ended", () => {
    const record = simultaneousContamination();
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
    expect(() => summarizeResearchExperiment(record)).toThrow("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("refuses the same shape when the contaminated attempt ran an alias listing of the heldout content", () => {
    const record = simultaneousContamination();
    const taskA = record.preregistration.tasks.find((item) => item.task_id === "task-a")!;
    record.preregistration.tasks.push({ ...structuredClone(taskA), task_id: "task-a-repeat" });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.task_id = "task-a-repeat";
    register(record);
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses simultaneous contamination against a zero-duration included attempt", () => {
    const record = simultaneousContamination();
    const first = record.attempts.find((item) => item.attempt_id === "attempt-1")!;
    first.ended_at = "2026-11-23T01:02:00.000Z";
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.started_at = "2026-11-23T01:02:00.000Z";
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("refuses simultaneous contamination spelled without fractional seconds", () => {
    const record = simultaneousContamination();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.started_at = "2026-11-23T01:03:00Z";
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
    expect(researchExperimentRecord.safeParse(record).success).toBe(false);
  });

  it("refuses contamination whose start differs only below millisecond precision", () => {
    const record = simultaneousContamination();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.started_at = "2026-11-23T01:03:00.0004Z";
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("refuses simultaneous contamination shared across assignments of one lineage", () => {
    const record = simultaneousContamination();
    record.preregistration.assignment.unit = "cohort";
    record.preregistration.assignment.analysis_unit = "cohort";
    record.assignments[0].attempt_ids = ["attempt-1"];
    record.assignments.push({
      assignment_id: "assignment-3",
      unit_id: "cohort-3",
      lineage_id: "lineage-1",
      condition_id: "retrieval",
      eligibility: "eligible",
      eligibility_reason: "Synthetic eligible cohort.",
      attempt_ids: ["attempt-2"],
    });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.assignment_id = "assignment-3";
    register(record);
    expect(refusal(record)).toBe("RESEARCH_CONFIRMATORY_HOLDOUT_INVALID");
  });

  it("accepts contamination whose recorded start strictly postdates the included attempt", () => {
    const record = simultaneousContamination();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.started_at = "2026-11-23T01:03:00.001Z";
    expect(refusal(record)).toBe("accepted");
    expect(researchExperimentRecord.safeParse(record).success).toBe(true);
  });

  it("accepts simultaneous contamination on different heldout content", () => {
    const record = simultaneousContamination();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.task_id = "task-b";
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts simultaneous contamination in another lineage", () => {
    const record = simultaneousContamination();
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.holdout_exposure = "unexposed";
    const other = record.attempts.find((item) => item.attempt_id === "attempt-4")!;
    other.task_id = "task-a";
    other.holdout_exposure = "contaminated";
    other.started_at = "2026-11-23T01:03:00.000Z";
    other.ended_at = "2026-11-23T01:04:00.000Z";
    // attempt-3 (lineage-2) measures task-b, so lineage-2's task-a
    // contamination taints no included attempt; attempt-1 runs task-a
    // in lineage-1, which the lineage-2 exposure never reached.
    record.attempts.find((item) => item.attempt_id === "attempt-3")!.task_id = "task-b";
    record.analyses[0].included_attempt_ids = ["attempt-1", "attempt-3"];
    record.analyses[0].excluded_attempts = [
      { attempt_id: "attempt-2", reason: "Missing outcome." },
      { attempt_id: "attempt-4", reason: "Contaminated holdout exposure at the included attempt's end." },
    ];
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts an unknown-exposure sibling starting at the included attempt's end", () => {
    const record = simultaneousContamination();
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.holdout_exposure = "unknown";
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts a contaminated sibling that provably never started", () => {
    const record = simultaneousContamination();
    const exposed = record.attempts.find((item) => item.attempt_id === "attempt-2")!;
    exposed.status = "not_started";
    exposed.started_at = null;
    exposed.ended_at = null;
    exposed.measurements = [
      { endpoint_id: "transfer-success", observation: { status: "missing", reason: "Attempt never started." } },
    ];
    dropUsage(record, "attempt-2");
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts the cross-assignment shape without sharing interference", () => {
    const record = simultaneousContamination();
    record.preregistration.assignment.unit = "cohort";
    record.preregistration.assignment.analysis_unit = "cohort";
    record.preregistration.assignment.sharing_interference = false;
    record.assignments[0].attempt_ids = ["attempt-1"];
    record.assignments.push({
      assignment_id: "assignment-3",
      unit_id: "cohort-3",
      lineage_id: "lineage-1",
      condition_id: "retrieval",
      eligibility: "eligible",
      eligibility_reason: "Synthetic eligible cohort.",
      attempt_ids: ["attempt-2"],
    });
    record.attempts.find((item) => item.attempt_id === "attempt-2")!.assignment_id = "assignment-3";
    register(record);
    expect(refusal(record)).toBe("accepted");
  });

  it("accepts the simultaneous-contamination shape in a pilot record", () => {
    const record = simultaneousContamination();
    record.preregistration.phase = "pilot";
    record.preregistration.sampling = {
      kind: "pilot",
      feasibility_rule: { ref: "feasibility-rule", sha256: "sha256:" + "66".repeat(32), version: "synthetic-v1" },
    };
    register(record);
    expect(refusal(record)).toBe("accepted");
  });
});

// #6315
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

  it("refuses an exact re-listing under the same artifact binding", () => {
    const record = fixture();
    record.resources.entries.push({
      ...structuredClone(record.resources.entries[0]),
      entry_id: "knowledge-production-second-artifact",
      economic_fact_id: "fact-knowledge-production-second-artifact",
    });
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
  });

  it("refuses a respelled re-listing under the same artifact binding", () => {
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
    expect(refusal(record)).toBe("RESEARCH_DUPLICATE_ECONOMIC_FACT");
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

  it("accepts a receipt re-bound to a second attempt and credited to an artifact", () => {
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

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  researchPreregistration,
  type ResearchExperimentRecord,
} from "../../src/api/researchExperimentSchemas";

function fixture(): ResearchExperimentRecord {
  return JSON.parse(
    readFileSync(
      new URL(
        "./fixtures/research-experiment.negative.synthetic.v1.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
}

describe("researchPreregistration endpoint comparison (schema alone)", () => {
  it("accepts the unmodified fixture preregistration", () => {
    expect(
      researchPreregistration.safeParse(fixture().preregistration).success,
    ).toBe(true);
  });

  it("rejects an endpoint comparing a condition against itself", () => {
    const record = fixture();
    const endpoint = record.preregistration.endpoints[0]!;
    endpoint.treatment_condition_id = endpoint.control_condition_id;
    const parsed = researchPreregistration.safeParse(record.preregistration);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["endpoints", 0, "treatment_condition_id"],
          }),
        ]),
      );
    }
  });

  it("rejects an endpoint naming a condition outside the roster", () => {
    const control = fixture();
    control.preregistration.endpoints[0]!.control_condition_id =
      "no-such-condition";
    expect(
      researchPreregistration.safeParse(control.preregistration).success,
    ).toBe(false);

    const treatment = fixture();
    treatment.preregistration.endpoints[0]!.treatment_condition_id =
      "no-such-condition";
    expect(
      researchPreregistration.safeParse(treatment.preregistration).success,
    ).toBe(false);
  });
});

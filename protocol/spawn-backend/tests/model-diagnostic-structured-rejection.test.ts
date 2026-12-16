import { describe, expect, it } from "vitest";
import {
  diagnosticSchema, initialDiagnostic,
} from "../src/model-diagnostics";

const rejectionFacts = [
  { structured_output_rejection: "raw_json" as const },
  { structured_output_rejection: "schema" as const },
  { structured_output_rejection: "contract" as const },
  { action_schema_issues: [{ code: "invalid_type" as const, path: ["steps" as const] }] },
];

describe("model diagnostic structured-output rejection facts", () => {
  it("refuses rejection facts beside an explicit not-observed provider response", () => {
    // A structured-output rejection (and the action-schema issues behind
    // a schema rejection) is produced by validating the provider's
    // output, so it cannot exist when the diagnostic itself says no
    // provider response was observed, exactly like the usage/identity
    // verdicts the schema already refuses there.
    for (const facts of rejectionFacts) {
      expect(
        diagnosticSchema.safeParse({ ...initialDiagnostic(), ...facts }).success,
        JSON.stringify(facts),
      ).toBe(false);
      expect(
        diagnosticSchema.safeParse({
          ...initialDiagnostic(),
          gateway_invoked: true,
          gateway_response_observed: true,
          ...facts,
        }).success,
        JSON.stringify(facts),
      ).toBe(false);
    }
  });

  it("keeps observed, legacy and empty-fact diagnostics", () => {
    for (const facts of rejectionFacts) {
      expect(diagnosticSchema.safeParse({
        ...initialDiagnostic(),
        gateway_invoked: true,
        gateway_response_observed: true,
        provider_response_observed: true,
        ...facts,
      }).success).toBe(true);
      // Legacy nulls keep their meaning beside downstream facts.
      expect(diagnosticSchema.safeParse({
        ...initialDiagnostic(true),
        ...facts,
      }).success).toBe(true);
    }
    // An empty issue list names no rejected output.
    expect(diagnosticSchema.safeParse({
      ...initialDiagnostic(),
      action_schema_issues: [],
    }).success).toBe(true);
  });
});

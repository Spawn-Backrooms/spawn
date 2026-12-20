import { describe, expect, it } from "vitest";
import {
  diagnosticSchema,
  initialDiagnostic,
  projectJsonParseError,
} from "../src/model-diagnostics";

const observed = {
  ...initialDiagnostic(),
  gateway_invoked: true,
  gateway_response_observed: true,
  provider_response_observed: true,
};
const parses = (output_json_error: unknown) =>
  diagnosticSchema.safeParse({ ...observed, output_json_error }).success;

function projected(source: string) {
  try {
    JSON.parse(source);
  } catch (error) {
    return projectJsonParseError(error, source.length, source);
  }
  throw new Error("expected JSON.parse failure");
}

describe("model diagnostic output JSON side facts", () => {
  it("keeps every shape projectJsonParseError emits", () => {
    for (const source of ['{"a":1}{"a":1}', '{"a":1}[2]', '{"a":1} x', '{"a":1', "{x}"]) {
      expect(parses(projected(source))).toBe(true);
    }
  });

  it("refuses side facts the projection cannot emit", () => {
    const trailing = { category: "trailing_content", offset_utf16: 7 } as const;
    for (const shape of [
      // Side facts exist only for trailing content.
      { category: "syntax", offset_utf16: 3, prefix_valid: true, suffix_valid: true, prefix_kind: "object", suffix_kind: "object", identical_json_values: true },
      // Both sides are judged together.
      { ...trailing, prefix_valid: true, prefix_kind: "object" },
      // A kind names a side that parsed.
      { ...trailing, prefix_valid: false, suffix_valid: true, prefix_kind: "object", suffix_kind: "array" },
      // Identity is compared only when both sides parsed, and equal values share a kind.
      { ...trailing, prefix_valid: true, suffix_valid: false, prefix_kind: "object", identical_json_values: false },
      { ...trailing, prefix_valid: true, suffix_valid: true, prefix_kind: "object", suffix_kind: "array", identical_json_values: true },
      // A side that parsed carries its kind, and two parsed sides carry identity.
      { ...trailing, prefix_valid: true, suffix_valid: true },
      { ...trailing, prefix_valid: true, suffix_valid: false },
      { ...trailing, prefix_valid: true, suffix_valid: true, prefix_kind: "object", suffix_kind: "object" },
    ]) {
      expect(parses(shape)).toBe(false);
    }
  });
});

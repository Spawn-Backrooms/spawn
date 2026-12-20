import { describe, expect, it } from "vitest";
import {
  diagnosticSchema,
  initialDiagnostic,
  projectContentFormat,
} from "../src/model-diagnostics";

const observed = {
  ...initialDiagnostic(),
  gateway_invoked: true,
  gateway_response_observed: true,
  provider_response_observed: true,
};
const parses = (facts: object) =>
  diagnosticSchema.safeParse({ ...observed, ...facts }).success;

describe("model diagnostic response content facts", () => {
  it("keeps every shape projectContentFormat emits", () => {
    for (const content of ['{"ok":true}', "", "  ", "```json\n{}\n```", "text", null, undefined, 7, true, {}, [], 1n]) {
      expect(parses(projectContentFormat(content))).toBe(true);
    }
    // Diagnostics written before these facts carry none of them.
    expect(parses({})).toBe(true);
  });

  it("refuses content facts that disagree on whether the content was a string", () => {
    for (const facts of [
      { response_content_type: "string", response_content_utf8_bytes: null, response_content_wrapper: "json_like" },
      { response_content_type: "string", response_content_utf8_bytes: 11, response_content_wrapper: "non_string" },
      { response_content_type: "object", response_content_utf8_bytes: 11, response_content_wrapper: "non_string" },
      { response_content_type: "null", response_content_utf8_bytes: null, response_content_wrapper: "empty" },
    ]) {
      expect(parses(facts)).toBe(false);
    }
  });
});

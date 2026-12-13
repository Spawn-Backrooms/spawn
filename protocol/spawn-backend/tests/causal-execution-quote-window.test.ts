import { describe, expect, it } from "vitest";
import {
  digest,
  validate,
  type Dataset,
  type Registration,
} from "../src/trading/causal/domain";

// The execution tape is checked before any record, so this only needs the
// fields validate() reads up to that point.
const check = (quote_expires_at_ms: number) => {
  const dataset = {
    assets: [{ id: "a" }, { id: "b" }],
    records: [],
    execution_tape: [
      {
        decision_at_ms: 1000,
        event_at_ms: 1500,
        available_at_ms: 2000,
        expires_at_ms: 3000,
        quote_observed_at_ms: 1900,
        quote_expires_at_ms,
      },
    ],
  } as unknown as Dataset;
  const registration = {
    dataset_hash: digest(dataset),
    assets: dataset.assets,
    // A duplicate offset is refused right after the tape is accepted.
    trailing_offsets_ms: [1, 1],
  } as unknown as Registration;
  return () => validate(dataset, registration);
};

describe("execution tape quote window", () => {
  it.each([1200, 1899, 1900])(
    "refuses a quote observed at 1900 that expires at %i",
    (expires) => expect(check(expires)).toThrow("EXECUTION_TAPE_AMBIGUITY"),
  );
  it("accepts a quote that expires just after it was observed", () => {
    expect(check(1901)).toThrow("DUPLICATE_SAMPLE");
  });
});

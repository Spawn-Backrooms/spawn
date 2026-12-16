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
  it("refuses a quote that expires after it was observed but before availability", () => {
    // Observed 1900, available 2000: expiry at 1901 or 2000 means the
    // quote was dead when the tape entry became available.
    expect(check(1901)).toThrow("EXECUTION_TAPE_AMBIGUITY");
    expect(check(2000)).toThrow("EXECUTION_TAPE_AMBIGUITY");
  });
  it("accepts a quote still live when the tape entry becomes available", () => {
    expect(check(2001)).toThrow("DUPLICATE_SAMPLE");
  });
});

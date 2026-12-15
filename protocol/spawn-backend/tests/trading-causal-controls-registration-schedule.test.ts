import { describe, expect, it } from "vitest";
import {
  controlsRegistrationSchema, FIXED_REGISTER,
} from "../src/trading/causal/controls-domain";
import { digest } from "../src/trading/causal/domain";

const asset = (mint: string) => ({
  chain: "fixture-chain", mint, token_program: "fixture-program",
  decimals: 6, issuer: null,
});
const registration = () => ({
  schema_version: 1 as const,
  implementation_version: "causal-controls.v2" as const,
  dataset_hash: "dataset-hash",
  assets: [asset("mint-base"), asset("mint-quote")],
  estimator: "fixed-trailing-arithmetic-mean.v1" as const,
  fitting: "none" as const,
  family: "price-residual-controls.v1" as const,
  trailing_offsets_ms: [1000, 2000],
  mark_max_age_ms: 60000, max_leg_skew_ms: 1000, horizon_ms: 2000,
  embargo_ms: 2000, signal_delay_ms: 1000, initial_quote_raw: "100000000",
  arms: ["sentiment-flow", "price-flow-only", "quote-residual",
    "delayed-residual"] as const,
  stress: ["fee1-delay500", "fee1-delay2000", "fee2-delay500",
    "fee2-delay2000"] as const,
  splits: [
    { name: "train" as const, start_ms: 0, end_ms: 100000,
      decisions: [10000] },
    { name: "calibration" as const, start_ms: 104000, end_ms: 204000,
      decisions: [114000] },
    { name: "test" as const, start_ms: 208000, end_ms: 308000,
      decisions: [218000] },
  ],
  shuffle_seed: 1729 as const,
  donor_rule: "strictly-earlier-in-split-semantic-cluster-hash.v1" as const,
  fixed_register_hash: digest(FIXED_REGISTER),
});
const clone = () =>
  JSON.parse(JSON.stringify(registration())) as ReturnType<typeof registration>;
const parse = (r: unknown) => controlsRegistrationSchema.safeParse(r).success;

describe("causal controls registration schedule", () => {
  it("accepts a schedule validate() can run", () => {
    expect(parse(registration())).toBe(true);
  });

  it("refuses schedules validate() refuses", () => {
    const reversed = clone();
    reversed.splits = [reversed.splits[2], reversed.splits[1],
      reversed.splits[0]] as never;
    expect(parse(reversed)).toBe(false);

    const inverted = clone();
    inverted.splits[0].start_ms = 100000;
    inverted.splits[0].end_ms = 0;
    expect(parse(inverted)).toBe(false);

    const overlapping = clone();
    overlapping.splits[1].start_ms = 101000;
    expect(parse(overlapping)).toBe(false);

    const outside = clone();
    outside.splits[0].decisions = [999999];
    expect(parse(outside)).toBe(false);

    const unordered = clone();
    unordered.splits[0].decisions = [20000, 10000];
    expect(parse(unordered)).toBe(false);

    const duplicatedOffsets = clone();
    duplicatedOffsets.trailing_offsets_ms = [1000, 1000];
    expect(parse(duplicatedOffsets)).toBe(false);

    const sameAsset = clone();
    sameAsset.assets = [asset("mint-base"), asset("mint-base")] as never;
    expect(parse(sameAsset)).toBe(false);

    // validate() identifies an asset by chain:mint (ASSET_AMBIGUITY), so
    // the same mint at a different scale is still one asset as both legs.
    const sameMintOtherScale = clone();
    sameMintOtherScale.assets = [
      asset("mint-base"),
      { ...asset("mint-base"), decimals: 18 },
    ] as never;
    expect(parse(sameMintOtherScale)).toBe(false);
  });
});

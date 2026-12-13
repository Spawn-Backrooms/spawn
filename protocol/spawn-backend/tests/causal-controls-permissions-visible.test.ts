import { describe, expect, it } from "vitest";
import { datasetSchema, digest } from "../src/trading/causal/domain";
import {
  FIXED_REGISTER,
  controlsRegistrationSchema,
  validateControls,
} from "../src/trading/causal/controls-domain";

// A declared permission is the human-readable attestation that a dataset
// may be used for these controls: trim() alone let a permission made only
// of blank-rendering characters through the DECLARED_PERMISSION_REQUIRED
// gate while declaring nothing, and it was then carried verbatim into the
// training-fit input. Same BLANK set the causal domain test uses.
const BLANK = ["", "   ", "\u200b", "\u2800", "\u0085", "\u0007", "\uFFF9", "\u{13430}"];

const asset = {
  chain: "solana:mainnet-beta",
  mint: "mint_1",
  token_program: "token_2022",
  decimals: 6,
  issuer: { issuer_id: "issuer_1", instrument_id: "instrument_1" },
};
const asset2 = {
  ...asset,
  mint: "mint_2",
  issuer: { issuer_id: "issuer_1", instrument_id: "instrument_2" },
};

function makeDataset(permissions: string) {
  return datasetSchema.parse({
    schema_version: 1,
    classification: "authored_synthetic",
    fixture: null,
    source_version: "source-1",
    permissions,
    assets: [asset, asset2],
    conditions: {
      spread_bps: 0,
      impact_bps: 0,
      trading_fee_bps: 0,
      execution_fee_quote_raw: "0",
      quote_lifetime_ms: 1000,
      stock_session_available: true,
    },
    records: [],
    execution_tape: [],
  });
}

function makeRegistration(dataset: ReturnType<typeof makeDataset>) {
  return controlsRegistrationSchema.parse({
    schema_version: 1,
    implementation_version: "causal-controls.v2",
    dataset_hash: digest(dataset),
    assets: [asset, asset2],
    estimator: "fixed-trailing-arithmetic-mean.v1",
    fitting: "none",
    trailing_offsets_ms: [1000],
    mark_max_age_ms: 1000,
    max_leg_skew_ms: 0,
    horizon_ms: 0,
    embargo_ms: 0,
    signal_delay_ms: 1000,
    initial_quote_raw: "1",
    arms: ["sentiment-flow", "price-flow-only", "quote-residual", "delayed-residual"],
    stress: ["fee1-delay500", "fee1-delay2000", "fee2-delay500", "fee2-delay2000"],
    splits: [
      { name: "train", start_ms: 0, end_ms: 1000, decisions: [1] },
      { name: "calibration", start_ms: 1000, end_ms: 2000, decisions: [1001] },
      { name: "test", start_ms: 2000, end_ms: 3000, decisions: [2001] },
    ],
    family: "price-residual-controls.v1",
    shuffle_seed: 1729,
    donor_rule: "strictly-earlier-in-split-semantic-cluster-hash.v1",
    fixed_register_hash: digest(FIXED_REGISTER),
  });
}

describe("causal controls declared permission visibility", () => {
  it("accepts a visible permission declaration", () => {
    const dataset = makeDataset("synthetic fixture — no external data");
    expect(() => validateControls(dataset, makeRegistration(dataset))).not.toThrow();
  });

  it("refuses a blank-rendering-only permission declaration", () => {
    for (const blank of BLANK) {
      const dataset = makeDataset(blank);
      expect(() => validateControls(dataset, makeRegistration(dataset))).toThrow(
        "DECLARED_PERMISSION_REQUIRED",
      );
    }
  });

  it("accepts visible prose with embedded blank-rendering characters", () => {
    const dataset = makeDataset("licensed\u200b from vendor");
    expect(() => validateControls(dataset, makeRegistration(dataset))).not.toThrow();
  });
});

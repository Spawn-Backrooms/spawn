import { describe, expect, it } from "vitest";
import { hasVisibleLabel, hasVisibleText } from "../../src/api/visibleText";
import {
  hasVisibleText as backendHasVisibleText,
  remoteDomainError,
} from "../src/common";
import { providerDisplaySchema } from "../../src/features/models/providerDisplaySchema";

// A lone surrogate is not a Unicode scalar value: UTF-8 encoding
// writes it as U+FFFD, so distinct lone surrogates collide as the
// same stored text. A noncharacter (U+FDD0-U+FDEF, U+FFFE, U+FFFF)
// is permanently unassigned and must not be interchanged. A value
// made only of either renders as nothing of its own, so it must not
// count as visible text, a visible label, or a visible identifier.
// Valid astral characters (surrogate pairs) are unaffected.
const SURROGATE_OR_NONCHARACTER_ONLY = [
  "\uD800",
  "\uDC00",
  "\uD800\uD800",
  "\uFFFE",
  "\uFFFF",
  "\uFDD0",
  "\uD800\uFFFE",
  " \uDC00 ",
  "\u2800\uD800",
];

describe("visible text refuses surrogate-only and noncharacter-only values", () => {
  it("hasVisibleText and hasVisibleLabel refuse them", () => {
    for (const value of SURROGATE_OR_NONCHARACTER_ONLY) {
      expect(hasVisibleText(value)).toBe(false);
      expect(hasVisibleLabel(value)).toBe(false);
      expect(backendHasVisibleText(value)).toBe(false);
    }
    // Marks on a surrogate-only base stay invisible; real text and
    // valid astral characters keep their visible content.
    expect(hasVisibleLabel("\uD800\u0301")).toBe(false);
    expect(hasVisibleText("a\uD800")).toBe(true);
    expect(hasVisibleText("\u{1F600}")).toBe(true);
    expect(hasVisibleLabel("Cafe\u0301")).toBe(true);
  });

  it("a surrogate-only model_selection_id names no model", () => {
    const display = {
      model_selection_id: "\uD800",
      name: "Model v1",
      output_modalities: ["text"],
      input_usd_per_million_tokens: "1.00",
      output_usd_per_million_tokens: "2.00",
      token_price_status: "known" as const,
      has_conditional_pricing: false,
      additional_price_dimensions: [] as string[],
      additional_prices: [],
    };
    expect(providerDisplaySchema.safeParse(display).success).toBe(false);
    expect(
      providerDisplaySchema.safeParse({
        ...display,
        model_selection_id: "\uFFFE",
      }).success,
    ).toBe(false);
  });

  it("a surrogate-only remote error code falls back instead of naming a code", () => {
    const error = remoteDomainError(
      500,
      { code: "\uD800", message: "\uDC00" },
      "REMOTE_ERROR",
    );
    expect(error.code).toBe("REMOTE_ERROR");
    // The surrogate-only message is dropped, so the error carries
    // the fallback code as its message instead of invisible text.
    expect(error.message).toBe("REMOTE_ERROR");
  });

  it("a noncharacter-only remote error code falls back the same way", () => {
    for (const code of ["\uFFFE", "\uFDD0", "\u{1FFFE}"]) {
      const error = remoteDomainError(500, { code, message: "boom" }, "REMOTE_ERROR");
      expect(error.code).toBe("REMOTE_ERROR");
      expect(error.message).toBe("boom");
    }
  });

  it("a surrogate or noncharacter suffix cannot disguise a real code", () => {
    // The code strip removes the invisible suffix, so the exact-code
    // rule in betaInternalRetryable still sees BETA_TOKEN_REQUIRED
    // and keeps the shortfall non-retryable internally.
    for (const suffix of ["\uD800", "\uFFFE"]) {
      const error = remoteDomainError(
        500,
        { code: `BETA_TOKEN_REQUIRED${suffix}`, message: "pay up", retryable: true },
        "REMOTE_ERROR",
      );
      expect(error.code).toBe("BETA_TOKEN_REQUIRED");
      expect(error.retryable).toBe(false);
    }
    // Controls: a valid code and a valid astral character pass through.
    expect(remoteDomainError(500, { code: "RATE_LIMITED" }, "REMOTE_ERROR").code).toBe("RATE_LIMITED");
    expect(remoteDomainError(500, { code: "CODE\u{1F600}" }, "REMOTE_ERROR").code).toBe("CODE\u{1F600}");
  });
});

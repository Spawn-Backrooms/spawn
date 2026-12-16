import { describe, expect, it } from "vitest";
import { hasVisibleLabel, hasVisibleText, remoteDomainError } from "../src/common";

// Private-use and noncharacter code points have no assigned glyph: a code
// or message made only of them renders as nothing, like the
// blank-rendering spellings already refused, and a private-use suffix on
// BETA_TOKEN_REQUIRED must not evade the exact-code non-retryable rule.
describe("common private-use/noncharacter text", () => {
  it("treats text of only such code points as not visible", () => {
    for (const text of ["\uE000", "\uF8FF", "\u{F0000}", "\uFDD0", "\uFFFE", "\u{1FFFE}", "\uE000\uFDD0"]) {
      expect(hasVisibleText(text), JSON.stringify(text)).toBe(false);
      expect(hasVisibleLabel(text), JSON.stringify(text)).toBe(false);
    }
    expect(hasVisibleText("Deep\uE003fried")).toBe(true);
    expect(hasVisibleLabel("cafe\u0301")).toBe(true);
  });

  it("strips a private-use suffix from a remote error code", () => {
    const error = remoteDomainError(
      402,
      { code: "BETA_TOKEN_REQUIRED\uE000", retryable: true, message: "\uE000" },
      "FALLBACK",
    );
    expect(error.code).toBe("BETA_TOKEN_REQUIRED");
    expect(error.retryable).toBe(false);
    expect(error.message).toBe("BETA_TOKEN_REQUIRED");
  });
});

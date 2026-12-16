import { expect, it } from "vitest";
import { hasVisibleLabel, hasVisibleText } from "../../src/api/visibleText";
import { message } from "../../src/api/schemas";
import { providerDisplaySchema } from "../../src/features/models/providerDisplaySchema";

const display = {
  model_selection_id: "vendor/model", name: "Model", output_modalities: ["text"],
  input_usd_per_million_tokens: "1", output_usd_per_million_tokens: "2",
  token_price_status: "known", has_conditional_pricing: false,
  additional_price_dimensions: [], additional_prices: [],
};

it("preserves visible multilingual prose, decomposed marks, spacing marks and emoji", () => {
  const texts = [
    "Cafe\u0301", "क्षमा", "می\u200cروم", "ภาษาไทย\u200bต่อไป",
    "\u093e", "👩‍👩‍👧‍👦", "🏳️‍🌈", "line one\nline two",
    "\u{1f3f4}\u{e0067}\u{e0062}\u{e0077}\u{e006c}\u{e0073}\u{e007f}",
  ];
  for (const text of texts) {
    expect(message.parse({ message_id: "m1", role: "user", text }).text).toBe(text);
    expect(providerDisplaySchema.parse({ ...display, model_selection_id: text }).model_selection_id).toBe(text);
  }
});

it("treats mixed invisible fillers and unattached marks as one label check", () => {
  for (const text of ["\u0301\u200d", "\u2800\u0301", "\u0085\u20dd", "\uFFF9\u0301"]) {
    expect(providerDisplaySchema.safeParse({ ...display, model_selection_id: text }).success).toBe(false);
  }
});

it("text of only private-use or noncharacter code points is not visible", () => {
  for (const text of ["\uE000", "\uF8FF", "\u{10FFFD}", "\uFDD0", "\uFFFE", "\u{1FFFE}", "\uE000\uFDD0"]) {
    expect(hasVisibleText(text), JSON.stringify(text)).toBe(false);
    expect(hasVisibleLabel(text), JSON.stringify(text)).toBe(false);
  }
  // Embedded in visible text they stay untouched (inspect-only predicate).
  expect(hasVisibleText("Deep\uE003fried")).toBe(true);
  expect(hasVisibleLabel("cafe\u0301")).toBe(true);
});

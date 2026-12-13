import { describe, expect, it } from "vitest";
import { config } from "../../src/api/roomSchemas";

// A zero-width space, soft hyphen or Hangul filler renders as nothing
// inside a question or shot id, so it must not let the same entry in
// twice; backrooms/check.mjs applies the same duplicate key.
describe("room config duplicate keys strip invisible fillers", () => {
  it("rejects a question respelled with invisible fillers", () => {
    for (const question of ["What\u200b is X?", "What is X?\u00ad", "What is X?\u3164"]) {
      const result = config.safeParse({
        kind: "research",
        questions: ["What is X?", question],
        citation_policy: "provided_sources_only",
      });
      expect(result.success, question).toBe(false);
      if (!result.success)
        expect(result.error.issues.map((issue) => issue.message)).toContain(
          "Duplicate question in questions",
        );
    }
  });

  it("rejects a shot_id respelled with a Hangul filler", () => {
    const shot = (shot_id: string) => ({
      shot_id,
      description: "Shot.",
      duration_seconds: null,
    });
    const result = config.safeParse({
      kind: "video",
      storyboard: "Board.",
      shots: [shot("intro 1"), shot("intro 1\u3164")],
    });
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues.map((issue) => issue.message)).toContain(
        "Duplicate shot_id in shots",
      );
  });

  it("keeps questions differing only by a ZWNJ distinct", () => {
    // A ZWNJ shapes the rendered words, unlike the fillers above.
    expect(
      config.safeParse({
        kind: "research",
        questions: ["\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645?", "\u0645\u06cc\u062e\u0648\u0627\u0647\u0645?"],
        citation_policy: "provided_sources_only",
      }).success,
    ).toBe(true);
  });
});

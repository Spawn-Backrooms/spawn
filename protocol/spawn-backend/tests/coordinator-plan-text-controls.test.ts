import { describe, expect, it } from "vitest";
import {
  coordinatorPlanOutput,
  coordinatorPlanningContract,
  coordinatorReviewSchema,
  planSchema,
} from "../src/core/coordinator-contract";

const research = () => coordinatorPlanningContract("research", "1000", "100");
const plan = {
  summary: "Find cited facts, then synthesize.",
  specialists: [
    { key: "r", name: "Researcher", instructions: "Extract cited facts from S1.", role: "researcher" },
    { key: "s", name: "Synthesizer", instructions: "Write the brief from reviewed findings.", role: "synthesizer" },
  ],
  steps: [
    { step_id: "find", brief: "Cite S1 facts.", specialist_key: "r", depends_on: [] },
    { step_id: "write", brief: "Synthesize.", specialist_key: "s", depends_on: ["find"] },
  ],
};

describe("coordinator plan text controls", () => {
  it("refuses bidi, C1 and NUL characters embedded in plan text", () => {
    for (const bad of [
      { ...plan, summary: "Approve \u202eplan" },
      { ...plan, specialists: [{ ...plan.specialists[0], name: "Researcher\u2066" }, plan.specialists[1]] },
      { ...plan, specialists: [{ ...plan.specialists[0], instructions: "Extract\u0085facts" }, plan.specialists[1]] },
      { ...plan, steps: [{ ...plan.steps[0], brief: "Cite\u0000S1" }, plan.steps[1]] },
    ]) {
      expect(() => coordinatorPlanOutput(JSON.stringify(bad), research())).toThrow();
    }
  });

  it("refuses a lone surrogate in plan and review text", () => {
    expect(planSchema.safeParse({ ...plan, summary: "Checked \ud800output" }).success).toBe(false);
    expect(
      coordinatorReviewSchema.safeParse({
        decision: "approve",
        candidate_hash: "sha256:" + "a".repeat(64),
        evidence: "Checked \ud800output",
      }).success,
    ).toBe(false);
  });

  it("keeps tab, newline and script-shaping joiners in visible text", () => {
    const visible = {
      ...plan,
      specialists: [
        { ...plan.specialists[0], instructions: "Extract facts.\n\tCite S1 \u200cverbatim." },
        plan.specialists[1],
      ],
    };
    expect(coordinatorPlanOutput(JSON.stringify(visible), research())).toEqual(visible);
  });
});

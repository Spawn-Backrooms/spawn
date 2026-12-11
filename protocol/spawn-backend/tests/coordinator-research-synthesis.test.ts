import { describe, expect, it } from "vitest";
import {
  coordinatorPlanOutput,
  coordinatorPlanningContract,
} from "../src/core/coordinator-contract";

const contract = () => coordinatorPlanningContract("research", "700", "100");
const specialists = [
  { key: "r", name: "Researcher", instructions: "Extract cited facts.", role: "researcher" },
  { key: "s", name: "Synthesizer", instructions: "Write the brief.", role: "synthesizer" },
];
const plan = (steps: unknown[], specs: unknown[] = specialists) => ({
  summary: "Find cited facts, then synthesize.",
  specialists: specs,
  steps,
});
const step = (step_id: string, specialist_key: string, depends_on: string[] = []) => ({
  step_id,
  brief: `Do ${step_id}.`,
  specialist_key,
  depends_on,
});

describe("research plan synthesis composition", () => {
  it("accepts research steps feeding one final synthesis", () => {
    const valid = plan([
      step("find", "r"),
      step("find2", "r", ["find"]),
      step("write", "s", ["find", "find2"]),
    ]);
    expect(coordinatorPlanOutput(JSON.stringify(valid), contract())).toEqual(valid);
  });

  it("rejects a multi-step research plan with no synthesis step", () => {
    const noSynthesis = plan(
      [step("find", "r"), step("find2", "r", ["find"])],
      [specialists[0]],
    );
    expect(() =>
      coordinatorPlanOutput(JSON.stringify(noSynthesis), contract()),
    ).toThrow();
  });

  it("rejects a synthesis that does not directly depend on every research step", () => {
    const orphaned = plan([
      step("find", "r"),
      step("find2", "r"),
      step("write", "s", ["find"]),
    ]);
    expect(() =>
      coordinatorPlanOutput(JSON.stringify(orphaned), contract()),
    ).toThrow();
  });

  it("rejects two synthesis steps", () => {
    const twoSyntheses = plan([
      step("find", "r"),
      step("draft", "s", ["find"]),
      step("write", "s", ["find", "draft"]),
    ]);
    expect(() =>
      coordinatorPlanOutput(JSON.stringify(twoSyntheses), contract()),
    ).toThrow();
  });

  it("still accepts a single-step research plan under a larger budget", () => {
    const single = plan([step("find", "r")], [specialists[0]]);
    expect(coordinatorPlanOutput(JSON.stringify(single), contract())).toEqual(single);
  });
});

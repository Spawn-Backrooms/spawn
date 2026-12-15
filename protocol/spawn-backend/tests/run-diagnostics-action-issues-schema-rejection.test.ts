import { describe, expect, it } from "vitest";
import { runDiagnostics } from "../../src/api/schemas";
import { coordinatorStructuredOutput } from "../src/core/coordinator-contract";

const candidate = "sha256:" + "a".repeat(64);
const review = { kind: "coordinator_review_json_v1" as const, candidate_hash: candidate };
const plan = { kind: "coordinator_plan_json_v2" as const, room_kind: "coding" as const, max_steps: 1 };

// The diagnostic facts the coordinator writes while it refuses one output.
function rejected(source: string, contract: Parameters<typeof coordinatorStructuredOutput>[1]) {
  const diagnostic: Record<string, unknown> = { version: 1, evidence_complete: true };
  expect(() =>
    coordinatorStructuredOutput(source, contract, (update) => Object.assign(diagnostic, update)),
  ).toThrow();
  return diagnostic;
}
const parses = (diagnostic: Record<string, unknown>) =>
  runDiagnostics.safeParse({
    calls: [{ call_id: "call-1", state: "released", held_micro_usd: "0", spent_micro_usd: null, diagnostic }],
  }).success;

describe("runDiagnostics action schema issues", () => {
  it("keeps every rejection the coordinator writes", () => {
    const written = [
      rejected("{", review),
      rejected(JSON.stringify({ decision: "approve", candidate_hash: candidate, evidence: " " }), review),
      rejected(JSON.stringify({ decision: "approve", candidate_hash: "sha256:" + "b".repeat(64), evidence: "ok" }), review),
      rejected(JSON.stringify({ summary: "s" }), plan),
    ];
    expect(written.map((d) => d.structured_output_rejection)).toEqual(["raw_json", "schema", "contract", "schema"]);
    for (const diagnostic of written) expect(parses(diagnostic)).toBe(true);
  });

  it("refuses action schema issues beside any other rejection", () => {
    const issues = [{ code: "invalid_type", path: ["evidence"] }];
    for (const structured_output_rejection of [undefined, "raw_json", "contract"]) {
      expect(
        parses({ version: 1, evidence_complete: true, structured_output_rejection, action_schema_issues: issues }),
      ).toBe(false);
    }
  });
});

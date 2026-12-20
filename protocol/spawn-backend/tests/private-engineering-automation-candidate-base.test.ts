import { expect, test } from "vitest";
// @ts-expect-error -- untyped ESM module
import { ENGINEERING_AUTOMATIC_CANDIDATE_SCHEMA, verifyAutomaticCandidate } from "../src/core/private-engineering-automation.mjs";

const HEX = "a".repeat(64);
const BASE = "b".repeat(40);
const terms = {
  repository: "org/repo",
  commit: BASE,
  review_verification: { entry_point: "scripts/check.mjs", node_version: "v24.0.0" },
  review_automation: { candidate_schema: ENGINEERING_AUTOMATIC_CANDIDATE_SCHEMA },
};
const source = { assignment_id: "assign_1", assignment_hash: HEX };
const evidence = (candidateCommit: string) =>
  JSON.stringify({
    schema: ENGINEERING_AUTOMATIC_CANDIDATE_SCHEMA,
    repository: "org/repo",
    base_commit: BASE,
    candidate_commit: candidateCommit,
    candidate_tree: "c".repeat(40),
    assignment_id: "assign_1",
    assignment_sha256: `sha256:${HEX}`,
    entry_point: "scripts/check.mjs",
    node_version: "v24.0.0",
  });

test("verifyAutomaticCandidate refuses a candidate pointer naming the base commit itself", () => {
  // The pointer is the only candidate identity that may cross into the
  // independent reviewer room. Naming the approved base as the candidate
  // would send the unchanged base through automatic review and verdict
  // release as if the executor had produced a candidate change.
  expect(() => verifyAutomaticCandidate(evidence(BASE), terms, source)).toThrow(
    "ENGINEERING_REVIEW_AUTOMATION_EVIDENCE",
  );
  expect(() => verifyAutomaticCandidate(evidence("d".repeat(40)), terms, source)).not.toThrow();
});

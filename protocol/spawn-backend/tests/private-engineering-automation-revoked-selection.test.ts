import { createHash } from "node:crypto";
import { expect, test } from "vitest";
// @ts-expect-error -- untyped ESM module
import { ENGINEERING_AUTOMATIC_CANDIDATE_SCHEMA, planAutomaticReview } from "../src/core/private-engineering-automation.mjs";

const canonicalJson = (value: unknown): string =>
  value === null || typeof value !== "object"
    ? JSON.stringify(value)
    : Array.isArray(value)
      ? `[${value.map(canonicalJson).join(",")}]`
      : `{${Object.keys(value)
          .sort()
          .map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`)
          .join(",")}}`;
const hash = (text: string) =>
  `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;
const HEX = "a".repeat(64);
const GIT = "b".repeat(40);

function fixture(candidateName = "candidate.json") {
  const coordinator = {
    owner_id: "coord_owner",
    project_id: "coord_proj",
    room_id: "coord_room",
    installation_id: "coord_inst",
    bot_id: "coord_bot",
    client_id: "coord_client",
    grant_epoch: 1,
    room_policy_revision: 1,
  };
  const executor = {
    owner_id: "eng_owner",
    project_id: "eng_proj",
    room_id: "eng_room",
    installation_id: "exec_inst",
    bot_id: "exec_bot",
    client_id: "exec_client",
    grant_epoch: 1,
    room_policy_revision: 1,
  };
  const reviewer = {
    owner_id: "coord_owner",
    project_id: "coord_proj",
    room_id: "rev_room",
    room_revision: 1,
    installation_id: "rev_inst",
    bot_id: "rev_bot",
    client_id: "rev_client",
    grant_epoch: 1,
    room_policy_revision: 1,
  };
  const terms = {
    version: "spawn.private-engineering-coordination.v1",
    task_ref: "task_1",
    engineering: { owner_id: "eng_owner", project_id: "eng_proj", room_id: "eng_room", room_revision: 1 },
    coordinator,
    executor,
    repository: "org/repo",
    commit: GIT,
    brief_sha256: `sha256:${HEX}`,
    delivery_ms: 60_000,
    expires_at_ms: 200_000,
    review_verification: { entry_point: "scripts/check.mjs", node_version: "v24.0.0" },
    review_automation: {
      version: "spawn.private-engineering-review-automation.v1",
      reviewer,
      candidate_name: "candidate.json",
      candidate_schema: ENGINEERING_AUTOMATIC_CANDIDATE_SCHEMA,
      verdict_name: "verdict.json",
      delivery_ms: 60_000,
      release_verdict: true,
    },
  };
  const manifest = {
    version: 1,
    provenance_kind: "external_executor",
    job_id: "assign_1",
    installation_id: executor.installation_id,
    grant_epoch: executor.grant_epoch,
    lease_generation: 1,
    artifacts: [
      {
        upload_id: "up_1",
        descriptor: {
          name: candidateName,
          media_type: "text/plain",
          sha256: HEX,
          size_bytes: 128,
        },
      },
    ],
  };
  const original = { assignment_id: "assign_1", assignment_hash: HEX };
  const root = { id: hash(canonicalJson(terms)), state: "dispatched", terms, original };
  const source = {
    ...original,
    owner_id: executor.owner_id,
    project_id: executor.project_id,
    room_id: executor.room_id,
    installation_id: executor.installation_id,
    bot_id: executor.bot_id,
    grant_epoch: executor.grant_epoch,
    lease_generation: 1,
    state: "submitted",
    submission: { manifest_hash: hash(canonicalJson(manifest)).slice(7), manifest },
  };
  return { root, source };
}

function plan(selection: unknown, candidateName?: string) {
  const { root, source } = fixture(candidateName);
  return planAutomaticReview({
    root,
    source,
    selection,
    reviewAssignment: null,
    now: 100_000,
    hash,
    canonicalJson,
  });
}

test("a revoked review selection stops even when the candidate artifact is no longer present", () => {
  // Control: with no selection, the missing candidate artifact is still refused,
  // and a revoked selection with the artifact present already stops.
  expect(() => plan(null, "renamed.json")).toThrow("ENGINEERING_REVIEW_AUTOMATION_FILE");
  expect(plan({ state: "revoked" })).toEqual({ state: "stopped" });
  // Revocation is terminal for the review: the planner must not keep demanding
  // the candidate artifact (which retention may have removed) before stopping.
  expect(plan({ state: "revoked" }, "renamed.json")).toEqual({ state: "stopped" });
});

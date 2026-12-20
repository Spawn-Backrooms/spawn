import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- untyped ESM helper module
import { existingResearchFiles } from "../src/core/research-file-handoff.mjs";
import * as wire from "../src/core/research-exchange.mjs";

const sha256 = (s: string) => "sha256:" + createHash("sha256").update(s).digest("hex");

const descriptor = {
  name: "proof.txt",
  media_type: "text/plain",
  size_bytes: 12,
  sha256: "0".repeat(64),
};
const selection = { job_id: "job-1", upload_id: "upload-1" };
const identity = {
  owner_id: "owner-a",
  project_id: "proj-a",
  room_id: "room-a",
  installation_id: "inst-1",
  agent_id: "agent-1",
  installation_epoch: 1,
};

function build(author: Record<string, unknown>, fields: Record<string, unknown>) {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE external_artifact_retention (upload_id TEXT, submission_hash TEXT)");
  const sql = { exec: (q: string, ...p: unknown[]) => db.prepare(q).all(...(p as never[])) };
  const manifest: Record<string, unknown> = {
    version: 1,
    provenance_kind: "external_executor",
    job_id: "job-1",
    artifacts: [{ upload_id: "upload-1", descriptor }],
  };
  if (fields.installation_id !== undefined) manifest.installation_id = fields.installation_id;
  if (fields.installation_epoch !== undefined) manifest.grant_epoch = fields.installation_epoch;
  if (fields.lease_generation !== undefined) manifest.lease_generation = fields.lease_generation;
  const manifestHash = sha256(wire.canonicalJson(manifest)).slice(7);
  db.prepare("INSERT INTO external_artifact_retention VALUES (?, ?)").run("upload-1", manifestHash);
  const assignment: Record<string, unknown> = {
    kind: "owner_assignment",
    assignment_id: "job-1",
    state: "submitted",
    submission: { manifest_hash: manifestHash, manifest },
  };
  for (const key of ["owner_id", "project_id", "room_id", "installation_id"] as const) {
    if (fields[key] !== undefined) assignment[key] = fields[key];
  }
  if (fields.agent_id !== undefined) assignment.bot_id = fields.agent_id;
  if (fields.installation_epoch !== undefined) assignment.grant_epoch = fields.installation_epoch;
  if (fields.lease_generation !== undefined) assignment.lease_generation = fields.lease_generation;
  const upload: Record<string, unknown> = {
    upload_id: "upload-1",
    state: "verified",
    purged: false,
    job_id: "job-1",
    descriptor,
  };
  if (fields.installation_id !== undefined) upload.installation_id = fields.installation_id;
  if (fields.installation_epoch !== undefined) upload.grant_epoch = fields.installation_epoch;
  if (fields.lease_generation !== undefined) upload.lease_generation = fields.lease_generation;
  const files = existingResearchFiles(
    sql,
    { read: () => assignment },
    { read: () => upload },
    {},
    wire,
    sha256,
  );
  const source = {
    kind: "file",
    manifest_ref: "manifest-1",
    manifest_sha256: "sha256:" + manifestHash,
    artifact_ref: "artifact-1",
    sha256: "sha256:" + descriptor.sha256,
    size_bytes: descriptor.size_bytes,
  };
  return { db, inspect: () => files.inspect(selection, source, author) };
}

describe("existingResearchFiles author identity binding", () => {
  it("refuses a pin when author and assignment identity fields are both missing", () => {
    const missing = build({}, {});
    try {
      expect(missing.inspect).toThrow("RESEARCH_FILE_SOURCE");
    } finally {
      missing.db.close();
    }

    const { installation_epoch: _epoch, ...authorWithoutEpoch } = identity;
    const noEpoch = build(authorWithoutEpoch, { ...authorWithoutEpoch, lease_generation: 1 });
    try {
      expect(noEpoch.inspect).toThrow("RESEARCH_FILE_SOURCE");
    } finally {
      noEpoch.db.close();
    }
  });

  it("still pins a file for a fully identified author", () => {
    const valid = build(identity, { ...identity, lease_generation: 1 });
    try {
      expect(valid.inspect()).toMatchObject({ job_id: "job-1", upload_id: "upload-1", descriptor });
    } finally {
      valid.db.close();
    }
  });
});

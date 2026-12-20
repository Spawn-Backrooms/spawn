import { describe, expect, it } from "vitest";
import { artifactManifestSchema } from "../src/commissioning/contracts";

const HASH = `sha256:${"a".repeat(64)}`;
const manifest = (mime_type: string) => ({
  schema_version: "commission_manifest.v1" as const,
  order_id: "order_1",
  terms_hash: HASH,
  attempt_id: "attempt_1",
  executor_agent_id: "agent_1",
  executor_agent_version: 1,
  items: [
    {
      deliverable_name: "report",
      schema: "md_v1",
      artifact_id: "art_1",
      artifact_revision: 1,
      content_hash: HASH,
      byte_length: 128,
      mime_type,
      license_hash: HASH,
      provenance_hash: HASH,
    },
  ],
  checks: [
    { acceptance_test: "includes methodology", passed: true, evidence_hash: HASH },
  ],
});

describe("commissioning manifest mime_type parameters", () => {
  it("accepts a single parameter and distinct parameters", () => {
    expect(artifactManifestSchema.safeParse(manifest("text/plain; charset=utf-8")).success).toBe(true);
    expect(
      artifactManifestSchema.safeParse(manifest("text/plain; charset=utf-8; format=flowed")).success,
    ).toBe(true);
    // A quoted value containing "; charset=" is one parameter, not two.
    expect(
      artifactManifestSchema.safeParse(manifest('text/plain; note="; charset=x"; charset=utf-8')).success,
    ).toBe(true);
  });

  it("refuses a repeated parameter, including a case-variant spelling", () => {
    expect(
      artifactManifestSchema.safeParse(manifest("text/plain; charset=utf-8; charset=ascii")).success,
    ).toBe(false);
    expect(
      artifactManifestSchema.safeParse(manifest("text/plain; CHARSET=utf-8; charset=ascii")).success,
    ).toBe(false);
  });
});

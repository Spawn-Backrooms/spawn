import { describe, expect, it } from "vitest";
import { artifact } from "../../src/api/roomSchemas";

function makeFindingsArtifact(citationIds: string[]) {
  return {
    artifact_id: "art-1",
    room_id: "room-1",
    kind: "research_findings" as const,
    title: "Findings",
    content: {
      type: "research_findings" as const,
      summary: "Summary",
      findings: [{ claim: "Claim A", citation_context_ids: citationIds }],
    },
    status: "proposed" as const,
    revision: 1,
    content_hash: "sha256:abc",
    provenance: {
      source: "model_generated" as const,
      task_id: null,
      run_id: null,
      workflow_id: null,
      agent_id: null,
      agent_version: null,
      context_ids: ["ctx-1"],
      input_artifact_ids: [],
      execution_mode: "live" as const,
    },
    created_at: "2026-12-07T00:00:00.000Z",
    updated_at: "2026-12-07T00:00:00.000Z",
  };
}

describe("research_findings citation_context_ids uniqueness", () => {
  it("accepts distinct citation_context_ids", () => {
    const parsed = artifact.safeParse(makeFindingsArtifact(["ctx-1", "ctx-2"]));
    expect(parsed.success).toBe(true);
  });

  it("rejects duplicate citation_context_ids", () => {
    const parsed = artifact.safeParse(makeFindingsArtifact(["ctx-1", "ctx-1"]));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["content", "findings", 0, "citation_context_ids"],
            message: "Duplicate citation_context_id in finding",
          }),
        ]),
      );
    }
  });
});

import { describe, expect, it } from "vitest";
import { artifact } from "../../src/api/roomSchemas";

function makeArtifact(contextIds: string[], inputArtifactIds: string[]) {
  return {
    artifact_id: "art-1",
    room_id: "room-1",
    kind: "text" as const,
    title: "Note",
    content: { type: "text" as const, text: "hello" },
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
      context_ids: contextIds,
      input_artifact_ids: inputArtifactIds,
      execution_mode: "none" as const,
    },
    created_at: "2026-12-08T00:00:00Z",
    updated_at: "2026-12-08T00:00:00Z",
  };
}

describe("artifact.provenance ID uniqueness", () => {
  it("accepts distinct context_ids and input_artifact_ids", () => {
    const parsed = artifact.safeParse(
      makeArtifact(["ctx-1", "ctx-2"], ["art-a", "art-b"]),
    );
    expect(parsed.success).toBe(true);
  });

  it("rejects duplicate context_ids", () => {
    const parsed = artifact.safeParse(makeArtifact(["ctx-1", "ctx-1"], []));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["provenance", "context_ids"],
            message: "Duplicate context_id in artifact.provenance.context_ids",
          }),
        ]),
      );
    }
  });

  it("rejects duplicate input_artifact_ids", () => {
    const parsed = artifact.safeParse(makeArtifact([], ["art-a", "art-a"]));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["provenance", "input_artifact_ids"],
            message:
              "Duplicate artifact_id in artifact.provenance.input_artifact_ids",
          }),
        ]),
      );
    }
  });
});

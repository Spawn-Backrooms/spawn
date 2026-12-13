import { describe, expect, it } from "vitest";
import { artifact } from "../../src/api/roomSchemas";

function makeArtifact(provenance: Record<string, unknown>) {
  return {
    artifact_id: "art-1",
    room_id: "room-1",
    kind: "text",
    title: "Notes",
    content: { type: "text", text: "hello" },
    status: "proposed",
    revision: 1,
    content_hash: "hash",
    provenance: {
      source: "model_generated",
      task_id: null,
      run_id: null,
      workflow_id: null,
      agent_id: null,
      agent_version: null,
      context_ids: [],
      input_artifact_ids: [],
      execution_mode: "live",
      ...provenance,
    },
    created_at: "2026-12-12T00:00:00Z",
    updated_at: "2026-12-12T00:00:00Z",
  };
}

describe("roomSchemas artifact provenance agent identity", () => {
  it("rejects an agent_version with no agent_id", () => {
    // A version number names a revision of one agent; without the
    // agent_id it attributes the artifact to nobody in particular.
    const parsed = artifact.safeParse(makeArtifact({ agent_version: 3 }));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["provenance", "agent_version"],
          }),
        ]),
      );
    }
  });

  it("accepts a paired agent_id and agent_version, and neither", () => {
    expect(
      artifact.safeParse(
        makeArtifact({ agent_id: "agent-1", agent_version: 3 }),
      ).success,
    ).toBe(true);
    expect(artifact.safeParse(makeArtifact({})).success).toBe(true);
    expect(
      artifact.safeParse(makeArtifact({ agent_id: "agent-1" })).success,
    ).toBe(true);
  });
});

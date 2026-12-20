import { describe, expect, it } from "vitest";
import { content, room } from "../../src/api/roomSchemas";

const at = "2026-12-12T00:00:00.000Z";
const findings = (ids: string[]) => ({
  type: "research_findings" as const,
  summary: "Summary",
  findings: [{ claim: "Claim 1", citation_context_ids: ids }],
});
const storedRoom = (ids: string[]) => ({
  room_id: "room-1", project_id: "project-1", revision: 1, kind: "research" as const,
  name: "Room", description: "A room.", visibility: "private" as const, brief: "A brief.",
  config: { kind: "research" as const, questions: ["q1"], citation_policy: "provided_sources_only" as const },
  roles: [], linked_tasks: [], capabilities: [], session: null,
  context: [{
    context_id: "ctx-1", kind: "note" as const, title: "Note", text: "Source text.", path: null, url: null,
    content_hash: "hash-1", provenance: "owner_provided_unverified" as const, created_at: at,
  }],
  artifacts: [{
    artifact_id: "artifact-1", room_id: "room-1", kind: "research_findings" as const, title: "Findings",
    content: findings(ids), status: "proposed" as const, revision: 1, content_hash: "hash-2",
    provenance: {
      source: "model_generated" as const, task_id: null, run_id: null, workflow_id: null, agent_id: null,
      agent_version: null, context_ids: ["ctx-1"], input_artifact_ids: [], execution_mode: "none" as const,
    },
    created_at: at, updated_at: at,
  }],
  created_at: at, updated_at: at,
});

describe("roomSchemas research_findings citation_context_ids", () => {
  it("accepts distinct citation_context_ids within a finding and shared citations across findings", () => {
    expect(
      content.safeParse({
        type: "research_findings",
        summary: "Summary",
        findings: [
          { claim: "Claim 1", citation_context_ids: ["ctx-1", "ctx-2"] },
          { claim: "Claim 2", citation_context_ids: ["ctx-1"] },
        ],
      }).success,
    ).toBe(true);
  });

  // The backend can store a finding that cites one context twice, and the
  // room schema reads stored rooms: refusing the repeat would make the
  // whole room unreadable.
  it("still reads a stored room whose finding cites one context twice", () => {
    expect(room.safeParse(storedRoom(["ctx-1"])).success).toBe(true);
    expect(room.parse(storedRoom(["ctx-1", "ctx-1"])).artifacts[0]!.content).toEqual(findings(["ctx-1", "ctx-1"]));
  });
});

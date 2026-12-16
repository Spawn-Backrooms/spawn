import { describe, expect, it } from "vitest";
import { artifact, room, workflow } from "../../src/api/roomSchemas";

const CREATED = "2026-12-16T10:00:00Z";
const BEFORE = "2026-12-16T09:59:59Z";

const makeArtifact = (created_at: string, updated_at: string) => ({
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
  },
  created_at,
  updated_at,
});

const role = {
  role_id: "role-1",
  role: "researcher" as const,
  agent_id: "agent-1",
  agent_version: 1,
  assigned_at: CREATED,
};

const makeWorkflow = (created_at: string, updated_at: string) => ({
  workflow_id: "wf-1",
  room_id: "room-1",
  revision: 1,
  kind: "research_findings" as const,
  state: "draft" as const,
  brief: "A brief.",
  context_snapshot: [],
  role_snapshot: [role],
  steps: [],
  artifact_ids: [],
  execution: null,
  reason: null,
  created_at,
  updated_at,
});

const makeRoom = (
  created_at: string,
  updated_at: string,
  sessionCreated = CREATED,
  sessionUpdated = CREATED,
) => ({
  room_id: "room-1",
  project_id: "project-1",
  revision: 1,
  kind: "research" as const,
  name: "Room",
  description: "A room.",
  visibility: "private" as const,
  brief: "A brief.",
  config: {
    kind: "research" as const,
    questions: ["q1"],
    citation_policy: "provided_sources_only" as const,
  },
  roles: [role],
  context: [],
  linked_tasks: [],
  artifacts: [],
  capabilities: [],
  session: {
    session_id: "session-1",
    state: "idle" as const,
    reason: null,
    adapter_id: null,
    created_at: sessionCreated,
    updated_at: sessionUpdated,
  },
  created_at,
  updated_at,
});

describe("roomSchemas timestamp order", () => {
  it("refuses artifact, workflow, room, and session updated_at earlier than created_at", () => {
    const cases = [
      artifact.safeParse(makeArtifact(CREATED, BEFORE)),
      workflow.safeParse(makeWorkflow(CREATED, BEFORE)),
      room.safeParse(makeRoom(CREATED, BEFORE)),
      room.safeParse(makeRoom(CREATED, CREATED, CREATED, BEFORE)),
    ];
    for (const parsed of cases) {
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(
          parsed.error.issues.some(
            (issue) =>
              issue.message === "updated_at must not precede created_at",
          ),
        ).toBe(true);
      }
    }
    const session = room.safeParse(makeRoom(CREATED, CREATED, CREATED, BEFORE));
    if (!session.success) {
      expect(session.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: ["session", "updated_at"] }),
        ]),
      );
    }
  });

  it("compares instants across timezone spellings", () => {
    // 17:00+07:00 is 10:00Z, so 09:59:59Z still precedes it.
    expect(
      artifact.safeParse(makeArtifact("2026-12-16T17:00:00+07:00", BEFORE))
        .success,
    ).toBe(false);
    expect(
      artifact.safeParse(
        makeArtifact("2026-12-16T17:00:00+07:00", "2026-12-16T10:00:00Z"),
      ).success,
    ).toBe(true);
  });

  it("keeps equal, later, and non-date retained stamps valid", () => {
    expect(artifact.safeParse(makeArtifact(CREATED, CREATED)).success).toBe(true);
    expect(workflow.safeParse(makeWorkflow(CREATED, "2026-12-16T11:00:00Z")).success).toBe(true);
    expect(room.safeParse(makeRoom("retained", "also retained")).success).toBe(true);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { roomDefinitionRequest } from "../../src/core/room-lifecycle-request";
import { power } from "../../src/core/room-lifecycle-observation";
import { backroomsFixture } from "./backrooms-host.fixture";

const all: ReturnType<typeof backroomsFixture>[] = [];
const fixture = () => { const f = backroomsFixture(); all.push(f); return f; };
afterEach(() => { for (const f of all.splice(0)) f.close(); });

describe("equivalent room skills update", () => {
  it("records its receipt only in the fenced commit phase, without admission", async () => {
    const f = fixture(), room = f.createRoom();
    const command = (key: string, expected_revision: number) => ({
      action: "skills" as const,
      room_id: room.room_id,
      key,
      body: { expected_revision, local_capability_tags: ["alpha"] },
    });
    const admit = vi.fn(async () => {});
    const updated = await roomDefinitionRequest(
      f.sql, f.workspace, f.rooms, f.session, command("skills-first", 1),
      async () => {}, async (commit) => commit(), admit,
    );
    expect(updated.revision).toBe(2);
    expect(admit).toHaveBeenCalledTimes(1);
    expect(f.counts().commands).toBe(1);
    const lease = power(f.sql, room.room_id)?.lease_generation;

    // The same tags are an equivalent PUT: it still gets its own durable
    // receipt, without admission (no wake invalidation, no lease
    // retirement), but as a fresh command it must pass the session
    // fence. Revoking inside the fence must refuse it without the
    // receipt having been recorded during preflight.
    await expect(roomDefinitionRequest(
      f.sql, f.workspace, f.rooms, f.session, command("skills-equivalent", 2),
      async () => {},
      async (commit) => { f.revoke(); return commit(); },
      admit,
    )).rejects.toThrow("SESSION_REVOKED");
    expect(admit).toHaveBeenCalledTimes(1);
    expect(f.counts().commands).toBe(1);
    expect(f.rooms.get(room.room_id).revision).toBe(2);
    expect(power(f.sql, room.room_id)?.lease_generation).toBe(lease);
  });
});

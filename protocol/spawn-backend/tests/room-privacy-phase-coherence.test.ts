import { describe, expect, it } from "vitest";
import { roomPrivacySchema } from "../../src/api/roomPrivacy";
const base = { version: "spawn.room-privacy.v1", engine: "rings", profile: "spawn.private-text.v1" } as const;
const checkpoint = { roomId: "a".repeat(64), uniqueAddress: "b".repeat(64), stateCommitment: "c".repeat(64), revision: "1" };
describe("room privacy phase coherence", () => {
  it("rejects a needs_attention room whose phase is ready", () => {
    expect(roomPrivacySchema.safeParse({ ...base, state: "needs_attention", phase: "ready", reason: "PRIVATE_ROOM_CHECKPOINT_STALE", retryable: true, checkpoint }).success).toBe(false);
  });
  it.each(["needs_attention", "submitted_unknown", "transaction_expired", null])("keeps a needs_attention room at phase %j", (phase) => {
    expect(roomPrivacySchema.safeParse({ ...base, state: "needs_attention", phase, reason: "PRIVATE_ROOM_CHECKPOINT_STALE", retryable: true, checkpoint }).success).toBe(true);
  });
  it("keeps the ready and pending states unchanged", () => {
    expect(roomPrivacySchema.safeParse({ ...base, state: "ready", phase: "ready", reason: null, retryable: false, checkpoint }).success).toBe(true);
    expect(roomPrivacySchema.safeParse({ ...base, state: "pending", phase: "submitted_unknown", reason: null, retryable: true, checkpoint: null }).success).toBe(true);
    expect(roomPrivacySchema.safeParse({ ...base, state: "pending", phase: "ready", reason: null, retryable: true, checkpoint }).success).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { roomDefinitionCommand } from "../../src/core/room-definition";
import { roomLifecycleCommand } from "../../src/core/room-lifecycle-contracts";

const secretKeys = [
  "sk-1234567890abcdef",
  "ghp_" + "a".repeat(36),
];

describe("room command idempotency keys", () => {
  it("accepts ordinary keys", () => {
    expect(
      roomLifecycleCommand.safeParse({
        room_id: "room_1",
        action: "restart",
        key: "restart-2026-12-16-1",
        expected_revision: 1,
      }).success,
    ).toBe(true);
    expect(
      roomDefinitionCommand.safeParse({
        action: "clone",
        room_id: "room_1",
        key: "clone-2026-12-16-1",
        body: {},
      }).success,
    ).toBe(true);
  });

  it("refuses credential-shaped keys that would be retained in receipts", () => {
    for (const key of secretKeys) {
      expect(
        roomLifecycleCommand.safeParse({
          room_id: "room_1",
          action: "power-off",
          key,
          expected_revision: 1,
        }).success,
      ).toBe(false);
      expect(
        roomDefinitionCommand.safeParse({
          action: "clone",
          room_id: "room_1",
          key,
          body: {},
        }).success,
      ).toBe(false);
    }
  });
});

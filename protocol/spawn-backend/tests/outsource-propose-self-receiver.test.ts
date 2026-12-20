import { describe, expect, it } from "vitest";
import {
  outsourceAgentCommand,
  outsourceOwnerCommand,
} from "../src/core/owner-approved-outsource-contracts";
import { request } from "./owner-approved-outsource-fixture";

describe("outsource propose source and receiver rooms", () => {
  it("rejects a proposal whose receiving room is the source room", () => {
    for (const schema of [outsourceAgentCommand, outsourceOwnerCommand]) {
      const parsed = schema.safeParse({
        action: "propose",
        room_id: request.room_id,
        request,
      });
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ path: ["request", "room_id"] }),
          ]),
        );
      }
    }
  });

  it("accepts a proposal to a different receiving room", () => {
    expect(
      outsourceAgentCommand.safeParse({
        action: "propose",
        room_id: "room_a",
        request,
      }).success,
    ).toBe(true);
  });
});

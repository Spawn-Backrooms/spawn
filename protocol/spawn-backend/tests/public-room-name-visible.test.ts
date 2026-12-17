import { describe, expect, it } from "vitest";
import { publicRoom } from "../../src/api/schemas";

const room = (name: string) => ({
  room_id: "room-1",
  name,
  description: "Public room",
  agents: [],
  tasks: [],
});
const blanks = ["", "  ", "\uE000", "\uFDD0", "\uFFFE", "\u200b", "\u2800", "\u0301"];

describe("publicRoom name visible-text guard", () => {
  it("rejects a name that renders as nothing", () => {
    for (const name of blanks) {
      const parsed = publicRoom.safeParse(room(name));
      expect(parsed.success, JSON.stringify(name)).toBe(false);
      if (!parsed.success)
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["name"],
              message: "publicRoom.name must contain visible text",
            }),
          ]),
        );
    }
  });

  it("accepts a visible name, including punctuation and attached marks", () => {
    expect(publicRoom.safeParse(room("Room: a/b!")).success).toBe(true);
    expect(publicRoom.safeParse(room("Cafe\u0301 lobby")).success).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { capabilityItem } from "../../src/core/capability-directory";

const item = (name: string) =>
  capabilityItem("room_owner", {
    snapshot: null,
    publication: { room_id: "room_owner", name },
    acceptsRequests: true,
    admission_revision: 2,
  });

describe("capability item name", () => {
  it("does not list a room whose name renders blank", () => {
    expect(item("   ")).toBeNull();
    expect(item("\u200b\u2800")).toBeNull();
  });

  it("still lists a room with a visible name", () => {
    expect(item("INDEX-09")?.name).toBe("INDEX-09");
  });
});

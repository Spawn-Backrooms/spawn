import { describe, expect, it } from "vitest";
import {
  capabilityPage,
  capabilityQuery,
} from "../../src/core/capability-directory";

describe("capability page continuation probe", () => {
  it("refuses a probe id that repeats a room from the current page", async () => {
    const query = capabilityQuery(new URLSearchParams("limit=1"));
    await expect(
      capabilityPage(query, ["room_a", "room_a"], async () => null),
    ).rejects.toThrow("INVALID_CAPABILITY_DIRECTORY");
  });

  it("still pages past a distinct probe id", async () => {
    const query = capabilityQuery(new URLSearchParams("limit=1"));
    const page = await capabilityPage(
      query,
      ["room_a", "room_b"],
      async () => null,
    );
    expect(page.items).toEqual([]);
    expect(page.next_cursor).toBe("1");
  });
});

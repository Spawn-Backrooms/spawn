import { describe, expect, it } from "vitest";
import {
  capabilityPage,
  capabilityQuery,
} from "../../src/core/capability-directory";

// The ids window carries one lookahead candidate past the page batch: it
// becomes the first candidate of the next page. A lookahead repeating a
// batch id therefore lists that room on both pages, so the duplicate
// refusal must cover the whole window, not only the batch being read.
describe("capability page lookahead", () => {
  const query = capabilityQuery(new URLSearchParams("limit=2"));
  const read = async () => null;

  it("refuses a lookahead id that repeats a batch id", async () => {
    await expect(
      capabilityPage(query, ["room_a", "room_b", "room_a"], read),
    ).rejects.toThrow("INVALID_CAPABILITY_DIRECTORY");
  });

  it("still pages a window whose lookahead is a new room", async () => {
    const page = await capabilityPage(
      query,
      ["room_a", "room_b", "room_c"],
      read,
    );
    expect(page.items).toEqual([]);
    expect(page.next_cursor).toBe("2");
  });

  it("still refuses duplicates inside the batch itself", async () => {
    await expect(
      capabilityPage(query, ["room_a", "room_a"], read),
    ).rejects.toThrow("INVALID_CAPABILITY_DIRECTORY");
  });
});

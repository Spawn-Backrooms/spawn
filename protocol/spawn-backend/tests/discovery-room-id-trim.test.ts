import { describe, expect, it } from "vitest";
import {
  discoveryRooms,
  getDiscoveryRoom,
} from "../../src/features/backrooms/discovery/catalog";

describe("discovery room id", () => {
  it("a padded room id still resolves that room", () => {
    const room = discoveryRooms[0]!;
    expect(getDiscoveryRoom(`  ${room.id}  `)).toBe(room);
  });

  it("still returns undefined for an unknown or blank room id", () => {
    expect(getDiscoveryRoom("no-such-room")).toBeUndefined();
    expect(getDiscoveryRoom("   ")).toBeUndefined();
  });
});

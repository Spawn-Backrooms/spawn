import { describe, expect, it } from "vitest";
import {
  buildDiscoveryRooms,
  discoveryRooms,
  getDiscoveryRoom,
} from "../../src/features/backrooms/discovery/catalog";
import type { DiscoveryDefinition } from "../../src/features/backrooms/discovery/catalogTypes";

function definition(
  overrides: Partial<DiscoveryDefinition> = {},
): DiscoveryDefinition {
  return {
    id: "ROOM-01",
    name: "ROOM-01",
    district: "visual",
    topic: "screen",
    capability: "Shot planning",
    tags: [],
    brief: "brief",
    method: "method",
    workspaceKind: "video",
    nativeCapabilities: [],
    requirements: "requirements",
    residents: [{ id: "planner", name: "Planner", kind: "agent" }],
    workflow: [{ id: "step-01", roleId: "planner", action: "Plan." }],
    output: "output",
    acceptance: "acceptance",
    exchanges: [],
    ...overrides,
  } as DiscoveryDefinition;
}

describe("discovery catalogue identities are checked at build time", () => {
  it("the shipped catalogue resolves every room by its own id", () => {
    const ids = discoveryRooms.map((room) => room.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const room of discoveryRooms) {
      expect(getDiscoveryRoom(room.id)).toBe(room);
      for (const resident of room.residents) {
        expect(resident.instruction.length).toBeGreaterThan(0);
      }
    }
  });

  it("a duplicated room id cannot shadow the earlier room", () => {
    expect(() => buildDiscoveryRooms([definition(), definition()])).toThrow(
      "DUPLICATE_DISCOVERY_ROOM:ROOM-01",
    );
  });

  it("a duplicated resident id cannot share one role's duties", () => {
    expect(() =>
      buildDiscoveryRooms([
        definition({
          residents: [
            { id: "planner", name: "Planner", kind: "agent" },
            { id: "planner", name: "Second planner", kind: "agent" },
          ],
        }),
      ]),
    ).toThrow("DUPLICATE_DISCOVERY_RESIDENT:ROOM-01:planner");
  });

  it("a workflow step naming no resident cannot drop its action", () => {
    expect(() =>
      buildDiscoveryRooms([
        definition({
          workflow: [{ id: "step-01", roleId: "ghost", action: "Plan." }],
        }),
      ]),
    ).toThrow("UNKNOWN_DISCOVERY_WORKFLOW_ROLE:ROOM-01:step-01:ghost");
  });
});

import { describe, expect, it, vi } from "vitest";
import catalogue from "../../../catalogue/backroom-manifests.v1.json";
import { resolveForkManifest } from "../../src/core/room-fork-manifest";
import { forkCatalogueRoom, type RoomForkStoragePort } from "../../src/core/room-fork-store";
import type { RoomWorkspace } from "../../src/room-contracts";

const source = resolveForkManifest(
  catalogue.manifests.find((m) => m.source_kind === "blueprint")!.room_id,
)!;

function freshRoom(overrides: Partial<RoomWorkspace> = {}): RoomWorkspace {
  return {
    room_id: "room_fresh",
    project_id: "project_1",
    revision: 1,
    kind: source.archetype,
    name: "Fork",
    description: "",
    visibility: "private",
    brief: "",
    config: { kind: "coding", language: null, repository_label: null },
    roles: [],
    context: [],
    linked_tasks: [],
    artifacts: [],
    capabilities: [],
    session: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as RoomWorkspace;
}

function hostReturning(stored: RoomWorkspace) {
  const put = vi.fn();
  const host = {
    principal: { owner_id: "owner_1", project_id: "project_1", wallet_public_key: "wallet" },
    atomic: (operation: () => unknown) => operation(),
    assertDiscoveryScope: () => {},
    create: () => freshRoom(),
    stored: () => stored,
    checked: () => stored,
    put,
    event: vi.fn(),
    enrollPrivate: (id: string) => freshRoom({ room_id: id }),
    changed: (room: RoomWorkspace) => room,
  } as unknown as RoomForkStoragePort;
  return { host, put };
}

describe("forkCatalogueRoom fresh-row identity", () => {
  it("refuses a retained room owned by someone else instead of reassigning it", () => {
    const { host, put } = hostReturning(freshRoom({ owner_id: "owner_2" }));
    expect(() => forkCatalogueRoom(host, source, undefined, {} as never)).toThrow(
      "FORK_LIVE_AUTHORITY_FORBIDDEN",
    );
    expect(put).not.toHaveBeenCalled();
  });

  it("refuses a stored row that is not the room just created", () => {
    for (const stored of [
      freshRoom({ room_id: "room_other" }),
      freshRoom({ project_id: "project_2" }),
    ]) {
      const { host, put } = hostReturning(stored);
      expect(() => forkCatalogueRoom(host, source, undefined, {} as never)).toThrow(
        "FORK_LIVE_AUTHORITY_FORBIDDEN",
      );
      expect(put).not.toHaveBeenCalled();
    }
  });
});

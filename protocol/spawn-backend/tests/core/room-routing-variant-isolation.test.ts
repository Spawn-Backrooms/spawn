import { describe, expect, it } from "vitest";
import { selectRoomRoutes } from "../../src/core/room-routing";
import type { PlatformRoomPublicServiceProjection } from "../../src/core/platform-room-public-service";
import { pixelGridResultContract } from "../../src/external-work/pixel-grid-contract";
import { hash } from "../../src/common";

const room = (id: string, kind = "research") =>
  ({
    room_id: `room_${id}`,
    name: id,
    kind,
    public_service: {
      service_id: id,
      service_hash: "sha256:" + "a".repeat(64),
      registered_roles: [
        { role: "researcher", name: "Researcher", registration: "registered", public_profile: "unpublished" },
      ],
      contact: { role: "researcher", name: "Researcher" },
      commission: { status: "quote_required", blockers: [] },
    },
  }) as unknown as PlatformRoomPublicServiceProjection;

function roomWithForgedVariant() {
  const index = room("index-09");
  const body = {
    schema_version: "spawn.platform-pixel-grid-service.v1" as const,
    service_id: "index-09-pixel-grid-v1" as const,
    source_service_id: "index-09" as const,
    source_service_hash: index.public_service.service_hash,
    source_room_id: index.room_id,
    source_room_revision: 1,
    source_agent_version: 1,
    model_route_hash: hash("route"),
    production_instructions_hash: hash("instructions"),
    result_contract: "pixel_grid_v1" as const,
    result_contract_hash: hash(pixelGridResultContract),
    maximum_serialized_bytes: 65536 as const,
    output_kind: "text" as const,
    requires_external_parent: true as const,
  };
  index.public_service.native_text_services = [
    { ...body, service_hash: hash("forged"), available: true, blockers: [] },
  ];
  return index;
}

describe("room routing variant isolation", () => {
  it("a forged pixel variant does not poison a plain research request", () => {
    const result = selectRoomRoutes(
      { required_capabilities: ["research.cited_findings"] },
      [roomWithForgedVariant(), room("ravel")],
    );
    expect(result.candidates.map((c) => c.service_id)).toEqual(["index-09", "ravel"]);
  });

  it("an excluded room's forged pixel variant does not fail pixel routing", () => {
    const result = selectRoomRoutes(
      { required_capabilities: ["art.pixel_grid"], exclude_room_ids: ["room_index-09"] },
      [roomWithForgedVariant(), room("ravel")],
    );
    expect(result.candidates).toEqual([]);
    expect(result.status).toBe("no_eligible_service");
  });

  it("a forged pixel variant still fails closed when it is the candidate", () => {
    expect(() =>
      selectRoomRoutes({ required_capabilities: ["art.pixel_grid"] }, [roomWithForgedVariant()]),
    ).toThrow();
  });
});

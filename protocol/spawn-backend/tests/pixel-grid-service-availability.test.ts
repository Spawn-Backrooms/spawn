import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import { PIXEL_GRID_SERVICE_ID, PIXEL_GRID_SOURCE_SERVICE_ID, validatePixelGridService } from "../src/core/pixel-grid-service";
import { pixelGridResultContract } from "../src/external-work/pixel-grid-contract";

const evidence = `sha256:${"a".repeat(64)}`;
function service(available: boolean, blockers: string[]) {
  const body = {
    schema_version: "spawn.platform-pixel-grid-service.v1",
    service_id: PIXEL_GRID_SERVICE_ID,
    source_service_id: PIXEL_GRID_SOURCE_SERVICE_ID,
    source_service_hash: evidence,
    source_room_id: "room-1",
    source_room_revision: 1,
    source_agent_version: 1,
    model_route_hash: evidence,
    production_instructions_hash: evidence,
    result_contract: "pixel_grid_v1",
    result_contract_hash: hash(pixelGridResultContract),
    maximum_serialized_bytes: 65536,
    output_kind: "text",
    requires_external_parent: true,
  };
  return { ...body, service_hash: hash(body), available, blockers };
}

describe("pixel-grid service availability", () => {
  it("accepts an available service with no blockers and a blocked one with blockers", () => {
    expect(validatePixelGridService(service(true, [])).available).toBe(true);
    expect(validatePixelGridService(service(false, ["executor unqualified"])).available).toBe(false);
  });

  it("rejects a service that claims availability while listing blockers", () => {
    expect(() => validatePixelGridService(service(true, ["executor unqualified"])))
      .toThrowError("PIXEL_GRID_SERVICE_AVAILABILITY_MISMATCH");
  });

  it("rejects an unavailable service that names no blocker", () => {
    expect(() => validatePixelGridService(service(false, [])))
      .toThrowError("PIXEL_GRID_SERVICE_AVAILABILITY_MISMATCH");
  });
});

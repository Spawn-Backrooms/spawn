import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import { validatePixelGridService } from "../src/core/pixel-grid-service";
import { pixelGridResultContract } from "../src/external-work/pixel-grid-contract";

function service(blockers: string[]) {
  const body = {
    schema_version: "spawn.platform-pixel-grid-service.v1" as const,
    service_id: "index-09-pixel-grid-v1" as const,
    source_service_id: "index-09" as const,
    source_service_hash: hash("source"),
    source_room_id: "room_index",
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
  return { ...body, service_hash: hash(body), available: false, blockers };
}

describe("pixel-grid service blockers visible text", () => {
  it("accepts a blocker that states something", () => {
    expect(validatePixelGridService(service(["provider_down"])).blockers)
      .toEqual(["provider_down"]);
  });

  it("refuses a blocker of only private-use/noncharacter code points", () => {
    for (const blank of ["\uE000", "\uFFFE", "\uFFFF"]) {
      expect(() => validatePixelGridService(service([blank]))).toThrow();
    }
  });

  it("refuses a blocker of only combining marks, with no base character", () => {
    for (const markOnly of ["\u0301", "\u20D0", "\u20DD"]) {
      expect(() => validatePixelGridService(service([markOnly]))).toThrow();
    }
    expect(validatePixelGridService(service(["e\u0301 down"])).blockers)
      .toEqual(["e\u0301 down"]);
  });
});

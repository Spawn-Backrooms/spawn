import { describe, expect, it } from "vitest";
import {
  buildPlatformRoomSeedPacket,
  platformSeedAgentKey,
} from "../../../src/features/platformRooms/platformRoomSeedPlan";
import { platformRoomSeedsV1 } from "../../../src/features/platformRooms/platformRoomSeeds.v1";

const routeIds = (route: string) =>
  Object.fromEntries(
    platformRoomSeedsV1.templates.flatMap((template) =>
      template.roles.map((role) => [
        platformSeedAgentKey(template.seed_id, role.role),
        route,
      ]),
    ),
  );

describe("platform seed model route selection", () => {
  it("a padded route id selects the same route as the plain spelling", () => {
    const expected = buildPlatformRoomSeedPacket({
      scope: "fixture-scope",
      model_route_ids: routeIds("fixture-model-route"),
    });
    const actual = buildPlatformRoomSeedPacket({
      scope: "fixture-scope",
      model_route_ids: routeIds("  fixture-model-route  "),
    });
    expect(actual.draft).toEqual(expected.draft);
    expect(actual.plan.digest).toBe(expected.plan.digest);
  });

  it("a blank route id is still refused", () => {
    expect(() =>
      buildPlatformRoomSeedPacket({
        scope: "fixture-scope",
        model_route_ids: routeIds("   "),
      }),
    ).toThrow("SEED_MODEL_SELECTION_REQUIRED");
  });
});

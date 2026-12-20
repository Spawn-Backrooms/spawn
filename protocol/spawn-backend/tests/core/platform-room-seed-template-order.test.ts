import { afterEach, describe, expect, it } from "vitest";
import { hash } from "../../src/common";
import { CorePlatformRoomSeeder } from "../../src/core/platform-room-seed";
import { parsePlatformSeedConfiguration } from "../../src/core/platform-room-seed-contracts";
import { buildCreationPlan } from "../../../src/features/creation/creationPlan";
import {
  buildPlatformRoomSeedPacket,
  platformSeedAgentKey,
  platformSeedManifestDigest,
  type PlatformSeedPacket,
} from "../../../src/features/platformRooms/platformRoomSeedPlan";
import { platformRoomSeedsV1 } from "../../../src/features/platformRooms/platformRoomSeeds.v1";
import { backroomsFixture } from "./backrooms-host.fixture";

const model_route_ids = Object.fromEntries(
  platformRoomSeedsV1.templates.flatMap((template) =>
    template.roles.map((role) => [
      platformSeedAgentKey(template.seed_id, role.role),
      "fixture-model-route",
    ]),
  ),
);

describe("platform seed template order", () => {
  it("the same templates in a different order build the identical packet", () => {
    const reversed = [...platformRoomSeedsV1.templates].reverse();
    const expected = buildPlatformRoomSeedPacket({
      scope: "fixture-scope",
      model_route_ids,
    });
    const actual = buildPlatformRoomSeedPacket({
      scope: "fixture-scope",
      model_route_ids,
      templates: structuredClone(reversed),
    });
    expect(actual.manifest_digest).toBe(expected.manifest_digest);
    expect(actual.plan.digest).toBe(expected.plan.digest);
    expect(actual.templates.map((template) => template.seed_id)).toEqual(
      expected.templates.map((template) => template.seed_id),
    );
    expect(actual.bindings).toEqual(expected.bindings);
    expect(actual.draft).toEqual(expected.draft);
  });

  it("the manifest digest does not depend on template order", () => {
    const reversed = [...platformRoomSeedsV1.templates].reverse();
    expect(platformSeedManifestDigest(reversed)).toBe(
      platformSeedManifestDigest(),
    );
  });
});

// The packet the builder emitted before #3778 for the fixture's templates in
// reversed order. It is rebuilt from the current packet and pinned to what
// the builder printed at the parent of #3778 (dae385b6^): with this fixture,
// buildPlatformRoomSeedPacket({ scope: platformSeedScope(f.principal),
// model_route_ids, templates: [...platformRoomSeedsV1.templates].reverse() })
// gave manifest_digest 90a6fd3a... and hash(packet) af318ff6....
function preparedReversed(packet: PlatformSeedPacket, agents = "reversed") {
  const order = [...packet.templates].reverse().map((t) => t.seed_id);
  const inOrder = <T>(items: T[], seed: (item: T) => string) =>
    order.flatMap((id) => items.filter((item) => seed(item) === id));
  const draft = {
    ...packet.draft,
    agents: agents === "reversed"
      ? inOrder(packet.draft.agents, (a) => a.key.slice(0, a.key.lastIndexOf("_")))
      : packet.draft.agents,
    rooms: inOrder(packet.draft.rooms, (r) => r.key),
  };
  return {
    ...packet,
    manifest_digest: "90a6fd3afa33780b0926ebddcc2b69c7ff763942e997d1a6ee0256ac2d6e7df4",
    templates: inOrder(packet.templates, (t) => t.seed_id),
    draft,
    plan: buildCreationPlan(draft, packet.plan.scope),
    bindings: inOrder(packet.bindings, (b) => b.seed_id),
  };
}

const fixtures: ReturnType<typeof backroomsFixture>[] = [];
afterEach(() => { for (const f of fixtures.splice(0)) f.close(); });

describe("a seed packet prepared in another template order", () => {
  it("still configures and seeds the registration it was prepared for", () => {
    const f = backroomsFixture("fixture_project");
    fixtures.push(f);
    const packet = preparedReversed(f.configuration.packet);
    expect(hash(packet)).toBe("sha256:af318ff6506ab84460f5be41572cd77f0661d6e7cf9ad6082be4b5af9e6a8e5e");
    const configuration = { ...f.configuration, packet };
    expect(parsePlatformSeedConfiguration(structuredClone(configuration)).packet).toEqual(packet);
    const request = { catalogue_id: packet.catalogue_id, catalogue_version: packet.catalogue_version,
      manifest_digest: packet.manifest_digest, plan_digest: packet.plan.digest };
    const receipt = new CorePlatformRoomSeeder(f.sql, f.workspace, f.rooms, configuration)
      .seedWithSession(f.session, "seed", request);
    expect(receipt.identities).toHaveLength(6);
    expect(new CorePlatformRoomSeeder(f.sql, f.workspace, f.rooms, structuredClone(configuration))
      .seedWithSession(f.session, "seed", request)).toEqual(receipt);
    // Preparing the packet again does not help: the registration keeps the
    // configuration it was made with.
    expect(() => new CorePlatformRoomSeeder(f.sql, f.workspace, f.rooms, f.configuration)
      .previewWithSession(f.session)).toThrow("PLATFORM_SEED_VERSION_CONFLICT");
  });

  it("is still refused when it is not what preparation emitted for that order", () => {
    const f = backroomsFixture("fixture_project");
    fixtures.push(f);
    const packet = preparedReversed(f.configuration.packet, "catalogue");
    expect(() => parsePlatformSeedConfiguration({ ...f.configuration, packet }))
      .toThrow("PLATFORM_SEED_PACKET_CHANGED");
  });

  it("is refused with a seed error when its templates are not a list", () => {
    const f = backroomsFixture("fixture_project");
    fixtures.push(f);
    for (const templates of ["abcdef", { length: 6 }]) {
      const packet = { ...f.configuration.packet, templates } as unknown as PlatformSeedPacket;
      expect(() => parsePlatformSeedConfiguration({ ...f.configuration, packet }))
        .toThrow("SEED_IDENTITIES_REQUIRED");
    }
  });
});

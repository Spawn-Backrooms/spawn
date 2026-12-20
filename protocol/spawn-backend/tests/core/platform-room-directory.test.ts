import { afterEach, describe, expect, it } from "vitest";
import { hash } from "../../src/common";
import { PlatformRoomDirectoryStore } from "../../src/core/platform-room-directory";
import { backroomsFixture } from "./backrooms-host.fixture";

const all: ReturnType<typeof backroomsFixture>[] = [];
const fixture = () => {
  const f = backroomsFixture("fixture_project");
  all.push(f);
  return f;
};
afterEach(() => {
  for (const f of all.splice(0)) f.close();
});

function publication(
  f: ReturnType<typeof fixture>,
  templateIndex: number,
  roomId: string,
) {
  const packet = f.configuration.packet;
  const entry = packet.templates[templateIndex];
  const projection = {
    room_id: roomId,
    name: entry.name,
    description: entry.description,
    kind: entry.kind,
    owned_by: "platform" as const,
    seed_state: "idle" as const,
    state_observed_at: "2026-12-14T00:00:00.000Z",
    agents: [] as never[],
    tasks: [] as never[],
    public_contact: null,
    service: { availability: "unconfigured" as const, customer_price: null },
    provenance: {
      catalogue_id: packet.catalogue_id,
      catalogue_version: packet.catalogue_version,
      seed_id: entry.seed_id,
      template_version: entry.template_version,
      manifest_digest: packet.manifest_digest,
      plan_digest: packet.plan.digest,
      source_artifact_sha256: f.configuration.source_artifact_sha256,
    },
  };
  return {
    principal: f.principal,
    publication_id: hash({
      domain: "spawn.platform-room-seed-publication.v1",
      owner: f.principal.owner_id,
      project: f.principal.project_id,
      plan_digest: packet.plan.digest,
      seed_id: entry.seed_id,
    }),
    projection_hash: hash(projection),
    projection,
  };
}

describe("platform room directory", () => {
  it("reports a second seed naming an already-published room as an identity conflict", () => {
    const f = fixture();
    const store = new PlatformRoomDirectoryStore(f.sql, f.configuration);
    const first = publication(f, 0, "room_shared");
    expect(store.publish(first)).toEqual({
      publication_id: first.publication_id,
      projection_hash: first.projection_hash,
    });
    // An exact replay of the same seed stays idempotent.
    expect(store.publish(first)).toEqual({
      publication_id: first.publication_id,
      projection_hash: first.projection_hash,
    });
    // room_id is unique across the whole directory, so a different seed
    // naming the same room is a typed conflict, not a raw UNIQUE failure,
    // and it writes nothing.
    expect(() => store.publish(publication(f, 1, "room_shared"))).toThrow(
      "PLATFORM_DIRECTORY_IDENTITY_CONFLICT",
    );
    expect(store.list().map((room) => room.room_id)).toEqual(["room_shared"]);
    // The refused seed can still publish under its own room afterwards.
    store.publish(publication(f, 1, "room_other"));
    expect(store.list().map((room) => room.room_id)).toEqual([
      "room_shared",
      "room_other",
    ]);
  });
});

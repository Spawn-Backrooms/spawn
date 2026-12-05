import { expect, it } from "vitest";
import { DomainError } from "../src/common";
import { assessBullRoomCoverage } from "../src/external-work/bull-room-coverage";

it("rejects a malformed coverage catalogue as a domain error, not a raw ZodError", async () => {
  const error = await assessBullRoomCoverage({ version: 2, rooms: [] }).catch(
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(DomainError);
  expect(error).toMatchObject({
    code: "BULL_COVERAGE_CATALOGUE_INVALID",
    status: 422,
  });
});

it("keeps every issue path in the domain error message", async () => {
  const error = await assessBullRoomCoverage({
    version: 1,
    rooms: [
      {
        id: "ROOM-1",
        definition_hash: "sha256:bad",
        input: "in",
        deliverable: "out",
        acceptance: "ok",
        stages: [],
        exchanges: [],
      },
    ],
    native_targets: [],
  }).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(DomainError);
  expect((error as Error).message).toContain("rooms.0.definition_hash");
  expect((error as Error).message).toContain("rooms.0.stages");
});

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

import { describe, expect, it } from "vitest";
import { publicBackroomRpc } from "../src/public-backroom-reader";

const namespace = (body: string) => ({
  idFromName: (name: string) => name,
  get: () => ({ fetch: async () => new Response(body, { status: 200 }) }),
}) as never;

const call = (body: string) =>
  publicBackroomRpc(namespace(body), "directory", "room_detail", {});

describe("public backroom rpc duplicate envelope members", () => {
  it("returns a well-formed envelope's data", async () => {
    await expect(
      call('{"data":{"room_id":"room_1"},"request_id":"req_1"}'),
    ).resolves.toEqual({ room_id: "room_1" });
  });

  it("refuses two data members instead of collapsing last-wins", async () => {
    await expect(
      call(
        '{"data":{"room_id":"room_other"},"data":{"room_id":"room_1"},"request_id":"req_1"}',
      ),
    ).rejects.toThrow();
  });

  it("refuses an escaped spelling of a duplicated key", async () => {
    await expect(
      call(
        '{"\\u0064ata":{"room_id":"room_other"},"data":{"room_id":"room_1"},"request_id":"req_1"}',
      ),
    ).rejects.toThrow();
  });

  it("refuses a duplicated field nested inside data", async () => {
    await expect(
      call(
        '{"data":{"room_id":"room_other","room_id":"room_1"},"request_id":"req_1"}',
      ),
    ).rejects.toThrow();
  });

  it("refuses a duplicated request_id", async () => {
    await expect(
      call('{"data":{},"request_id":"req_other","request_id":"req_1"}'),
    ).rejects.toThrow();
  });

  it("refuses a number that overflows to Infinity", async () => {
    await expect(
      call('{"data":{"score":1e999},"request_id":"req_1"}'),
    ).rejects.toThrow();
  });
});

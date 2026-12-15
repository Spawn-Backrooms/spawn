import { describe, expect, it } from "vitest";
import { success } from "../src/http";

describe("http success no-content statuses", () => {
  it("returns a bodyless 204 instead of throwing", async () => {
    const response = success({ ok: true }, 204);
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.text()).resolves.toBe("");
  });

  it("keeps the JSON envelope for ordinary statuses", async () => {
    const response = success({ ok: true }, 201);
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.data).toEqual({ ok: true });
    expect(typeof body.request_id).toBe("string");
  });
});

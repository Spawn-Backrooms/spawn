import { describe, expect, it } from "vitest";
import { jsonBody } from "../src/http";

const post = (contentType: string) =>
  new Request("https://example.test/", {
    method: "POST",
    headers: { "content-type": contentType },
    body: JSON.stringify({ ok: true }),
  });

describe("jsonBody media type", () => {
  it("accepts the JSON media type in any case, with parameters", async () => {
    await expect(jsonBody(post("Application/JSON; charset=utf-8"))).resolves.toEqual({ ok: true });
    await expect(jsonBody(post("application/json ; charset=utf-8"))).resolves.toEqual({ ok: true });
  });

  it("refuses a different media type that merely starts with application/json", async () => {
    await expect(jsonBody(post("application/jsonx"))).rejects.toMatchObject({ code: "JSON_REQUIRED", status: 415 });
    await expect(jsonBody(post("application/json-patch+json"))).rejects.toMatchObject({ code: "JSON_REQUIRED", status: 415 });
  });
});

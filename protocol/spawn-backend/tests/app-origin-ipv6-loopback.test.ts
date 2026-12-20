import { describe, expect, it } from "vitest";
import { canonicalAppOrigin } from "../src/app-origins";

// ALLOW_LOCAL_HTTP exists so a local dev server can be the app origin.
// The IPv6 loopback literal is the same loopback as 127.0.0.1, but URL
// keeps the brackets on its hostname ("[::1]"), so it was refused.
describe("canonicalAppOrigin local http", () => {
  it("allows the IPv6 loopback origin like 127.0.0.1", () => {
    expect(
      canonicalAppOrigin({
        APP_ORIGIN: "http://[::1]:8787",
        ALLOW_LOCAL_HTTP: "true",
      }),
    ).toBe("http://[::1]:8787");
    expect(
      canonicalAppOrigin({
        APP_ORIGIN: "http://127.0.0.1:8787",
        ALLOW_LOCAL_HTTP: "true",
      }),
    ).toBe("http://127.0.0.1:8787");
  });

  it("still refuses IPv6 loopback without the local-http allowance", () => {
    expect(() =>
      canonicalAppOrigin({ APP_ORIGIN: "http://[::1]:8787" }),
    ).toThrow("INVALID_ORIGIN_CONFIG");
  });

  it("still refuses a non-loopback IPv6 origin under the allowance", () => {
    expect(() =>
      canonicalAppOrigin({
        APP_ORIGIN: "http://[2001:db8::1]:8787",
        ALLOW_LOCAL_HTTP: "true",
      }),
    ).toThrow("INVALID_ORIGIN_CONFIG");
  });
});

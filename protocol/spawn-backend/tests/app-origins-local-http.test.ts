import { describe, expect, it } from "vitest";
import { canonicalAppOrigin } from "../src/app-origins";

describe("canonicalAppOrigin local HTTP", () => {
  it("accepts the IPv6 loopback origin when local HTTP is allowed", () => {
    expect(
      canonicalAppOrigin({ APP_ORIGIN: "http://[::1]:3000", ALLOW_LOCAL_HTTP: "true" }),
    ).toBe("http://[::1]:3000");
  });

  it("still refuses IPv6 loopback without the local-HTTP allowance, and non-loopback IPv6 with it", () => {
    expect(() => canonicalAppOrigin({ APP_ORIGIN: "http://[::1]:3000" })).toThrow("INVALID_ORIGIN_CONFIG");
    expect(() =>
      canonicalAppOrigin({ APP_ORIGIN: "http://[::2]:3000", ALLOW_LOCAL_HTTP: "true" }),
    ).toThrow("INVALID_ORIGIN_CONFIG");
  });
});

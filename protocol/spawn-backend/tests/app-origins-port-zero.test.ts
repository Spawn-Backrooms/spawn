import { describe, expect, it } from "vitest";
import { canonicalAppOrigin } from "../src/app-origins";

describe("canonical app origin port", () => {
  it("refuses the reserved port 0 for https and local http origins", () => {
    expect(() =>
      canonicalAppOrigin({ APP_ORIGIN: "https://example.com:0" }),
    ).toThrow("INVALID_ORIGIN_CONFIG");
    expect(() =>
      canonicalAppOrigin({
        APP_ORIGIN: "http://localhost:0",
        ALLOW_LOCAL_HTTP: "true",
      }),
    ).toThrow("INVALID_ORIGIN_CONFIG");
  });
  it("keeps a connectable non-default port and the default origin", () => {
    expect(canonicalAppOrigin({ APP_ORIGIN: "https://example.com:8443" })).toBe(
      "https://example.com:8443",
    );
    expect(canonicalAppOrigin({ APP_ORIGIN: "https://example.com" })).toBe(
      "https://example.com",
    );
  });
});

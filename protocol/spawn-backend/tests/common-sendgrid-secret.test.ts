import { describe, expect, it } from "vitest";
import { noSecrets } from "../src/common";

describe("noSecrets SendGrid API keys", () => {
  it("rejects a bare SendGrid API key, which carries no secret label", () => {
    // A SendGrid key is SG.<22 chars>.<43 chars>; pasted bare into public
    // text it has no api_key= label or Bearer prefix to catch.
    expect(
      noSecrets(`mail via SG.${"a1B2-_".repeat(3)}a1B2.${"c3D4-_".repeat(7)}c3D4e please`),
    ).toBe(false);
  });

  it("still passes prose about SendGrid and short lookalikes", () => {
    expect(noSecrets("configure SendGrid for transactional mail")).toBe(true);
    expect(noSecrets("SG.short.short")).toBe(true);
    expect(noSecrets(`SG.${"a".repeat(22)}.${"b".repeat(20)}`)).toBe(true);
  });
});

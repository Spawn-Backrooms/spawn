import { describe, expect, it } from "vitest";
import { remoteDomainError } from "../src/common";

describe("remoteDomainError lone combining marks", () => {
  it("falls back on a code or message of only lone combining marks", () => {
    for (const blank of ["\u0301", "\u20d0", "\u0301\u093c"]) {
      const err = remoteDomainError(502, { code: blank, message: blank }, "REMOTE_ERROR");
      expect(err.code).toBe("REMOTE_ERROR");
      expect(err.message).toBe("REMOTE_ERROR");
    }
  });
  it("keeps marks on a visible base, stored unchanged", () => {
    const err = remoteDomainError(502, { code: "cafe\u0301_error", message: "cafe\u0301 failed" }, "REMOTE_ERROR");
    expect(err.code).toBe("cafe\u0301_error");
    expect(err.message).toBe("cafe\u0301 failed");
    const mc = remoteDomainError(502, { code: "\u093e", message: "\u093e" }, "REMOTE_ERROR");
    expect(mc.code).toBe("\u093e");
  });
});

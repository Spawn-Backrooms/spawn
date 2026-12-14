import { describe, expect, it } from "vitest";
import { noSecrets } from "../src/common";

describe("noSecrets Telegram bot tokens", () => {
  it("rejects a bare Telegram bot token, which carries no secret label", () => {
    // A Telegram bot token is <8-10 digit bot id>:<35 chars>; pasted bare
    // into public text it has no api_key= label or Bearer prefix to catch,
    // yet it alone grants full control of the bot.
    expect(
      noSecrets(`ping the bot with 123456789:AA${"a1B2-_".repeat(5)}a1B please`),
    ).toBe(false);
  });

  it("still passes prose about Telegram and short lookalikes", () => {
    expect(noSecrets("configure the Telegram bot for alerts")).toBe(true);
    expect(noSecrets("123456789:short")).toBe(true);
    expect(noSecrets(`1234567:AA${"a".repeat(33)}`)).toBe(true);
    expect(noSecrets(`123456789:AA${"a".repeat(20)}`)).toBe(true);
  });
});

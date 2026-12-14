import { describe, expect, it } from "vitest";
import { noSecrets } from "../src/common";

describe("noSecrets Discord webhook URLs", () => {
  it("rejects a bare Discord webhook URL, which is itself the credential", () => {
    // Anyone holding this URL can post to the channel; there is no separate
    // token or label for the labeled alternatives to catch.
    expect(
      noSecrets(
        `post to https://discord.com/api/webhooks/123456789012345678/${"a1B2-_".repeat(11)} please`,
      ),
    ).toBe(false);
    expect(
      noSecrets(
        `https://discordapp.com/api/webhooks/987654321098765432/${"Z9y8-x".repeat(11)}`,
      ),
    ).toBe(false);
    // Discord executes webhooks on the versioned route too, and hostnames
    // are case-insensitive, so both spellings are the same credential.
    expect(
      noSecrets(
        `https://discord.com/api/v10/webhooks/123456789012345678/${"a1B2-_".repeat(11)}`,
      ),
    ).toBe(false);
    expect(
      noSecrets(
        `https://DISCORD.COM/api/webhooks/123456789012345678/${"a1B2-_".repeat(11)}`,
      ),
    ).toBe(false);
  });

  it("still passes prose about Discord webhooks and short lookalikes", () => {
    expect(noSecrets("configure a Discord webhook for alerts")).toBe(true);
    expect(noSecrets("see https://discord.com/api/webhooks/ for setup")).toBe(true);
    expect(noSecrets("discord.com/api/webhooks/123/short")).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { noSecrets } from "../src/common";

describe("noSecrets Slack incoming-webhook URLs", () => {
  it("rejects a bare Slack incoming-webhook URL, which is itself the credential", () => {
    // Anyone holding this URL can post to the channel; there is no separate
    // token or label for the labeled alternatives to catch.
    expect(
      noSecrets(
        `post to https://hooks.slack.com/services/T0123ABCD45/B0123ABCD45/${"a1B2".repeat(6)} please`,
      ),
    ).toBe(false);
    expect(
      noSecrets(
        `hooks.slack.com/services/T9876WXYZ09/B9876WXYZ09/${"Z9y8".repeat(6)}`,
      ),
    ).toBe(false);
    // GovSlack issues the same credential on hooks.slack-gov.com, and
    // hostnames are case-insensitive, so both spellings must be refused.
    expect(
      noSecrets(
        `https://hooks.slack-gov.com/services/T0123ABCD45/B0123ABCD45/${"a1B2".repeat(6)}`,
      ),
    ).toBe(false);
    expect(
      noSecrets(
        `https://HOOKS.SLACK.COM/services/T0123ABCD45/B0123ABCD45/${"a1B2".repeat(6)}`,
      ),
    ).toBe(false);
  });

  it("still passes prose about Slack webhooks and short lookalikes", () => {
    expect(noSecrets("configure a Slack incoming webhook for alerts")).toBe(true);
    expect(noSecrets("see https://hooks.slack.com/services/ for setup")).toBe(true);
    expect(noSecrets("hooks.slack.com/services/T123/B456/short")).toBe(true);
  });
});

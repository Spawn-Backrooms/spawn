import { describe, expect, it, vi } from "vitest";
import { insufficientScopeHeader } from "../src/external-work/mcp-auth";

vi.mock("@cloudflare/workers-oauth-provider", () => ({
  OAuthError: class extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  },
}));

const challenge =
  'Bearer resource_metadata="https://spawn.example/.well-known/oauth-protected-resource/api/v1/external-work", error="insufficient_scope", error_description="This tool requires the listed SPAWN permission; owner approval is required.", scope="rooms:manage_own"';
const result = {
  jsonrpc: "2.0",
  id: 1,
  result: {
    content: [{ type: "text", text: "missing a permission" }],
    isError: true,
    _meta: { "mcp/www_authenticate": [challenge] },
  },
};
const json = JSON.stringify(result);

describe("insufficientScopeHeader", () => {
  it("reads the step-up header from a plain JSON body and a single data line", () => {
    expect(insufficientScopeHeader(json)).toBe(challenge);
    expect(insufficientScopeHeader(`event: message\ndata: ${json}\n\n`)).toBe(
      challenge,
    );
    expect(
      insufficientScopeHeader(`event: message\r\ndata: ${json}\r\n\r\n`),
    ).toBe(challenge);
  });

  it("joins an event split across data lines instead of parsing each line alone", () => {
    const split = json.indexOf('"_meta"');
    const body =
      `event: message\ndata: ${json.slice(0, split)}\n` +
      `data: ${json.slice(split)}\n\n`;
    expect(insufficientScopeHeader(body)).toBe(challenge);
  });

  it("reads CR-terminated events and a leading BOM", () => {
    expect(insufficientScopeHeader(`data: ${json}\r\r`)).toBe(challenge);
    expect(insufficientScopeHeader(`\uFEFFdata: ${json}\n\n`)).toBe(challenge);
    expect(insufficientScopeHeader(`\uFEFF${json}`)).toBe(challenge);
  });

  it("keeps events separate and ignores non-data fields and comments", () => {
    const body =
      `: ping\nid: 1\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\n` +
      `event: message\ndata:${json}\n\n`;
    expect(insufficientScopeHeader(body)).toBe(challenge);
  });

  it("does not invent a header from user-authored text or other errors", () => {
    const note = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      result: { content: [{ type: "text", text: challenge }] },
    });
    expect(insufficientScopeHeader(`data: ${note}\n\n`)).toBeNull();
    expect(insufficientScopeHeader("data: not json\n\n")).toBeNull();
    expect(insufficientScopeHeader("")).toBeNull();
  });
});

import { describe, expect, it, vi } from "vitest";
import { EXTERNAL_MCP_TOOL_SCOPES } from "../src/external-work/mcp-auth";

vi.mock("@cloudflare/workers-oauth-provider", () => ({
  OAuthError: class extends Error {},
}));

describe("external MCP tool scopes", () => {
  it("cannot be widened or cleared through the export", () => {
    expect(Object.isFrozen(EXTERNAL_MCP_TOOL_SCOPES)).toBe(true);
    for (const scopes of Object.values(EXTERNAL_MCP_TOOL_SCOPES))
      expect(Object.isFrozen(scopes)).toBe(true);

    const mutable = EXTERNAL_MCP_TOOL_SCOPES as unknown as Record<
      string,
      string[]
    >;
    // Clearing a tool's scopes before registration must not be possible:
    // registerTool snapshots this list as the enforced requiredScopes.
    expect(() => mutable.spawn_create_room.splice(0)).toThrow(TypeError);
    expect(() => mutable.spawn_submit_result.push("admin:all")).toThrow(
      TypeError,
    );
    expect(() => {
      mutable.spawn_create_room = [];
    }).toThrow(TypeError);

    expect(EXTERNAL_MCP_TOOL_SCOPES.spawn_create_room).toEqual([
      "rooms:manage_own",
    ]);
    expect(EXTERNAL_MCP_TOOL_SCOPES.spawn_submit_result).toEqual([
      "jobs:submit",
    ]);
    expect(EXTERNAL_MCP_TOOL_SCOPES.spawn_identity).toEqual([]);
  });
});

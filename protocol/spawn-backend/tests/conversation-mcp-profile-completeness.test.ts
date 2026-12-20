import { describe, expect, it, vi } from "vitest";

// The registrar registers only one of the two tools its scope table names:
// the profile must refuse instead of publishing scopes for a missing tool.
vi.mock("../src/external-work/agent-conversation-mcp", async () => {
  const { z } = await import("zod");
  return {
    CONVERSATION_MCP_TOOL_SCOPES: {
      spawn_read_conversation: ["conversations:read"],
      spawn_reserve_bull_order: ["conversations:write", "commissions:request"],
    },
    registerConversationTools: (
      register: (name: string, config: unknown) => void,
    ) => {
      register("spawn_read_conversation", {
        description: "Read a conversation",
        annotations: { readOnlyHint: true },
        inputSchema: z.object({}),
      });
    },
  };
});

import { referenceConversationMcpProfile } from "../src/external-work/conversation-mcp-profile";

describe("reference conversation MCP profile completeness", () => {
  it("refuses a registrar that no longer registers a scope-table tool", () => {
    expect(() => referenceConversationMcpProfile()).toThrow(
      "MISSING_REFERENCE_CONVERSATION_TOOL:spawn_reserve_bull_order",
    );
  });
});

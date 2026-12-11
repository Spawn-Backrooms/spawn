import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { registerConversationTools } from "../src/external-work/agent-conversation-mcp";

// "targets" and "bull-capabilities" are GET routes, and "bull-services" /
// "bull-service-hires" are route prefixes the conversation router diverts to
// the Bull services router before it ever looks at the conversation id.
// Stored conversation ids never take these names, so no tool that appends a
// suffix to the id may accept them: spawn_send_message with
// conversation_id "bull-service-hires" would POST to
// /conversations/bull-service-hires/messages and land in the Bull services
// router instead of the conversation store. The read tools already refuse
// these names; the write tools must refuse them too, before any request.
const reserved = ["targets", "bull-capabilities", "bull-services", "bull-service-hires"];
const hash = "sha256:" + "a".repeat(64);
const wallet = "0x" + "1".repeat(40);
const hire = {
  draft_id: "draft_1",
  transcript_hash: hash,
  chain: "base",
  payer: wallet,
  payee: wallet,
  arbiter: wallet,
  expiry_hours: 24,
  allow_bull_quote: true,
};
const funding = {
  ...hire,
  service_revision: hash,
  expires_at_seconds: 1900000000,
  max_protocol_fee_wei: "0",
  max_gas_cost_wei: "0",
};
const inputs: Record<string, (conversation_id: string) => unknown> = {
  spawn_send_message: (conversation_id) => ({
    conversation_id,
    idempotency_key: "send-1",
    body: "hello",
  }),
  spawn_agree_conversation: (conversation_id) => ({
    conversation_id,
    transcript_hash: hash,
  }),
  spawn_draft_conversation_proposal: (conversation_id) => ({
    conversation_id,
    idempotency_key: "draft-1",
    transcript_hash: hash,
    proposal: {
      title: "Title",
      summary: "Summary",
      deliverable: "Deliverable",
      acceptance_criteria: ["Done"],
    },
  }),
  spawn_plan_bull_hire: (conversation_id) => ({ conversation_id, ...hire }),
  spawn_observe_bull_hire: (conversation_id) => ({
    conversation_id,
    ...hire,
    agreement_id: "agreement_1",
  }),
  spawn_preview_bull_order_terms: (conversation_id) => ({
    conversation_id,
    ...funding,
  }),
  spawn_reserve_bull_order: (conversation_id) => ({
    conversation_id,
    ...funding,
  }),
};

function host() {
  const call = vi.fn(async (_path: string) => ({ data: null }));
  const tools = new Map<string, { schema: z.ZodType; run: (input: never) => Promise<unknown> }>();
  registerConversationTools(
    (name, spec, handler) => {
      tools.set(name, { schema: spec.inputSchema, run: handler as never });
    },
    call,
    {
      fundedOrders: true,
      scopes: ["conversations:read", "conversations:write", "commissions:request"],
    },
  );
  return { call, tools };
}

describe("conversation MCP write tools reserved ids", () => {
  for (const [name, make] of Object.entries(inputs)) {
    it.each(reserved)(`${name} refuses %s as a conversation id and makes no request`, async (id) => {
      const { call, tools } = host();
      const tool = tools.get(name)!;
      await expect(
        (async () => tool.run(tool.schema.parse(make(id)) as never))(),
      ).rejects.toBeInstanceOf(z.ZodError);
      expect(call).not.toHaveBeenCalled();
    });

    it(`${name} still accepts an ordinary conversation id`, async () => {
      const { call, tools } = host();
      const tool = tools.get(name)!;
      await tool.run(tool.schema.parse(make("agent_conversation_1")) as never);
      expect(call).toHaveBeenCalledTimes(1);
      expect(call.mock.calls[0][0]).toContain("/conversations/agent_conversation_1/");
    });

    it(`${name} still refuses unknown fields`, () => {
      const { tools } = host();
      const tool = tools.get(name)!;
      expect(() =>
        tool.schema.parse({ ...(make("agent_conversation_1") as object), surprise: true }),
      ).toThrow(z.ZodError);
    });
  }
});

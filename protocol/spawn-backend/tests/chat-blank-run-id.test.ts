import { describe, expect, it } from "vitest";
import { chat, message } from "../../src/api/schemas";

const baseMessage = { message_id: "msg-1", role: "assistant" as const, text: "hi" };
const baseChat = { chat_id: "chat-1", agent_id: "agent-1", messages: [] };

describe("blank-rendering run identifiers", () => {
  it("rejects a message run_id that renders as nothing", () => {
    for (const run_id of ["", "  ", "\u200b", "\u2800", "\u0085"]) {
      const parsed = message.safeParse({ ...baseMessage, run_id });
      expect(parsed.success, JSON.stringify(run_id)).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["run_id"],
              message: "message.run_id must contain visible text when present",
            }),
          ]),
        );
      }
    }
    expect(message.safeParse({ ...baseMessage, run_id: "run-1" }).success).toBe(true);
    expect(message.safeParse({ ...baseMessage, run_id: null }).success).toBe(true);
    expect(message.safeParse(baseMessage).success).toBe(true);
  });

  it("rejects a chat active_run_id that renders as nothing", () => {
    for (const active_run_id of ["", "  ", "\u200b", "\u2800"]) {
      const parsed = chat.safeParse({ ...baseChat, active_run_id });
      expect(parsed.success, JSON.stringify(active_run_id)).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["active_run_id"],
              message:
                "chat.active_run_id must contain visible text when present",
            }),
          ]),
        );
      }
    }
    expect(chat.safeParse({ ...baseChat, active_run_id: "run-1" }).success).toBe(true);
    expect(chat.safeParse({ ...baseChat, active_run_id: null }).success).toBe(true);
    expect(chat.safeParse(baseChat).success).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { chat, message } from "../../src/api/schemas";

const blanks = ["", "  ", "\u200b", "\u2800", "\u0085", "\u0007"];

describe("blank-rendering message text", () => {
  it("rejects a message whose text renders as nothing", () => {
    for (const role of ["user", "assistant"] as const) {
      for (const text of blanks) {
        const parsed = message.safeParse({ message_id: "msg-1", role, text });
        expect(parsed.success, `${role} ${JSON.stringify(text)}`).toBe(false);
        if (!parsed.success) {
          expect(parsed.error.issues).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                path: ["text"],
                message: "message.text must contain visible text",
              }),
            ]),
          );
        }
      }
    }
  });

  it("rejects a blank-text message inside a chat", () => {
    const parsed = chat.safeParse({
      chat_id: "chat-1",
      agent_id: "agent-1",
      messages: [{ message_id: "msg-1", role: "assistant", text: "\u2800" }],
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: ["messages", 0, "text"] }),
        ]),
      );
    }
  });

  it("accepts visible text, including joiners inside real words", () => {
    expect(
      message.safeParse({ message_id: "msg-1", role: "user", text: "hi" })
        .success,
    ).toBe(true);
    expect(
      message.safeParse({
        message_id: "msg-1",
        role: "assistant",
        text: "portrait\u200dteam",
      }).success,
    ).toBe(true);
  });
});

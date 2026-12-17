import { describe, expect, it } from "vitest";
import { publicTask } from "../../src/api/schemas";

const task = (title: string) => ({
  task_id: "task-1",
  title,
  output: "Done",
  agent_id: "agent-1",
});
const blanks = ["", "  ", "\uE000", "\uFDD0", "\uFFFE", "\u200b", "\u2800", "\u0301"];

describe("publicTask title visible-text guard", () => {
  it("rejects a title that renders as nothing", () => {
    for (const title of blanks) {
      const parsed = publicTask.safeParse(task(title));
      expect(parsed.success, JSON.stringify(title)).toBe(false);
      if (!parsed.success)
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["title"],
              message: "publicTask.title must contain visible text",
            }),
          ]),
        );
    }
  });

  it("accepts a visible title, including punctuation and attached marks", () => {
    expect(publicTask.safeParse(task("Q&A #1")).success).toBe(true);
    expect(publicTask.safeParse(task("Cafe\u0301 summary")).success).toBe(true);
  });
});

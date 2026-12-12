import { describe, expect, it } from "vitest";
import { memory } from "../../src/api/schemas";

const blanks = ["", "  ", "\u200b", "\u2800", "\u0085", "\u0000", "\u0007"];

function makeMemory(overrides: Record<string, unknown> = {}) {
  return {
    memory_id: "mem-1",
    agent_id: "agent-1",
    scope: "room",
    visibility: "private" as const,
    text: "Observed fact",
    trust: "tool_observed" as const,
    provenance: [{ kind: "tool_call", id: "prov-1" }],
    ...overrides,
  };
}

describe("blank-rendering memory identifiers and text", () => {
  it("rejects memory_id, agent_id, scope, and text that render as nothing", () => {
    for (const field of ["memory_id", "agent_id", "scope", "text"] as const) {
      for (const value of blanks) {
        const parsed = memory.safeParse(makeMemory({ [field]: value }));
        expect(parsed.success, `${field}=${JSON.stringify(value)}`).toBe(
          false,
        );
        if (!parsed.success) {
          expect(parsed.error.issues).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                path: [field],
                message: `memory.${field} must contain visible text`,
              }),
            ]),
          );
        }
      }
    }
  });

  it("rejects a blank-rendering provenance kind", () => {
    for (const value of blanks) {
      const parsed = memory.safeParse(
        makeMemory({ provenance: [{ kind: value, id: "prov-1" }] }),
      );
      expect(parsed.success, `kind=${JSON.stringify(value)}`).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["provenance", 0, "kind"],
              message: "memory.provenance.kind must contain visible text",
            }),
          ]),
        );
      }
    }
  });

  it("accepts a normal memory and text containing spaces/punctuation", () => {
    expect(memory.safeParse(makeMemory()).success).toBe(true);
    expect(
      memory.safeParse(
        makeMemory({ scope: "room 1", text: "a fact: x/y!" }),
      ).success,
    ).toBe(true);
  });
});

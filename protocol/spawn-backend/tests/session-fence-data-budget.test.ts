import { describe, expect, it } from "vitest";
import { enrollmentIntent, sessionData } from "../src/session-fence";

// Every level is one small object whose 16 keys all reference the same child,
// so the input graph holds a handful of objects while a naive recursive copy
// expands it into 16 ** depth leaf values.
function sharedDag(depth: number): unknown {
  let node: unknown = "x";
  for (let level = 0; level < depth; level++) {
    const child = node;
    node = Object.fromEntries(
      Array.from({ length: 16 }, (_, index) => [`k${index}`, child]),
    );
  }
  return node;
}

describe("sessionData total copy budget", () => {
  it("refuses a shared-reference graph instead of expanding it", () => {
    expect(() => sessionData(sharedDag(5))).toThrow(
      expect.objectContaining({ code: "INVALID_SESSION_INPUT", status: 422 }),
    );
  });

  it("refuses the same graph smuggled into an enrollment intent", () => {
    expect(() =>
      enrollmentIntent({
        enrollment_version: "spawn.session-enrollment.v1",
        activation_id: "act_1",
        binding: {
          session_ref: "sess_1",
          session_epoch: 5,
          scope: { owner_id: "owner_1", project_id: "project_1" },
          expires_at_ms: 10_000,
        },
        extra: sharedDag(5),
      }),
    ).toThrow(
      expect.objectContaining({ code: "INVALID_SESSION_INPUT", status: 422 }),
    );
  });

  it("still copies an ordinary enrollment intent", () => {
    const intent = enrollmentIntent({
      enrollment_version: "spawn.session-enrollment.v1",
      activation_id: "act_1",
      binding: {
        session_ref: "sess_1",
        session_epoch: 5,
        scope: { owner_id: "owner_1", project_id: "project_1" },
        expires_at_ms: 10_000,
      },
    });
    expect(intent.binding.session_epoch).toBe(5);
  });
});

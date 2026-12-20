import { describe, expect, it } from "vitest";
import {
  expectedEnrollmentAck,
  expectedRevocationAck,
  type SessionEnrollmentIntent,
  type SessionRevocationIntent,
} from "../src/session-fence";

const binding = () => ({
  session_ref: "sess_1",
  session_epoch: 5,
  scope: { owner_id: "owner_1", project_id: "project_1" },
  expires_at_ms: 10_000,
});

describe("expected session acks", () => {
  it("does not alias the enrollment intent binding", () => {
    const intent: SessionEnrollmentIntent = {
      enrollment_version: "spawn.session-enrollment.v1",
      activation_id: "act_1",
      binding: binding(),
    };
    const ack = expectedEnrollmentAck(intent);
    expect(ack.binding).toEqual(intent.binding);
    ack.binding.session_epoch = 99;
    ack.binding.scope.owner_id = "owner_2";
    expect(intent.binding.session_epoch).toBe(5);
    expect(intent.binding.scope.owner_id).toBe("owner_1");
  });

  it("does not alias the revocation intent binding", () => {
    const intent: SessionRevocationIntent = {
      revocation_version: "spawn.session-revocation.v1",
      revocation_id: "rev_1",
      binding: binding(),
      successor_epoch: 6,
    };
    const ack = expectedRevocationAck(intent);
    expect(ack.binding).toEqual(intent.binding);
    intent.binding.expires_at_ms = 1;
    intent.binding.scope.project_id = "project_2";
    expect(ack.binding.expires_at_ms).toBe(10_000);
    expect(ack.binding.scope.project_id).toBe("project_1");
  });
});

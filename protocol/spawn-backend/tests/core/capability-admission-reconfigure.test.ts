import { afterEach, describe, expect, it } from "vitest";
import type { CoreSessionBinding } from "../../src/session-fence";
import {
  CapabilityReachability,
  capabilityScope,
  publicAdmissions,
  type ReceiverPin,
} from "../../src/core/capability-reachability";
import { TestSql } from "../sql";

const stores: TestSql[] = [];
afterEach(() => {
  for (const sql of stores.splice(0)) sql.db.close();
});

describe("capability admission reconfigure", () => {
  it("re-enabling the identical pin keeps the generation, inbox and senders", async () => {
    const sql = new TestSql();
    stores.push(sql);
    const targetOwner = { owner_id: "owner_target", project_id: "project_target" };
    const senderOwner = { owner_id: "owner_sender", project_id: "project_sender" };
    const targetBinding: CoreSessionBinding = {
      session_ref: "session_target",
      session_epoch: 1,
      expires_at_ms: 1000000,
      scope: targetOwner,
    };
    const senderBinding: CoreSessionBinding = {
      session_ref: "session_sender",
      session_epoch: 1,
      expires_at_ms: 1000000,
      scope: senderOwner,
    };
    const pin: ReceiverPin = {
      room_id: "room_target",
      scope: capabilityScope(targetOwner),
      revision: 1,
      manifest_sha256: "a".repeat(64),
      services: ["inquiry"],
    };
    const bus = new CapabilityReachability({
      sql,
      now: () => 1000,
      authorized: (binding, run) =>
        sql.transaction(() =>
          run({ ...binding.scope, wallet_public_key: "1".repeat(32) }),
        ),
      observe: async (binding, room_id) => ({
        room_id,
        scope: capabilityScope(binding.scope),
        revision: 1,
        running: true,
        published: room_id === pin.room_id,
      }),
      resolve: async (id) => (id === pin.room_id ? pin : null),
    });
    const configure = (key: string, expected: number) =>
      bus.run(targetBinding, {
        action: "configure",
        room_id: pin.room_id,
        key,
        body: {
          enabled: true,
          expected_revision: 1,
          expected_admission_revision: expected,
        },
      });
    const send = (key: string) =>
      bus.run(senderBinding, {
        action: "send",
        room_id: "room_sender",
        key,
        body: {
          expected_revision: 1,
          admission_revision: 1,
          target_room_id: pin.room_id,
          service_id: "inquiry",
          quoted_brief: "Review supplied evidence",
        },
      });
    const inbox = async () => {
      const result = await bus.run(targetBinding, {
        action: "inbox",
        room_id: pin.room_id,
        cursor: 0,
      });
      if (!("items" in result)) throw new Error("inbox expected");
      return result;
    };

    await expect(configure("enable", 0)).resolves.toMatchObject({
      enabled: true,
      admission_revision: 1,
    });
    await expect(send("one")).resolves.toMatchObject({ state: "committed" });
    expect((await inbox()).items).toHaveLength(1);

    // The same pin under a fresh key is not a new grant: the generation
    // (and with it the retained inbox and senders' admission_revision)
    // must survive instead of being rotated away.
    await expect(configure("enable-again", 1)).resolves.toMatchObject({
      enabled: true,
      admission_revision: 1,
    });
    expect(publicAdmissions(sql, [pin])).toEqual([1]);
    expect((await inbox()).items).toHaveLength(1);
    await expect(send("two")).resolves.toMatchObject({ state: "committed" });
    expect((await inbox()).items).toHaveLength(2);
  });
});

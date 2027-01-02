import { describe, expect, it } from "vitest";
import {
  CONVERSATION_VERSION,
  ConversationJournal,
  hash,
  type ConversationPacket,
  type Lease,
} from "../src/core/offline-conversation.mjs";
import { SqliteWorkbenchStore } from "../src/core/offline-workbench.mjs";

const source = { project_ref: "proj-a", room_ref: "room-a" };
const target = { project_ref: "proj-b", room_ref: "room-b" };
const now = 1_800_000_000_000;

function makeRequest(key: string) {
  return {
    version: CONVERSATION_VERSION,
    source,
    target,
    actor: "actor-1",
    thread: "thread-1",
    original_key: key,
    grant: { ref: "grant-1", epoch: 1 },
    expires_at_ms: now + 60_000,
    text: "hello offline peer",
    reply_to: null,
  };
}

describe("offline-conversation guards", () => {
  it("maps corrupt SQLite JSON in outbox/inbox rows to OFFLINE_CORRUPT instead of SyntaxError", () => {
    const store = new SqliteWorkbenchStore(":memory:", source, () => now);
    try {
      const journal = new ConversationJournal(store, () => true);
      const binding = journal.enqueue(makeRequest("k-corrupt"), "sub");

      store.sql.exec(
        "UPDATE offline_conversation_outbox_v1 SET packet=? WHERE id=?",
        "{bad-json",
        binding.original_id,
      );
      let caught: unknown;
      try {
        journal.status(binding.original_id, "sub");
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught).not.toBeInstanceOf(SyntaxError);
      expect((caught as Error).message).toBe("OFFLINE_CORRUPT");
    } finally {
      store.close();
    }
  });

  it("rejects corrupted or forged stored observation in status() with OFFLINE_CORRUPT", () => {
    const store = new SqliteWorkbenchStore(":memory:", source, () => now);
    try {
      const journal = new ConversationJournal(store, () => true);
      const binding = journal.enqueue(makeRequest("k-obs"), "sub");
      const lease = journal.claim("sub");
      expect(lease).not.toBeNull();
      journal.recordUnknown(lease!, "sub");

      // Tamper stored observation with a forged APPLIED receipt on a non-final row
      store.sql.exec(
        "UPDATE offline_conversation_outbox_v1 SET observation=? WHERE id=?",
        JSON.stringify({
          original_id: binding.original_id,
          request_sha256: "sha256:" + "0".repeat(64),
          status: "APPLIED",
          receipt_sha256: "sha256:" + "f".repeat(64),
        }),
        binding.original_id,
      );
      expect(() => journal.status(binding.original_id, "sub")).toThrow(
        "OFFLINE_CORRUPT",
      );

      // Corrupt observation JSON must also map to OFFLINE_CORRUPT
      store.sql.exec(
        "UPDATE offline_conversation_outbox_v1 SET observation=? WHERE id=?",
        "{not-json",
        binding.original_id,
      );
      let caught: unknown;
      try {
        journal.status(binding.original_id, "sub");
      } catch (err) {
        caught = err;
      }
      expect(caught).not.toBeInstanceOf(SyntaxError);
      expect((caught as Error).message).toBe("OFFLINE_CORRUPT");
    } finally {
      store.close();
    }
  });

  it("rejects malformed lease objects in assertLease() and recordUnknown() with OFFLINE_LEASE_STALE", () => {
    const store = new SqliteWorkbenchStore(":memory:", source, () => now);
    try {
      const journal = new ConversationJournal(store, () => true);
      for (const badLease of [
        null,
        undefined,
        {},
        { packet: null },
        { packet: { reference: {} } },
      ]) {
        let aErr: unknown;
        try {
          journal.assertLease(badLease as unknown as Lease<ConversationPacket>, "sub");
        } catch (err) {
          aErr = err;
        }
        expect(aErr).not.toBeInstanceOf(TypeError);
        expect((aErr as Error).message).toBe("OFFLINE_LEASE_STALE");

        let rErr: unknown;
        try {
          journal.recordUnknown(badLease as unknown as Lease<ConversationPacket>, "sub");
        } catch (err) {
          rErr = err;
        }
        expect(rErr).not.toBeInstanceOf(TypeError);
        expect((rErr as Error).message).toBe("OFFLINE_LEASE_STALE");
      }
    } finally {
      store.close();
    }
  });

  it("rejects null or non-object observations in settle with OFFLINE_OBSERVATION_CHANGED instead of TypeError", () => {
    const store = new SqliteWorkbenchStore(":memory:", { project_ref: "proj-a", room_ref: "room-a" }, () => 1_000);
    try {
      const journal = new ConversationJournal(store, () => true);
      const { original_id } = journal.enqueue(
        {
          version: "spawn.offline-conversation.v1",
          source: { project_ref: "proj-a", room_ref: "room-a" },
          target: { project_ref: "proj-b", room_ref: "room-b" },
          actor: "actor-a",
          thread: "thread-1",
          original_key: "key-1",
          grant: { ref: "grant-1", epoch: 1 },
          expires_at_ms: 60_000,
          text: "hello",
          reply_to: null,
        },
        "sub",
      );
      expect(journal.claim("sub")).not.toBeNull();

      for (const badObs of [null, undefined, 42, "bad", []]) {
        let err: unknown;
        try {
          journal.settle(original_id, badObs as never, "sub");
        } catch (e) {
          err = e;
        }
        expect(err).not.toBeInstanceOf(TypeError);
        expect((err as Error).message).toBe("OFFLINE_OBSERVATION_CHANGED");
      }

      // Structurally corrupt stored outbox packet must report OFFLINE_CORRUPT, not OFFLINE_INVALID.
      store.sql.exec("UPDATE offline_conversation_outbox_v1 SET packet=? WHERE id=?", "{}", original_id);
      expect(() => journal.status(original_id, "sub")).toThrow("OFFLINE_CORRUPT");
    } finally {
      store.close();
    }
  });
  it("reports a structurally corrupt stored packet in inbox()/enqueue() as OFFLINE_CORRUPT, not OFFLINE_INVALID", () => {
    const storeA = new SqliteWorkbenchStore(":memory:", source, () => now);
    const storeB = new SqliteWorkbenchStore(":memory:", target, () => now);
    try {
      const journalA = new ConversationJournal(storeA, () => true);
      const journalB = new ConversationJournal(storeB, () => true);
      const binding = journalA.enqueue(makeRequest("k-inbox-corrupt"), "sub");
      const lease = journalA.claim("sub");
      expect(lease).not.toBeNull();
      const packet = lease!.packet;
      expect(journalB.receive(packet, "sub")).toMatchObject({ status: "APPLIED" });

      // Structurally corrupt (valid JSON, wrong shape) inbox packet: the
      // #437 out() fix already maps this to OFFLINE_CORRUPT; inbox() and
      // enqueue()'s replay branch must do the same.
      storeB.sql.exec(
        "UPDATE offline_conversation_inbox_v1 SET packet=? WHERE id=?",
        "{}",
        binding.original_id,
      );
      expect(() => journalB.read(binding.original_id, "sub")).toThrow("OFFLINE_CORRUPT");
      expect(() => journalB.observe(packet.reference, "sub")).toThrow("OFFLINE_CORRUPT");
      expect(() => journalB.receive(packet, "sub")).toThrow("OFFLINE_CORRUPT");

      // Same hole in enqueue()'s replay branch (corrupt outbox packet).
      const storeC = new SqliteWorkbenchStore(":memory:", source, () => now);
      try {
        const journalC = new ConversationJournal(storeC, () => true);
        const replay = journalC.enqueue(makeRequest("k-enqueue-corrupt"), "sub");
        storeC.sql.exec(
          "UPDATE offline_conversation_outbox_v1 SET packet=? WHERE id=?",
          "{}",
          replay.original_id,
        );
        expect(() => journalC.enqueue(makeRequest("k-enqueue-corrupt"), "sub")).toThrow(
          "OFFLINE_CORRUPT",
        );
      } finally {
        storeC.close();
      }
    } finally {
      storeA.close();
      storeB.close();
    }
  });

  it("refuses a stored packet carrying two values for one field as OFFLINE_CORRUPT", () => {
    const store = new SqliteWorkbenchStore(":memory:", source, () => now);
    try {
      const journal = new ConversationJournal(store, () => true);
      const binding = journal.enqueue(makeRequest("k-dup-packet"), "sub");
      const [row] = store.sql.exec(
        "SELECT packet FROM offline_conversation_outbox_v1 WHERE id=?",
        binding.original_id,
      ) as { packet: string }[];
      // JSON.parse keeps the last text, so the collapsed packet still checks;
      // the stored row nevertheless carries two texts (the escaped spelling
      // decodes to the same member name).
      const dupPacket = row.packet.replace(
        '"text":"hello offline peer"',
        '"text":"forged first text","te\u0078t":"hello offline peer"',
      );
      expect(dupPacket).not.toBe(row.packet);
      store.sql.exec(
        "UPDATE offline_conversation_outbox_v1 SET packet=? WHERE id=?",
        dupPacket,
        binding.original_id,
      );
      expect(() => journal.status(binding.original_id, "sub")).toThrow("OFFLINE_CORRUPT");
      expect(() => journal.enqueue(makeRequest("k-dup-packet"), "sub")).toThrow("OFFLINE_CORRUPT");
    } finally {
      store.close();
    }
  });

  it("refuses a stored inbox ref with a duplicate member and maps a corrupt result to OFFLINE_CORRUPT", () => {
    const storeA = new SqliteWorkbenchStore(":memory:", source, () => now);
    const storeB = new SqliteWorkbenchStore(":memory:", target, () => now);
    try {
      const journalA = new ConversationJournal(storeA, () => true);
      const journalB = new ConversationJournal(storeB, () => true);
      const binding = journalA.enqueue(makeRequest("k-dup-ref"), "sub");
      const lease = journalA.claim("sub");
      expect(lease).not.toBeNull();
      expect(journalB.receive(lease!.packet, "sub")).toMatchObject({ status: "APPLIED" });
      const [row] = storeB.sql.exec(
        "SELECT ref, result FROM offline_conversation_inbox_v1 WHERE id=?",
        binding.original_id,
      ) as { ref: string; result: string }[];
      const dupRef = row.ref.replace('"actor":"actor-1"', '"actor":"other","act\u006fr":"actor-1"');
      expect(dupRef).not.toBe(row.ref);
      storeB.sql.exec(
        "UPDATE offline_conversation_inbox_v1 SET ref=? WHERE id=?",
        dupRef,
        binding.original_id,
      );
      expect(() => journalB.read(binding.original_id, "sub")).toThrow("OFFLINE_CORRUPT");
      expect(() => journalB.observe(lease!.packet.reference, "sub")).toThrow("OFFLINE_CORRUPT");

      // A forged stored result (wrong receipt digest) is corruption too, not
      // an observation mismatch: retained rows report OFFLINE_CORRUPT.
      const forged = JSON.parse(row.result);
      forged.receipt_sha256 = "sha256:" + "f".repeat(64);
      storeB.sql.exec(
        "UPDATE offline_conversation_inbox_v1 SET ref=?, result=? WHERE id=?",
        row.ref,
        JSON.stringify(forged),
        binding.original_id,
      );
      expect(() => journalB.read(binding.original_id, "sub")).toThrow("OFFLINE_CORRUPT");
    } finally {
      storeA.close();
      storeB.close();
    }
  });

  it("refuses a stored seal request ref with two values for one field, and accepts a valid seal", () => {
    const sealObs = (r: { original_id: string; request_sha256: string }) => ({
      original_id: r.original_id,
      request_sha256: r.request_sha256,
      status: "ORIGINAL_NO_EFFECT",
      fence: {
        kind: "durable_terminal_fence",
        authority: "recipient",
        seal_id: hash(["conversation-fence", "recipient", r]),
      },
    });
    const store = new SqliteWorkbenchStore(":memory:", source, () => now);
    try {
      const journal = new ConversationJournal(store, () => true);
      const binding = journal.enqueue(makeRequest("k-seal-dup"), "sub");
      const lease = journal.claim("sub");
      expect(lease).not.toBeNull();
      expect(journal.cancel(binding.original_id, "sub").status).toBe("UNKNOWN");
      const recovery = journal.prepareRecovery(binding.original_id, "sub", "seal_if_uncommitted");
      const r = recovery.reference;
      const [row] = store.sql.exec(
        "SELECT ref FROM offline_conversation_seal_requests_v1 WHERE id=?",
        binding.original_id,
      ) as { ref: string }[];
      const dupRef = row.ref.replace('"actor":"actor-1"', '"actor":"other","act\u006fr":"actor-1"');
      expect(dupRef).not.toBe(row.ref);
      store.sql.exec(
        "UPDATE offline_conversation_seal_requests_v1 SET ref=? WHERE id=?",
        dupRef,
        binding.original_id,
      );
      expect(() => journal.settle(binding.original_id, sealObs(r), "sub")).toThrow("OFFLINE_CORRUPT");
      expect(() => journal.prepareRecovery(binding.original_id, "sub", "seal_if_uncommitted")).toThrow(
        "OFFLINE_CORRUPT",
      );
    } finally {
      store.close();
    }

    // The same flow with an untampered seal request keeps working.
    const good = new SqliteWorkbenchStore(":memory:", source, () => now);
    try {
      const journal = new ConversationJournal(good, () => true);
      const binding = journal.enqueue(makeRequest("k-seal-ok"), "sub");
      expect(journal.claim("sub")).not.toBeNull();
      expect(journal.cancel(binding.original_id, "sub").status).toBe("UNKNOWN");
      const recovery = journal.prepareRecovery(binding.original_id, "sub", "seal_if_uncommitted");
      expect(journal.settle(binding.original_id, sealObs(recovery.reference), "sub").status).toBe(
        "ORIGINAL_NO_EFFECT",
      );
    } finally {
      good.close();
    }
  });

  it("refuses a fresh body of only private-use/noncharacter code points", () => {
    const store = new SqliteWorkbenchStore(":memory:", source, () => now);
    try {
      const journal = new ConversationJournal(store, () => true);
      for (const [index, text] of ["\uE000", "\uF8FF", "\uFDD0", "\uFFFE", "\u{1FFFE}"].entries()) {
        expect(() =>
          journal.enqueue({ ...makeRequest(`k-private-${index}`), text }, "sub"),
        ).toThrow("OFFLINE_INVALID");
      }
      // Visible text carrying an embedded private-use character stays.
      expect(
        journal.enqueue(
          { ...makeRequest("k-private-embedded"), text: "hello \uE003 peer" },
          "sub",
        ).original_id,
      ).toBeTruthy();
    } finally {
      store.close();
    }
  });
});

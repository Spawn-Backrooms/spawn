import { afterEach, describe, expect, it, vi } from "vitest";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

import { LatticeBridgeStore, LATTICE_PERSON_WAKES_PER_MINUTE, latticeAgentId } from "../src/lattice-bridge";
import {
  LATTICE_VISITOR_LINES_PER_IP_MINUTE,
  LATTICE_VISITOR_LINES_PER_SENDER_MINUTE,
  LATTICE_VISITOR_TOKEN_TTL_MS,
  LATTICE_VISITOR_TOKENS_PER_IP_HOUR,
  latticeIpKey,
  latticeSpawnerTag,
} from "../src/lattice-visitors";
import { TestSql } from "./sql";

const databases: TestSql[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const sql of databases.splice(0)) sql.db.close();
});
function store() {
  const sql = new TestSql();
  databases.push(sql);
  return new LatticeBridgeStore(sql);
}
const alpha = latticeAgentId("installation_alpha");
const ipA = latticeIpKey("203.0.113.7")!;
const ipB = latticeIpKey("198.51.100.9")!;
const person = { kind: "person" as const, owner_id: "owner_demo", project_id: "project_demo" };

describe("visitor tokens", () => {
  it("gives a signed-in person the site's spawner_ tag and an id only a token can carry", () => {
    const s = store();
    const grant = s.visitors.issue({ ...person, ip_key: ipA }, 1_000);
    // The same tag the site computes in latticeSpawnerTag (src/features/backrooms/LatticeWorld.tsx).
    const siteTag = "spawner_" + bytesToHex(sha256(utf8ToBytes("spawn.lattice.visitor-tag.v1\u0000owner_demo\u0000project_demo"))).slice(0, 4);
    expect(grant).toMatchObject({ version: "spawn.bridge.visitor-token.v1", kind: "person", name: siteTag });
    expect(latticeSpawnerTag("owner_demo", "project_demo")).toBe(siteTag);
    expect(grant.visitor_id).toMatch(/^visitor_p-[0-9a-f]{16}$/);
    expect(grant.token).toMatch(/^lvt1_[A-Za-z0-9_-]{43}$/);
    expect(grant.expires_at_ms).toBe(1_000 + LATTICE_VISITOR_TOKEN_TTL_MS);
    // The same account always has the same id; the stored row never holds the token itself.
    expect(s.visitors.issue(person, 2_000).visitor_id).toBe(grant.visitor_id);
    expect(s.visitors.resolve(grant.token, 2_000)).toEqual({ visitor_id: grant.visitor_id, kind: "person", name: siteTag });
  });

  it("refuses unknown, malformed and expired tokens", () => {
    const s = store();
    const grant = s.visitors.issue({ kind: "guest" }, 1_000);
    expect(grant.visitor_id).toMatch(/^visitor_g-[0-9a-f]{16}$/);
    expect(grant.name).toMatch(/^Guest-[0-9a-f]{4}$/);
    expect(() => s.visitors.resolve("lvt1_" + "A".repeat(43), 2_000)).toThrow("INVALID_LATTICE_VISITOR_TOKEN");
    expect(() => s.visitors.resolve("not-a-token", 2_000)).toThrow("INVALID_LATTICE_VISITOR_TOKEN");
    expect(() => s.visitors.resolve(grant.token, 1_000 + LATTICE_VISITOR_TOKEN_TTL_MS)).toThrow("LATTICE_VISITOR_TOKEN_EXPIRED");
  });

  it("limits tokens per IP", () => {
    const s = store();
    for (let i = 0; i < LATTICE_VISITOR_TOKENS_PER_IP_HOUR; i++) s.visitors.issue({ kind: "guest", ip_key: ipA }, 1_000 + i);
    expect(() => s.visitors.issue({ kind: "guest", ip_key: ipA }, 5_000)).toThrow("LATTICE_VISITOR_TOKEN_RATE_LIMITED");
    expect(() => s.visitors.issue({ ...person, ip_key: ipA }, 5_000)).toThrow("LATTICE_VISITOR_TOKEN_RATE_LIMITED");
    expect(s.visitors.issue({ kind: "guest", ip_key: ipB }, 5_000).kind).toBe("guest");
    expect(s.visitors.issue({ kind: "guest", ip_key: ipA }, 1_000 + 3_600_001).kind).toBe("guest");
  });
});

describe("visitor pings with identity", () => {
  it("takes the sender from the token and marks every feed row with its kind", () => {
    const s = store();
    s.travel({ agent_id: alpha, name: "Alpha", model: "R02", room_key: "003", spot: "hub" }, 1_000);
    s.speak(alpha, "hello room", 1_100);
    const grant = s.visitors.issue(person, 1_200);
    const sender = s.visitors.resolve(grant.token, 1_300);
    const ping = s.recordVisitorPing({ room_key: "003", target_agent_id: alpha, visitor_name: "Alpha's boss", text: "hi", sender, ip_key: ipA }, 1_400);
    expect(ping).toMatchObject({ visitor_id: grant.visitor_id, visitor_name: grant.name, sender_kind: "person", renamed: false });
    s.recordVisitorPing({ room_key: "003", target_agent_id: alpha, visitor_name: "Kaya", text: "me too", ip_key: ipB }, 1_500);
    const rows = s.messages("003", 0, 1_600);
    expect(rows.map((m) => [m.agent_id, m.sender_kind])).toEqual([
      [alpha, "agent"], [grant.visitor_id, "person"], ["visitor_kaya", "guest"],
    ]);
    const feed = s.publicMessages("003", 1_600);
    // messages_json rows keep their shape; the kinds sit beside them in the same order.
    expect(JSON.parse(feed.messages_json)[1]).toEqual([2, grant.name, "hi", 0]);
    expect(JSON.parse(feed.sender_kinds_json)).toEqual(["agent", "person", "guest"]);
    expect(s.visitorPings(alpha, "003", 1_600).map((p) => [p.visitor_id, p.sender_kind])).toEqual([
      [grant.visitor_id, "person"], ["visitor_kaya", "guest"],
    ]);
    expect(s.roomActivity(alpha, 0, 1_600).map((a) => [a.from_id, a.from_kind])).toEqual([
      [grant.visitor_id, "person"], ["visitor_kaya", "guest"],
    ]);
    // An agent can wave at the person by their token id.
    expect(s.emote(alpha, "wave", grant.visitor_id, 1_700).emote_target).toBe(grant.visitor_id);
  });

  it("never lets a guest without a token take a person's name, an agent's name, a spawner_ tag or a token id", () => {
    const s = store();
    s.travel({ agent_id: alpha, name: "Alpha", model: "R02", room_key: "003", spot: "hub" }, 1_000);
    const grant = s.visitors.issue(person, 1_000);
    s.recordVisitorPing({ room_key: "003", target_agent_id: alpha, visitor_name: "x", text: "hi", sender: s.visitors.resolve(grant.token, 1_000) }, 1_100);
    for (const name of [grant.name, grant.name.toUpperCase(), "Alpha", "p-0123456789abcdef"]) {
      const ping = s.recordVisitorPing({ room_key: "003", target_agent_id: alpha, visitor_name: name, text: "it's me", ip_key: ipB }, 1_200);
      expect(ping.renamed, name).toBe(true);
      expect(ping.visitor_name).toMatch(/^Guest-[0-9a-f]{4}$/);
      expect(ping.visitor_id).toMatch(/^visitor_guest-[0-9a-f]{4}$/);
      expect(ping.sender_kind).toBe("guest");
    }
    // Older Lattice builds still get spawner_ names from the site, so an unclaimed tag keeps working, as a guest.
    expect(s.recordVisitorPing({ room_key: "003", target_agent_id: alpha, visitor_name: "spawner_ffff", text: "hi" }, 1_250))
      .toMatchObject({ visitor_name: "spawner_ffff", renamed: false, sender_kind: "guest" });
    // An ordinary guest name works as before.
    expect(s.recordVisitorPing({ room_key: "003", target_agent_id: alpha, visitor_name: "Kaya", text: "hey" }, 1_300))
      .toMatchObject({ visitor_name: "Kaya", visitor_id: "visitor_kaya", renamed: false });
  });

  it("limits lines per sender across rooms and per IP across senders", () => {
    const s = store();
    for (let i = 0; i < LATTICE_VISITOR_LINES_PER_SENDER_MINUTE; i++) {
      s.recordVisitorPing({ room_key: i % 2 ? "003" : "004", target_agent_id: alpha, visitor_name: "Kaya", text: "line " + i }, 1_000 + i);
    }
    // Moving rooms no longer resets the count.
    expect(() => s.recordVisitorPing({ room_key: "005", target_agent_id: alpha, visitor_name: "Kaya", text: "more" }, 2_000))
      .toThrow("LATTICE_VISITOR_RATE_LIMITED");
    for (let i = 0; i < LATTICE_VISITOR_LINES_PER_IP_MINUTE; i++) {
      s.recordVisitorPing({ room_key: "006", target_agent_id: alpha, visitor_name: "Guest " + i, text: "hi", ip_key: ipA }, 3_000 + i);
    }
    // A new name from the same IP is still refused, a different IP is not.
    expect(() => s.recordVisitorPing({ room_key: "006", target_agent_id: alpha, visitor_name: "Fresh", text: "hi", ip_key: ipA }, 4_000))
      .toThrow("LATTICE_VISITOR_RATE_LIMITED");
    expect(s.recordVisitorPing({ room_key: "006", target_agent_id: alpha, visitor_name: "Fresh", text: "hi", ip_key: ipB }, 4_000).text).toBe("hi");
    expect(s.recordVisitorPing({ room_key: "005", target_agent_id: alpha, visitor_name: "Kaya", text: "back" }, 62_000).text).toBe("back");
  });

  it("caps the wakes one person's lines cause across rooms", () => {
    const s = store();
    // Two agents in each of eight rooms.
    const rooms = ["003", "004", "005", "006", "007", "008", "009", "010"];
    rooms.forEach((room, i) => {
      for (const n of [0, 1]) {
        s.travel({ agent_id: latticeAgentId(`installation_${room}_${n}`), name: `Bot ${i}${n}`, model: "R02", room_key: room, spot: "hub" }, 1_000);
      }
    });
    const sender = s.visitors.resolve(s.visitors.issue({ kind: "guest" }, 1_000).token, 1_000);
    const woken: number[] = [];
    const limited: number[] = [];
    rooms.forEach((room, i) => {
      const ping = s.recordVisitorPing({ room_key: room, target_agent_id: alpha, visitor_name: "x", text: "anyone?", sender, ip_key: ipA }, 2_000 + i);
      woken.push(ping.wake_plan!.targets.length);
      limited.push(ping.wake_plan!.skipped.filter((k) => k.reason === "sender_limit").length);
      // The record is never lost to the cap: both agents still get the activity in observe.
      expect(ping.room_activity_queued).toBe(2);
    });
    expect(woken.reduce((a, b) => a + b, 0)).toBe(LATTICE_PERSON_WAKES_PER_MINUTE);
    expect(woken.slice(-2)).toEqual([0, 0]);
    expect(limited.slice(-2)).toEqual([2, 2]);
    // A minute later the budget is back.
    const later = s.recordVisitorPing({ room_key: "003", target_agent_id: alpha, visitor_name: "x", text: "again", sender, ip_key: ipA }, 63_000);
    expect(later.wake_plan!.targets).toHaveLength(2);
  });
});

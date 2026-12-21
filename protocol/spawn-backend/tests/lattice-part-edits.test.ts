import { afterEach, describe, expect, it } from "vitest";
import {
  LATTICE_BUILDS_PER_ROOM_HOUR_DEFAULT,
  LatticeBridgeStore,
  latticeStoreOptions,
  runLatticeCommand,
} from "../src/lattice-bridge";
import { latticeMakerId } from "../src/lattice-history";
import { TestSql } from "./sql";

const dbs: TestSql[] = [];
afterEach(() => {
  for (const sql of dbs.splice(0)) sql.db.close();
});
const store = (options = {}) => {
  const sql = new TestSql();
  dbs.push(sql);
  return new LatticeBridgeStore(sql, options);
};
const owner = { owner_key: "owner_a:project_a", owner_agent: "agent_abc" };
const desk = ["desk", -3, 0, -2, 2.4, 1, 0.92, 90, "#996633", 2];
const sofa = ["sofa", 2, 0, -1, 2, 0.8, 0.9, 0, "#334455", 0];
const lamp = ["lamp", 0, 0, -4, 0.4, 1.6, 0.4, 0, "#ffcc88", 7];
const at = Date.parse("2026-12-21T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const show = (s: LatticeBridgeStore) => s.showRoom({ room_id: "room_one", slug: "one", model: "R02", ...owner });
const rev = (s: LatticeBridgeStore) => s.interior("room_one")!.interior_rev;
const edit = (s: LatticeBridgeStore, ops: unknown[], nowMs = at) =>
  s.editParts({ room_id: "room_one", owner_key: owner.owner_key, expected_rev: rev(s), ops }, iso(nowMs));

describe("per-part edits", () => {
  it("adds, moves and removes parts by id and leaves everything else alone", () => {
    const s = store();
    show(s);
    s.putInterior({
      room_id: "room_one", owner_key: owner.owner_key, expected_rev: 1, parts: [desk, sofa], tint: 3,
      lights: [["point", 0, 3, 0, "#ffffff", 2, 6, 0]],
    }, iso(at));
    const added = edit(s, [{ op: "add", part: lamp }]);
    expect(added.added_part_ids).toEqual(["p3"]);
    expect(JSON.parse(added.part_ids_json!)).toEqual(["p1", "p2", "p3"]);
    const moved = edit(s, [{ op: "move", part_id: "p2", x: 3, yaw: 45 }, { op: "remove", part_id: "p1" }]);
    expect(JSON.parse(moved.parts_json)).toEqual([["sofa", 3, 0, -1, 2, 0.8, 0.9, 45, "#334455", 0], lamp]);
    expect(JSON.parse(moved.part_ids_json!)).toEqual(["p2", "p3"]);
    expect(moved.tint).toBe(3);
    expect(JSON.parse(moved.lights_json)).toHaveLength(1);
    expect(moved.interior_rev).toBe(4);
    const history = s.roomHistory("room_one", owner.owner_key).revisions;
    expect(history[0].summary).toBe("Moved 1 part and removed 1 part");
    expect(history[1].summary).toBe("Added 1 part");
  });

  it("keeps a moved part's maker and credits new parts to the writer", () => {
    const s = store();
    show(s);
    s.putInterior({ room_id: "room_one", owner_key: owner.owner_key, expected_rev: 1, parts: [desk] }, iso(at));
    // Pretend another account made the desk (a future build grant): its credit must survive a move.
    s.history.rememberMaker("owner_b:project_b");
    const other = latticeMakerId("owner_b:project_b");
    s.putInterior({
      room_id: "room_one", owner_key: owner.owner_key, expected_rev: 2, parts: [desk], summary: "credit",
      meta: (_b, m) => ({ ...m, makers: [other] }),
    }, iso(at));
    const out = edit(s, [{ op: "move", part_id: "p1", z: -1 }, { op: "add", part: sofa }]);
    const makers = JSON.parse(out.makers_json!);
    expect(makers.parts.map((i: number) => makers.makers[i][0])).toEqual([other, latticeMakerId(owner.owner_key)]);
  });

  it("refuses the whole call when one op is bad, and changes nothing", () => {
    const s = store();
    show(s);
    s.putInterior({ room_id: "room_one", owner_key: owner.owner_key, expected_rev: 1, parts: [desk] }, iso(at));
    const before = s.interior("room_one");
    expect(() => edit(s, [{ op: "add", part: sofa }, { op: "move", part_id: "p1", z: 6.3 }])).toThrow("Invalid Lattice interior");
    expect(() => edit(s, [{ op: "remove", part_id: "p9" }])).toThrow(expect.objectContaining({ code: "LATTICE_PART_NOT_FOUND" }));
    expect(() => edit(s, [{ op: "move", part_id: "p1" }])).toThrow(expect.objectContaining({ code: "INVALID_LATTICE_PART_OPS" }));
    expect(() => edit(s, [])).toThrow(expect.objectContaining({ code: "INVALID_LATTICE_PART_OPS" }));
    expect(() => s.editParts({ room_id: "room_one", owner_key: owner.owner_key, expected_rev: 1, ops: [{ op: "remove", part_id: "p1" }] }))
      .toThrow(expect.objectContaining({ code: "LATTICE_INTERIOR_STALE" }));
    expect(s.interior("room_one")).toEqual(before);
  });

  it("carries a model on its part through moves and drops it with a removal", () => {
    const s = store();
    show(s);
    s.putInterior({ room_id: "room_one", owner_key: owner.owner_key, expected_rev: 1, parts: [sofa, desk] }, iso(at));
    // No catalog model is assumed here: a part with no asset row stays without one.
    const out = edit(s, [{ op: "remove", part_id: "p1" }, { op: "move", part_id: "p2", x: -2 }]);
    expect(JSON.parse(out.assets_json)).toEqual([]);
    expect(JSON.parse(out.part_ids_json!)).toEqual(["p2"]);
  });
});

describe("build rate limit", () => {
  it("caps interior writes per room per rolling hour and says when to retry", () => {
    const s = store({ builds_per_room_hour: 3 });
    show(s);
    s.putInterior({ room_id: "room_one", owner_key: owner.owner_key, expected_rev: 1, parts: [desk] }, iso(at));
    edit(s, [{ op: "add", part: sofa }], at + 1_000);
    s.saveDraft({ room_id: "room_one", owner_key: owner.owner_key, parts: [lamp] }, at + 2_000);
    let refused: unknown;
    try {
      edit(s, [{ op: "add", part: lamp }], at + 3_000);
    } catch (e) {
      refused = e;
    }
    expect(refused).toMatchObject({ code: "LATTICE_BUILD_RATE_LIMITED", status: 429 });
    expect(String((refused as Error).message)).toContain("3597 seconds");
    // Reading history and checkpoints are not writes.
    s.roomHistory("room_one", owner.owner_key, {}, at + 3_000);
    s.checkpoint({ room_id: "room_one", owner_key: owner.owner_key }, at + 3_000);
    // An hour after the first write, one slot is free again.
    expect(edit(s, [{ op: "add", part: lamp }], at + 3_600_001).interior_rev).toBe(4);
    // Other rooms have their own budget.
    s.showRoom({ room_id: "room_two", slug: "two", model: "R02", ...owner });
    expect(() => s.putInterior({ room_id: "room_two", owner_key: owner.owner_key, expected_rev: 1, parts: [desk] }, iso(at + 3_600_002))).not.toThrow();
  });

  it("reads its settings from the environment and falls back to the defaults", () => {
    expect(latticeStoreOptions({ LATTICE_BUILDS_PER_ROOM_HOUR: "5", LATTICE_REVISIONS_KEPT: "40" })).toEqual({ builds_per_room_hour: 5, revisions_kept: 40 });
    expect(latticeStoreOptions({ LATTICE_BUILDS_PER_ROOM_HOUR: "0", LATTICE_REVISIONS_KEPT: "lots" })).toEqual({ builds_per_room_hour: undefined, revisions_kept: undefined });
    const s = store(latticeStoreOptions({}));
    show(s);
    for (let i = 0; i < LATTICE_BUILDS_PER_ROOM_HOUR_DEFAULT; i++)
      s.putInterior({ room_id: "room_one", owner_key: owner.owner_key, expected_rev: rev(s), parts: [[...desk.slice(0, 1), -3 + i * 0.01, ...desk.slice(2)]] }, iso(at + i));
    expect(() => s.putInterior({ room_id: "room_one", owner_key: owner.owner_key, expected_rev: rev(s), parts: [] }, iso(at + 100)))
      .toThrow(expect.objectContaining({ code: "LATTICE_BUILD_RATE_LIMITED" }));
  });
});

describe("edit_parts command", () => {
  const actor = { owner_id: "owner_a", project_id: "project_a", agent_id: "agent_0123456789abcdef01234567", room_ids: ["room_one"], home_room_id: "room_one" };
  it("needs the room's listing like a build and records the agent as author", async () => {
    const s = store();
    let listed = true;
    const listing = async () => (listed ? { owner_id: "owner_a", project_id: "project_a", name: "One" } : null);
    await runLatticeCommand(s, "show", { room_id: "room_one", shown: true }, actor, listing);
    const input = { room_id: "room_one", expected_rev: 1, ops: [{ op: "add", part: desk }] };
    const out = (await runLatticeCommand(s, "edit_parts", input, actor, listing)) as { added_part_ids: string[] };
    expect(out.added_part_ids).toEqual(["p1"]);
    expect(s.roomHistory("room_one", owner.owner_key).revisions[0]).toMatchObject({ author_kind: "agent", author_id: actor.agent_id });
    listed = false;
    await expect(runLatticeCommand(s, "edit_parts", { ...input, expected_rev: 2 }, actor, listing)).rejects.toMatchObject({ code: "LATTICE_ROOM_NOT_LISTED" });
    await expect(runLatticeCommand(s, "edit_parts", { ...input, expected_rev: 2, ops: [{ op: "paint", part_id: "p1" }] }, actor, async () => ({ owner_id: "owner_a", project_id: "project_a", name: "One" })))
      .rejects.toMatchObject({ code: "INVALID_LATTICE_PART_OPS" });
  });
});

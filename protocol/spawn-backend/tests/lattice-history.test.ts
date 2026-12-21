import { afterEach, describe, expect, it } from "vitest";
import { LatticeBridgeStore, runLatticeCommand } from "../src/lattice-bridge";
import { LATTICE_MAX_CHECKPOINTS, latticeMakerId, latticeMakerTag } from "../src/lattice-history";
import { hash } from "../src/common";
import { TestSql } from "./sql";

const dbs: TestSql[] = [];
afterEach(() => {
  for (const sql of dbs.splice(0)) sql.db.close();
});
const setup = () => {
  const sql = new TestSql();
  dbs.push(sql);
  return { sql, s: new LatticeBridgeStore(sql) };
};
const owner = { owner_key: "owner_a:project_a", owner_agent: "agent_abc" };
const desk = ["desk", -3, 0, -2, 2.4, 1, 0.92, 90, "#996633", 2];
const sofa = ["sofa", 2, 0, -1, 2, 0.8, 0.9, 0, "#334455", 0];
const lamp = ["lamp", 0, 0, -4, 0.4, 1.6, 0.4, 0, "#ffcc88", 7];
const show = (s: LatticeBridgeStore, room = "room_one") => s.showRoom({ room_id: room, slug: room.replace("room_", ""), model: "R02", ...owner });
const build = (s: LatticeBridgeStore, parts: unknown[], extra: Record<string, unknown> = {}, room = "room_one") =>
  s.putInterior({ room_id: room, owner_key: owner.owner_key, expected_rev: s.interior(room)!.interior_rev, parts, ...extra });

describe("maker ids", () => {
  it("hash the SPAWN account, never a wallet, and match the site's spawner_ tag", () => {
    const id = latticeMakerId("owner_a:project_a");
    expect(id).toMatch(/^maker_[0-9a-f]{24}$/);
    expect(latticeMakerId("owner_a:project_b")).not.toBe(id);
    // Same input and domain as latticeSpawnerTag in src/features/backrooms/LatticeWorld.tsx.
    expect(latticeMakerTag("owner_a:project_a")).toBe("spawner_" + hash("spawn.lattice.visitor-tag.v1\u0000owner_a\u0000project_a").slice(7, 11));
  });
});

describe("Lattice room history", () => {
  it("leaves a room with no history exactly as it was, and serves the owner as maker of every part", () => {
    const { sql, s } = setup();
    show(s);
    // A row as an older deploy left it: no revision rows at all.
    sql.exec("UPDATE lattice_rooms SET parts_json=?,interior_rev=14 WHERE room_id='room_one'", JSON.stringify([desk, sofa]));
    const before = s.interior("room_one")!;
    expect(before.interior_rev).toBe(14);
    expect(JSON.parse(before.part_ids_json!)).toEqual(["p1", "p2"]);
    const makers = JSON.parse(before.makers_json!);
    expect(makers.makers).toEqual([[latticeMakerId(owner.owner_key), latticeMakerTag(owner.owner_key)]]);
    expect(makers.parts).toEqual([0, 0]);
    // Reading the feed wrote nothing.
    expect([...sql.exec<{ n: number }>("SELECT count(*) AS n FROM lattice_room_revisions")][0].n).toBe(0);
    // Reading history adds one system baseline and still changes nothing public.
    const community = s.community();
    const history = s.roomHistory("room_one", owner.owner_key);
    expect(history.revisions).toHaveLength(1);
    expect(history.revisions[0]).toMatchObject({ kind: "published", interior_rev: 14, author_kind: "system", part_count: 2 });
    expect(s.interior("room_one")!.interior_rev).toBe(14);
    expect(s.community()).toEqual(community);
  });

  it("keeps an immutable revision per build with parent, author and summary", () => {
    const { s } = setup();
    show(s);
    build(s, [desk], { author: { kind: "agent", id: "agent_0123456789abcdef01234567" }, summary: "Desk first https://x.example" });
    build(s, [desk, sofa]);
    const h = s.roomHistory("room_one", owner.owner_key);
    expect(h.interior_rev).toBe(3);
    expect(h.revisions.map((r) => [r.interior_rev, r.parent_rev, r.author_kind, r.part_count])).toEqual([
      [3, 2, "person", 2],
      [2, 1, "agent", 1],
      [1, null, "system", 0],
    ]);
    expect(h.revisions[1].summary).toBe("Desk first");
    const old = s.roomRevision("room_one", owner.owner_key, h.revisions[1].revision_id);
    expect(JSON.parse(old.interior.parts_json)).toEqual([desk]);
    expect(old.interior.interior_rev).toBe(2);
  });

  it("carries part ids and makers across whole-room builds", () => {
    const { s } = setup();
    show(s);
    build(s, [desk, sofa]);
    expect(JSON.parse(s.interior("room_one")!.part_ids_json!)).toEqual(["p1", "p2"]);
    // Sofa moved, desk unchanged, lamp new: desk keeps p1, the moved sofa and the lamp get new ids.
    build(s, [lamp, desk, [...sofa.slice(0, 1), 3, ...sofa.slice(2)]]);
    expect(JSON.parse(s.interior("room_one")!.part_ids_json!)).toEqual(["p3", "p1", "p4"]);
    // A removed id is never reused.
    build(s, [desk]);
    build(s, [desk, sofa]);
    expect(JSON.parse(s.interior("room_one")!.part_ids_json!)).toEqual(["p1", "p5"]);
  });

  it("rolls back to an earlier revision as a new revision, with the old ids and makers", () => {
    const { s } = setup();
    show(s);
    build(s, [desk, sofa], { lights: [["point", 0, 3, 0, "#ffffff", 2, 6, 0]] });
    const good = s.roomHistory("room_one", owner.owner_key).revisions[0].revision_id;
    build(s, [lamp], { lights: [] });
    expect(() => s.rollback({ room_id: "room_one", owner_key: owner.owner_key, expected_rev: 2, revision_id: good })).toThrow(
      expect.objectContaining({ code: "LATTICE_INTERIOR_STALE" }),
    );
    const restored = s.rollback({ room_id: "room_one", owner_key: owner.owner_key, expected_rev: 3, revision_id: good });
    expect(restored.interior_rev).toBe(4);
    expect(JSON.parse(restored.parts_json)).toEqual([desk, sofa]);
    expect(JSON.parse(restored.lights_json)).toHaveLength(1);
    expect(JSON.parse(restored.part_ids_json!)).toEqual(["p1", "p2"]);
    const top = s.roomHistory("room_one", owner.owner_key).revisions[0];
    expect(top).toMatchObject({ interior_rev: 4, parent_rev: 3, restored_from: good, summary: `Restored revision ${good}` });
    // New parts after a rollback never reuse an id that the rolled-back revision handed out.
    build(s, [desk, sofa, lamp]);
    expect(JSON.parse(s.interior("room_one")!.part_ids_json!)).toEqual(["p1", "p2", "p4"]);
    expect(() => s.rollback({ room_id: "room_one", owner_key: "owner_b:project_b", expected_rev: 5, revision_id: good })).toThrow(
      expect.objectContaining({ code: "LATTICE_ROOM_NOT_OWNED" }),
    );
  });

  it("saves a draft without touching the public room, then publishes it or reports it stale", () => {
    const { s } = setup();
    show(s);
    build(s, [desk]);
    const seq = s.community().seq;
    const saved = s.saveDraft({ room_id: "room_one", owner_key: owner.owner_key, parts: [desk, lamp], summary: "Add a lamp" });
    expect(saved.draft).toMatchObject({ base_rev: 2, stale: false });
    expect(JSON.parse(saved.preview.parts_json)).toEqual([desk, lamp]);
    expect(s.interior("room_one")!.interior_rev).toBe(2);
    expect(JSON.parse(s.interior("room_one")!.parts_json)).toEqual([desk]);
    expect(s.community().seq).toBe(seq);
    // An invalid draft is refused like a build.
    expect(() => s.saveDraft({ room_id: "room_one", owner_key: owner.owner_key, parts: [["nope"]] })).toThrow("Invalid Lattice interior");
    const live = s.publishDraft({ room_id: "room_one", owner_key: owner.owner_key, expected_rev: 2 });
    expect(live.interior_rev).toBe(3);
    expect(JSON.parse(live.parts_json)).toEqual([desk, lamp]);
    expect(s.roomHistory("room_one", owner.owner_key).draft).toBeNull();
    // A draft made before another build is stale.
    s.saveDraft({ room_id: "room_one", owner_key: owner.owner_key, parts: [sofa] });
    build(s, [desk]);
    expect(s.roomHistory("room_one", owner.owner_key).draft).toMatchObject({ stale: true });
    expect(() => s.publishDraft({ room_id: "room_one", owner_key: owner.owner_key, expected_rev: 4 })).toThrow(
      expect.objectContaining({ code: "LATTICE_DRAFT_STALE" }),
    );
    expect(s.discardDraft("room_one", owner.owner_key).draft).toBeNull();
    expect(() => s.publishDraft({ room_id: "room_one", owner_key: owner.owner_key, expected_rev: 4 })).toThrow(
      expect.objectContaining({ code: "LATTICE_DRAFT_NOT_FOUND" }),
    );
  });

  it("holds ten checkpoints and never prunes them", () => {
    const sql = new TestSql();
    dbs.push(sql);
    const s = new LatticeBridgeStore(sql, { revisions_kept: 12 });
    show(s);
    for (let i = 0; i < LATTICE_MAX_CHECKPOINTS; i++) {
      build(s, [[...desk.slice(0, 1), -3 + i * 0.1, ...desk.slice(2)]]);
      s.checkpoint({ room_id: "room_one", owner_key: owner.owner_key, label: "Step " + i });
    }
    expect(() => s.checkpoint({ room_id: "room_one", owner_key: owner.owner_key })).not.toThrow(); // re-pinning the live one just relabels
    build(s, [sofa]);
    expect(() => s.checkpoint({ room_id: "room_one", owner_key: owner.owner_key })).toThrow(
      expect.objectContaining({ code: "LATTICE_CHECKPOINTS_FULL" }),
    );
    const first = s.history.checkpoints("room_one")[0];
    s.checkpoint({ room_id: "room_one", owner_key: owner.owner_key, revision_id: first.revision_id, remove: true });
    s.checkpoint({ room_id: "room_one", owner_key: owner.owner_key, label: "Sofa" });
    for (let i = 0; i < 30; i++) build(s, [[...lamp.slice(0, 1), i * 0.1, ...lamp.slice(2)]]);
    const pinned = s.history.checkpoints("room_one");
    expect(pinned).toHaveLength(LATTICE_MAX_CHECKPOINTS);
    for (const c of pinned) expect(s.history.revision("room_one", c.revision_id)).not.toBeNull();
    // Unpinned old revisions were pruned; the first unpinned checkpoint is gone too.
    expect(s.history.revision("room_one", first.revision_id)).toBeNull();
    const total = [...sql.exec<{ n: number }>("SELECT count(*) AS n FROM lattice_room_revisions WHERE room_id='room_one'")][0].n;
    expect(total).toBeLessThanOrEqual(12 + LATTICE_MAX_CHECKPOINTS);
  });
});

describe("history commands", () => {
  const actor = { owner_id: "owner_a", project_id: "project_a", agent_id: "agent_0123456789abcdef01234567", room_ids: ["room_one"], home_room_id: "room_one" };
  const listed = async () => ({ owner_id: "owner_a", project_id: "project_a", name: "One" });

  it("records the agent as author and refuses rooms the connection does not hold", async () => {
    const { s } = setup();
    await runLatticeCommand(s, "show", { room_id: "room_one", shown: true }, actor, listed);
    await runLatticeCommand(s, "build", { room_id: "room_one", expected_rev: 1, parts: [desk], summary: "Desk" }, actor, listed);
    const h = (await runLatticeCommand(s, "history", { room_id: "room_one" }, actor, listed)) as ReturnType<LatticeBridgeStore["roomHistory"]>;
    expect(h.revisions[0]).toMatchObject({ author_kind: "agent", author_id: actor.agent_id, summary: "Desk" });
    await runLatticeCommand(s, "draft", { room_id: "room_one", action: "save", parts: [desk, sofa] }, actor, listed);
    const live = (await runLatticeCommand(s, "draft", { room_id: "room_one", action: "publish", expected_rev: 2 }, actor, listed)) as { interior_rev: number };
    expect(live.interior_rev).toBe(3);
    await runLatticeCommand(s, "checkpoint", { room_id: "room_one", label: "Two parts" }, actor, listed);
    const back = (await runLatticeCommand(s, "rollback", { room_id: "room_one", expected_rev: 3, revision_id: h.revisions[0].revision_id }, actor, listed)) as { parts_json: string };
    expect(JSON.parse(back.parts_json)).toEqual([desk]);
    await expect(runLatticeCommand(s, "history", { room_id: "room_two" }, actor, listed)).rejects.toMatchObject({ code: "LATTICE_ROOM_NOT_HELD" });
  });
});

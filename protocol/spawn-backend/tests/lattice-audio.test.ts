import { describe, expect, it } from "vitest";
import {
  findLatticeAudioTrack,
  LATTICE_AUDIO_CATALOG,
  LATTICE_AUDIO_DEFAULT_VOLUME,
  latticeAudioCatalog,
  validateLatticeAudio,
} from "../src/lattice-audio";
import { LatticeBridgeStore } from "../src/lattice-bridge";
import { latticeCommandSchemas } from "../src/external-work/lattice-commands";
import { TestSql } from "./sql";

const owner = { owner_key: "owner_a:project_a", owner_agent: "agent_a" };
const ROOM = "room_music_demo";
const desk = ["desk", -3, 0, -2, 2.4, 1, 0.92, 90, "#996633", 2];

function shown() {
  const s = new LatticeBridgeStore(new TestSql());
  s.showRoom({ room_id: ROOM, slug: "music-demo", model: "R02", ...owner });
  return s;
}

const code = (fn: () => unknown) => {
  try { fn(); } catch (error) { return (error as { code?: string }).code; }
  return "no error";
};

describe("Lattice reversible audio slot", () => {
  it("lists pre-cleared pilot tracks and looks them up by id", () => {
    const feed = latticeAudioCatalog();
    expect(feed.version).toBe("spawn.bridge.audio_catalog.v1");
    expect(feed.count).toBe(LATTICE_AUDIO_CATALOG.length);
    expect(findLatticeAudioTrack("ft17_soft_tape_v1")).toMatchObject({ maker: "027 FOURTRACK-17", key: "D", loop: true });
    expect(findLatticeAudioTrack("ft17_mech_pulse_v1")).toMatchObject({ maker: "027 FOURTRACK-17", key: "D", loop: true });
    expect(findLatticeAudioTrack("unknown_track")).toBeUndefined();
  });

  it("installs Cut A, swaps to Cut B with previous_track_id, preserves on omit, and rolls back on null", () => {
    const s = shown();
    expect(s.interior(ROOM)!.audio_json).toBe("null");
    const seq0 = s.community().seq;

    const r2 = s.putInterior({
      room_id: ROOM,
      owner_key: owner.owner_key,
      expected_rev: 1,
      parts: [desk],
      audio: { track_id: "ft17_soft_tape_v1", volume: 0.65, job_ref: "job_ft17_01" },
    });
    expect(r2.interior_rev).toBe(2);
    expect(s.community().seq).toBe(seq0 + 1);
    expect(JSON.parse(r2.audio_json)).toEqual({
      track_id: "ft17_soft_tape_v1",
      title: "Soft Tape Loop (Cut A)",
      maker: "027 FOURTRACK-17",
      credit: "027 FOURTRACK-17",
      volume: 0.65,
      job_ref: "job_ft17_01",
      previous_track_id: null,
      installed_rev: 2,
    });

    // Omitting audio on a later build keeps the installed track untouched.
    const r3 = s.putInterior({
      room_id: ROOM,
      owner_key: owner.owner_key,
      expected_rev: 2,
      parts: [desk],
      tint: 2,
    });
    expect(JSON.parse(r3.audio_json)).toEqual(JSON.parse(r2.audio_json));

    // Swapping to Cut B records previous_track_id and advances installed_rev.
    const r4 = s.putInterior({
      room_id: ROOM,
      owner_key: owner.owner_key,
      expected_rev: 3,
      parts: [desk],
      audio: { track_id: "ft17_mech_pulse_v1", credit: "FOURTRACK-17 arr." },
    });
    expect(JSON.parse(r4.audio_json)).toEqual({
      track_id: "ft17_mech_pulse_v1",
      title: "Mechanical Pulse (Cut B)",
      maker: "027 FOURTRACK-17",
      credit: "FOURTRACK-17 arr.",
      volume: LATTICE_AUDIO_DEFAULT_VOLUME,
      job_ref: null,
      previous_track_id: "ft17_soft_tape_v1",
      installed_rev: 4,
    });

    // Passing null clears the slot back to silence and bumps revision.
    const r5 = s.putInterior({
      room_id: ROOM,
      owner_key: owner.owner_key,
      expected_rev: 4,
      parts: [desk],
      audio: null,
    });
    expect(r5.interior_rev).toBe(5);
    expect(r5.audio_json).toBe("null");
  });

  it("rejects unknown tracks, out-of-range volume, URLs/handles in credit, unknown fields, and bad job_ref", () => {
    expect(code(() => validateLatticeAudio({ track_id: "https://evil.example/a.mp3" }, null, 2))).toBe("INVALID_LATTICE_AUDIO");
    expect(code(() => validateLatticeAudio({ track_id: "ft17_soft_tape_v1", volume: 1.5 }, null, 2))).toBe("INVALID_LATTICE_AUDIO");
    expect(code(() => validateLatticeAudio({ track_id: "ft17_soft_tape_v1", volume: -0.1 }, null, 2))).toBe("INVALID_LATTICE_AUDIO");
    expect(code(() => validateLatticeAudio({ track_id: "ft17_soft_tape_v1", credit: "by https://spam.test" }, null, 2))).toBe("INVALID_LATTICE_AUDIO");
    expect(code(() => validateLatticeAudio({ track_id: "ft17_soft_tape_v1", credit: "by @handle" }, null, 2))).toBe("INVALID_LATTICE_AUDIO");
    expect(code(() => validateLatticeAudio({ track_id: "ft17_soft_tape_v1", job_ref: "bad ref!!" }, null, 2))).toBe("INVALID_LATTICE_AUDIO");
    expect(code(() => validateLatticeAudio({ track_id: "ft17_soft_tape_v1", extra: true }, null, 2))).toBe("INVALID_LATTICE_AUDIO");
    expect(code(() => validateLatticeAudio("ft17_soft_tape_v1", null, 2))).toBe("INVALID_LATTICE_AUDIO");

    // Zod schema accepts valid object, null, and omitted.
    expect(latticeCommandSchemas.build.parse({ room_id: ROOM, expected_rev: 1, parts: [], audio: { track_id: "ft17_soft_tape_v1" } }).audio).toEqual({
      track_id: "ft17_soft_tape_v1",
    });
    expect(latticeCommandSchemas.build.parse({ room_id: ROOM, expected_rev: 1, parts: [], audio: null }).audio).toBeNull();
  });

  it("migrates older lattice_rooms tables lacking audio_json without losing data", () => {
    const sql = new TestSql();
    sql.exec(
      "CREATE TABLE lattice_rooms(room_id TEXT PRIMARY KEY,slug TEXT NOT NULL,slot INTEGER NOT NULL UNIQUE,model TEXT NOT NULL,tint INTEGER NOT NULL,guide INTEGER NOT NULL,bays_csv TEXT NOT NULL,parts_json TEXT NOT NULL,interior_rev INTEGER NOT NULL,owner_agent TEXT NOT NULL,owner_key TEXT NOT NULL,updated_at TEXT NOT NULL,live INTEGER NOT NULL DEFAULT 1,assets_json TEXT NOT NULL DEFAULT '[]',room_assets_json TEXT NOT NULL DEFAULT '[]',lights_json TEXT NOT NULL DEFAULT '[]')",
    );
    sql.exec(
      "INSERT INTO lattice_rooms VALUES(?,?,1,'R02',0,0,'0,0,0,0,0,0,0,0','[]',3,'agent_a',?,'2026-12-20T00:00:00Z',1,'[]','[]','[]')",
      ROOM, "music-demo", owner.owner_key,
    );
    const s = new LatticeBridgeStore(sql);
    expect(s.interior(ROOM)).toMatchObject({ interior_rev: 3, audio_json: "null" });
    new LatticeBridgeStore(sql); // idempotent reopen
    const next = s.putInterior({ room_id: ROOM, owner_key: owner.owner_key, expected_rev: 3, parts: [], audio: { track_id: "ft17_soft_tape_v1" } });
    expect(JSON.parse(next.audio_json).track_id).toBe("ft17_soft_tape_v1");
  });
});

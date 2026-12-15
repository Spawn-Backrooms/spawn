import { afterEach, describe, expect, it } from "vitest";
import catalogue from "../../../catalogue/backroom-manifests.v1.json";
import { parseBackroomCatalogue } from "../../src/core/platform-room-seed-manifest";
import {
  deliveryManifest,
  publishedCustodian,
} from "../../src/core/room-custodian";
import { TestSql } from "../sql";

const seller = { owner_id: "fixture_seller", project_id: "fixture_seller_project" };
const principal = { ...seller, wallet_public_key: "fixture_wallet" };
const manifest = parseBackroomCatalogue(catalogue).manifests.find(
  (m) => m.room_id === "INDEX-09",
)!;
const room = {
  room_id: "room_fixture_custodian",
  ...seller,
  kind: manifest.archetype,
  visibility: "public",
  name: manifest.room_id,
};

const databases: TestSql[] = [];
afterEach(() => databases.splice(0).forEach((sql) => sql.db.close()));

function fixture(body: string) {
  const sql = new TestSql();
  databases.push(sql);
  sql.exec(
    "CREATE TABLE room_workspaces(room_id TEXT PRIMARY KEY,owner TEXT,project TEXT,body TEXT)",
  );
  sql.exec(
    "INSERT INTO room_workspaces VALUES(?,?,?,?)",
    room.room_id,
    seller.owner_id,
    seller.project_id,
    body,
  );
  sql.exec("CREATE TABLE commands(route TEXT,key TEXT,body_hash TEXT,result TEXT)");
  sql.exec(
    "CREATE TABLE platform_room_seed_identities(owner TEXT,project TEXT,room_id TEXT,template_hash TEXT)",
  );
  sql.exec(
    "INSERT INTO platform_room_seed_identities VALUES(?,?,?,?)",
    seller.owner_id,
    seller.project_id,
    room.room_id,
    "sha256:" + manifest.definition_sha256,
  );
  return sql;
}

describe("room custodian: a corrupt retained room body", () => {
  it("still resolves a sound public room", () => {
    const sql = fixture(JSON.stringify(room));
    expect(deliveryManifest(sql, seller, room.room_id)?.manifest_sha256).toBe(
      manifest.manifest_sha256,
    );
    expect(publishedCustodian(sql, principal, room.room_id)).toMatchObject({
      room_id: room.room_id,
      manifest_sha256: manifest.manifest_sha256,
      portfolio: [],
    });
  });

  it("reads a malformed body as no manifest, not a raw parser error", () => {
    const sql = fixture("{not json");
    expect(deliveryManifest(sql, seller, room.room_id)).toBeNull();
    expect(publishedCustodian(sql, principal, room.room_id)).toBeNull();
  });

  it("refuses a body spelling privacy twice, private first and null second", () => {
    // JSON.parse reads the duplicated member last-wins (no privacy), while
    // SQLite json_extract readers of the same body read it first-wins.
    const body =
      JSON.stringify(room).slice(0, -1) +
      ',"privacy":{"mode":"private"},"privacy":null}';
    const sql = fixture(body);
    expect(deliveryManifest(sql, seller, room.room_id)).toBeNull();
    expect(publishedCustodian(sql, principal, room.room_id)).toBeNull();
  });

  it("refuses a body spelling visibility twice, private first and public second", () => {
    const body =
      JSON.stringify(room).slice(0, -1) +
      ',"visibility":"private","visibility":"public"}';
    const sql = fixture(body);
    expect(deliveryManifest(sql, seller, room.room_id, true)).toBeNull();
    expect(publishedCustodian(sql, principal, room.room_id)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { readPublicBackroomDirectory } from "../src/public-backroom-reader";
import { PLATFORM_ROOM_SEED_CONFIGURATION } from "./fixtures/backrooms-public";
import { TestSql } from "./sql";

// A corrupt community-lobby projection row is a directory outage, not a
// caller error: like the published branch, it must surface the retryable
// PUBLIC_BACKROOM_UNAVAILABLE (503) instead of a raw SyntaxError/ZodError.
function directory(sql: TestSql) {
  return {
    sql,
    transaction: (fn: () => unknown) => sql.transaction(fn),
    configuration: PLATFORM_ROOM_SEED_CONFIGURATION,
    readOwned: async () => null,
    readPlatform: async () => [],
  };
}

const agentBody = JSON.stringify({
  agent_id: "agent_1",
  name: "Lobby Agent",
  backstory: "Published to the lobby.",
  version: 1,
  verified_mint_address: null,
  published_at: "2026-12-18T00:00:00.000Z",
});

async function lobby(rows: [string, string, string][]) {
  const sql = new TestSql();
  try {
    sql.exec(
      "CREATE TABLE projections(id TEXT, kind TEXT, body TEXT)",
    );
    for (const row of rows)
      sql.exec("INSERT INTO projections VALUES (?,?,?)", ...row);
    return await readPublicBackroomDirectory(
      { id: "backrooms_main" },
      directory(sql) as never,
    );
  } finally {
    sql.db.close();
  }
}

describe("corrupt community-lobby projection rows", () => {
  it("reports an unparseable lobby body as unavailable", async () => {
    await expect(lobby([["agent_1", "agents", "not-json"]])).rejects.toMatchObject({
      code: "PUBLIC_BACKROOM_UNAVAILABLE",
      status: 503,
    });
  });

  it("reports a schema-invalid lobby body as unavailable", async () => {
    await expect(lobby([["agent_1", "agents", "{}"]])).rejects.toMatchObject({
      code: "PUBLIC_BACKROOM_UNAVAILABLE",
      status: 503,
    });
  });

  it("reports a duplicate lobby agent id as unavailable", async () => {
    await expect(
      lobby([
        ["agent_1", "agents", agentBody],
        ["agent_1", "agents", agentBody],
      ]),
    ).rejects.toMatchObject({
      code: "PUBLIC_BACKROOM_UNAVAILABLE",
      status: 503,
    });
  });

  it("still lists a healthy lobby publication", async () => {
    const view = await lobby([["agent_1", "agents", agentBody]]);
    expect(view?.room.agents).toEqual([
      { agent_id: "agent_1", name: "Lobby Agent", backstory: "Published to the lobby." },
    ]);
    expect(view?.has_more_publications).toBe(false);
  });
});

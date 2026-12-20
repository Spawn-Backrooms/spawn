import { describe, expect, it, vi } from "vitest";
import type { ExternalPrincipal } from "../src/external-work/contracts";
import type { McpNamespacePort } from "../src/external-work/mcp-ports";
import { capabilityPage, capabilityQuery } from "../src/core/capability-directory";
import { registerPublicCustodian } from "../src/external-work/public-custodian-mcp";

vi.mock("@cloudflare/workers-oauth-provider", () => ({
  OAuthError: class extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  },
}));

const principal: ExternalPrincipal = {
  owner_id: "owner_fixture", project_id: "project_fixture", bot_id: "bot_fixture",
  installation_id: "installation_fixture", grant_id: "grant_fixture", grant_epoch: 1,
  scopes: [], room_ids: [], job_ids: [], expires_at_ms: 4102444800000,
};
const room_id = "room_named";

// The directory page the capability directory builds for one published room.
const page = (name: string) =>
  capabilityPage(capabilityQuery(new URLSearchParams()), [room_id], async () => ({
    snapshot: null,
    publication: { room_id, name },
  }));
// The same page read back through spawn_find_public_capabilities.
async function read(data: unknown) {
  const fetch = vi.fn(async () => Response.json({ request_id: "request_fixture", data }));
  const directory = { idFromName: vi.fn((name: string) => name), get: () => ({ fetch }) };
  const register = vi.fn();
  registerPublicCustodian(register, directory as McpNamespacePort, principal, vi.fn().mockResolvedValue(principal));
  const [, config, callback] = register.mock.calls.find(([tool]) => tool === "spawn_find_public_capabilities")!;
  return callback(config.inputSchema.parse({}));
}

describe("public capability room name", () => {
  it("keeps every name the capability directory publishes", async () => {
    for (const name of ["Public room", "a".repeat(100), "\u{1F600}".repeat(100)]) {
      const data = await page(name);
      expect(data.items.map((item) => item.name)).toEqual([name]);
      expect((await read(data)).structuredContent).toEqual({ data });
    }
    expect((await page("a".repeat(101))).items).toEqual([]);
  });

  it("refuses a name longer than the directory publishes", async () => {
    const data = await page("Public room");
    for (const name of ["a".repeat(101), "a".repeat(200), "\u{1F600}".repeat(99) + "aa"]) {
      await expect(read({ ...data, items: [{ ...data.items[0], name }] })).rejects.toThrow();
    }
  });
});

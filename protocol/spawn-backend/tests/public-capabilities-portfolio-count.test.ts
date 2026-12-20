import { describe, expect, it, vi } from "vitest";
import catalogue from "../../catalogue/backroom-manifests.v1.json";
import type { ExternalPrincipal } from "../src/external-work/contracts";
import type { McpNamespacePort } from "../src/external-work/mcp-ports";
import { capabilityPage, capabilityQuery } from "../src/core/capability-directory";
import { parseBackroomCatalogue } from "../src/core/platform-room-seed-manifest";
import { portfolioLimit } from "../src/core/portfolio-ledger";
import { registerPublicCustodian } from "../src/external-work/public-custodian-mcp";
import { fixtureRoomId } from "./fixtures/backrooms-public";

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
const index = parseBackroomCatalogue(catalogue).manifests.find((m) => m.room_id === "INDEX-09")!;
const room_id = fixtureRoomId(index);
const hex = (n: number, seed: string) => (seed + n.toString(16)).padStart(64, "0");
// One verified portfolio entry, distinct per n.
const entry = (n: number) => ({
  room_id,
  manifest_sha256: index.manifest_sha256,
  service_id: index.services[0].service_id,
  modality: index.archetype,
  specialist_contribution_id: "artifact_" + "a".repeat(32),
  final_integrated_artifact_id: "artifact_" + "b".repeat(32),
  artifact_digest_sha256: hex(n, "c"),
  verification_predicate_passed: true as const,
  verification_receipt_sha256: hex(n, "d"),
  acceptance_receipt_sha256: hex(n, "e"),
  settlement_receipt_sha256: hex(n, "f"),
  customer_grant_sha256: hex(n, "1"),
  seller_grant_sha256: hex(n, "2"),
  entry_sha256: hex(n, "3"),
});
// The directory page the capability directory builds for one room whose
// Custodian snapshot lists `count` verified entries.
const page = (count: number) =>
  capabilityPage(capabilityQuery(new URLSearchParams()), [room_id], async () => ({
    snapshot: {
      room_id,
      manifest_sha256: index.manifest_sha256,
      portfolio: Array.from({ length: count }, (_, n) => entry(n)),
    },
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

describe("public capability verified portfolio count", () => {
  it("keeps every count the capability directory publishes", async () => {
    for (const count of [0, 1, portfolioLimit]) {
      const data = await page(count);
      expect(data.items.map((item) => item.verified_portfolio_count)).toEqual([count]);
      expect((await read(data)).structuredContent).toEqual({ data });
    }
    await expect(page(portfolioLimit + 1)).rejects.toThrow("CUSTODIAN_UNAVAILABLE");
  });

  it("refuses a count above the Custodian portfolio limit", async () => {
    const data = await page(1);
    for (const count of [portfolioLimit + 1, 1000]) {
      await expect(
        read({ ...data, items: [{ ...data.items[0], verified_portfolio_count: count }] }),
      ).rejects.toThrow();
    }
  });
});

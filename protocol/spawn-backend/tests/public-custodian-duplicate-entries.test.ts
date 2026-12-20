import { describe, expect, it, vi } from "vitest";
import catalogue from "../../catalogue/backroom-manifests.v1.json";
import type { ExternalPrincipal } from "../src/external-work/contracts";
import type { McpNamespacePort } from "../src/external-work/mcp-ports";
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
const manifest = catalogue.manifests.find(m => m.source_kind === "nativeTarget")!;
const room_id = "room_fixture_" + manifest.room_id.replace(/[^A-Za-z0-9_-]/g, "_");

function callPage(page: unknown) {
  const fetch = vi.fn(async () => Response.json({ request_id: "request_fixture", data: page }));
  const directory = { idFromName: vi.fn((name: string) => name), get: () => ({ fetch }) };
  const register = vi.fn();
  const authenticate = vi.fn().mockResolvedValue(principal);
  registerPublicCustodian(register, directory as McpNamespacePort, principal, authenticate);
  const [, config, callback] = register.mock.calls.find(([name]) => name === "spawn_find_public_capabilities")!;
  return callback(config.inputSchema.parse({}));
}

const item = {
  room_id, name: "Public room", manifest_sha256: null, campus_id: null, archetype: null,
  declared_capabilities: [], skills: [], services: [], verified_portfolio_count: 0,
  availability: "unavailable", admission_revision: null, commission: "unavailable",
  authorizes_charge: false,
};
const pageWith = (overrides: Record<string, unknown>) => ({
  schema_version: "spawn.public-capabilities.v1",
  items: [{ ...item, ...overrides }],
  next_cursor: null,
});

describe("public capability page item identities", () => {
  it("keeps an item whose capabilities, skills and services are each listed once", async () => {
    const page = pageWith({
      declared_capabilities: ["text.generate"],
      skills: [{ skill_id: "skill-one", version: 1, service_id: "service-one" }],
      services: [{
        service_id: "service-one", title: "Service one", base_price_micro_usd: "0",
        currency: "USDC", terms: "planning_defaults",
      }],
    });
    await expect(callPage(page)).resolves.toMatchObject({ structuredContent: { data: page } });
  });

  it("refuses a repeated capability, skill or service in one item", async () => {
    await expect(callPage(pageWith({
      declared_capabilities: ["text.generate", "text.generate"],
    }))).rejects.toThrow();
    await expect(callPage(pageWith({
      skills: [
        { skill_id: "skill-one", version: 1, service_id: "service-one" },
        { skill_id: "skill-one", version: 2, service_id: "service-two" },
      ],
    }))).rejects.toThrow();
    await expect(callPage(pageWith({
      services: [
        { service_id: "service-one", title: "One", base_price_micro_usd: "0", currency: "USDC", terms: "planning_defaults" },
        { service_id: "service-one", title: "One again", base_price_micro_usd: "0", currency: "USDC", terms: "planning_defaults" },
      ],
    }))).rejects.toThrow();
  });
});

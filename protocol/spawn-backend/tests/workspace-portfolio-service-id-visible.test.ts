import { describe, expect, it, vi } from "vitest";
import { workspacePortfolio } from "../src/core/workspace-portfolio";

const host = {
  sql: { exec: vi.fn(() => []) },
  transaction: (fn: () => unknown) => fn(),
  isSellerWorkspace: () => true,
  authorize: vi.fn(),
  source: vi.fn(),
  enabled: true,
} as never;
const check = (service_id: string) => ({
  action: "check",
  seller: { owner_id: "owner_fixture", project_id: "project_fixture" },
  room_id: "room_fixture",
  manifest_sha256: "a".repeat(64),
  service_id,
});

describe("workspace portfolio check service_id", () => {
  it("refuses an empty or blank-rendering service_id at the command boundary", async () => {
    for (const blank of ["", "\uE000", "\uFFFE", "\u0301", "  "])
      await expect(workspacePortfolio(check(blank), host)).rejects.toThrow();
  });

  it("lets a visible service_id through to the service lookup", async () => {
    // No manifest exists in the stub host, so a visible id reaches the
    // PORTFOLIO_SERVICE_MISMATCH refusal instead of a schema error.
    await expect(workspacePortfolio(check("research"), host))
      .rejects.toMatchObject({ code: "PORTFOLIO_SERVICE_MISMATCH" });
  });
});

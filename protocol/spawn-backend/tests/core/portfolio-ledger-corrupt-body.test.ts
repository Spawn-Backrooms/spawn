import { afterEach, describe, expect, it } from "vitest";
import { DomainError } from "../../src/common";
import { PortfolioLedger } from "../../src/core/portfolio-ledger";
import { TestSql } from "../sql";

const seller = { owner_id: "fixture_seller", project_id: "fixture_seller_project" };
const customer = { owner_id: "fixture_customer", project_id: "fixture_customer_project" };
const acceptance = "5".repeat(64);

let db: TestSql;
afterEach(() => db.db.close());

function recorded() {
  db = new TestSql();
  const ledger = new PortfolioLedger(db, seller);
  ledger.record({
    customer,
    room_id: "room_fixture_portfolio",
    manifest_sha256: "a".repeat(64),
    service_id: "fixture-service",
    modality: "video",
    specialist_contribution_id: "contribution_" + "1".repeat(32),
    final_integrated_artifact_id: "artifact_" + "2".repeat(32),
    artifact_digest_sha256: "3".repeat(64),
    verification_predicate_passed: true,
    verification_receipt_sha256: "4".repeat(64),
    acceptance_receipt_sha256: acceptance,
    settlement_receipt_sha256: "6".repeat(64),
  });
  return ledger;
}

describe("PortfolioLedger retained body", () => {
  it.each([
    ["not json", "unparsable"],
    [JSON.stringify({ room_id: "room_fixture_portfolio" }), "schema-invalid"],
  ])("refuses a %s retained body as PORTFOLIO_PROOF_INVALID", (body) => {
    const ledger = recorded();
    db.exec("UPDATE portfolio_entries SET body=?", body);
    let thrown: unknown;
    try {
      ledger.ownerCommand(seller, acceptance, { action: "get" }, () => {});
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(DomainError);
    expect((thrown as DomainError).code).toBe("PORTFOLIO_PROOF_INVALID");
    expect((thrown as DomainError).status).toBe(409);
  });
});

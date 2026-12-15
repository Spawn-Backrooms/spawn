import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { hash, type SqlLike } from "../src/common";
import { BullServiceRegistry } from "../src/external-work/bull-services";

function makeRegistry() {
  const db = new DatabaseSync(":memory:");
  const sql: SqlLike = {
    exec<T = Record<string, unknown>>(query: string, ...params: unknown[]) {
      const stmt = db.prepare(query);
      if (stmt.columns().length > 0)
        return stmt.all(...(params as never[])) as T[];
      stmt.run(...(params as never[]));
      return [] as T[];
    },
  };
  const requirements = {
    deliverable_digest: hash("deliverable"),
    criteria_digest: hash("criteria"),
  };
  const registry = new BullServiceRegistry(
    sql,
    (fn) => fn(),
    () => null,
    () => requirements,
    () => 1_800_000_000_000,
  );
  return { db, registry, requirements };
}

const buyer = { owner_id: "buyer-owner", project_id: "buyer-project" };

function hireBody(requirements: unknown, overrides: Record<string, unknown>) {
  return {
    origin_room_id: "origin",
    work_order_id: "order1",
    room_id: "engineering",
    service_id: "service.review",
    service_revision: hash("revision"),
    requirements,
    hire_id: "hire-1",
    buyer_owner: buyer.owner_id,
    buyer_project: buyer.project_id,
    buyer_installation: null,
    seller_project: "seller-project",
    conversation_id: null,
    funded_order_id: null,
    funded_terms_digest: null,
    cancelled: false,
    ...overrides,
  };
}

describe("bull hire stored identity", () => {
  it("refuses a hire body that does not match its row columns", () => {
    const { db, registry, requirements } = makeRegistry();
    try {
      const insert = (body: unknown, workOrder = "order1") =>
        db
          .prepare(
            "INSERT INTO bull_service_hires(id,owner,project,work_order,body) VALUES(?,?,?,?,?)",
          )
          .run(
            "hire-1",
            buyer.owner_id,
            buyer.project_id,
            workOrder,
            JSON.stringify(body),
          );
      const clear = () => db.prepare("DELETE FROM bull_service_hires").run();

      // Body swapped in from another hire / work order / buyer: read()
      // must fail closed instead of returning that hire under this id.
      for (const bad of [
        hireBody(requirements, { hire_id: "hire-2" }),
        hireBody(requirements, { work_order_id: "order2" }),
        hireBody(requirements, { buyer_owner: "other-owner" }),
        hireBody(requirements, { buyer_project: "other-project" }),
      ]) {
        insert(bad);
        expect(() => registry.read(buyer, "hire-1")).toThrow(
          expect.objectContaining({ code: "BULL_HIRE_CORRUPT", status: 500 }),
        );
        clear();
      }

      // The matching body reads back, including after select() frees a
      // cancelled hire's slot by rewriting work_order to cancelled/<id>.
      insert(hireBody(requirements, {}));
      expect(registry.read(buyer, "hire-1").hire_id).toBe("hire-1");
      clear();
      insert(hireBody(requirements, { cancelled: true }), "cancelled/hire-1");
      expect(registry.read(buyer, "hire-1").hire_id).toBe("hire-1");
      clear();

      // The cancelled slot is only written for a cancelled, unfunded hire:
      // a body under cancelled/<id> that is not cancelled (or was funded)
      // must not resurrect the hire whose slot was freed.
      for (const bad of [
        hireBody(requirements, { work_order_id: "order2", cancelled: false }),
        hireBody(requirements, { cancelled: true, funded_order_id: "funded-1" }),
      ]) {
        insert(bad, "cancelled/hire-1");
        expect(() => registry.read(buyer, "hire-1")).toThrow(
          expect.objectContaining({ code: "BULL_HIRE_CORRUPT", status: 500 }),
        );
        clear();
      }
    } finally {
      db.close();
    }
  });
});

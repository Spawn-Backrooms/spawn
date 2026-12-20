import { describe, expect, it } from "vitest";
import { retainedTermsSchema, termsSchema } from "../src/commissioning/contracts";

const HASH = `sha256:${"a".repeat(64)}`;
const baseTerms = {
  schema_version: "work_order.v1" as const,
  order_id: "order_1",
  root_objective_id: "obj_1",
  parent_order_id: null,
  requester_room_id: "room_req",
  submitting_role_id: "role_1",
  recipient_service_id: "svc_1",
  service_card_hash: HASH,
  capability: "research_v1",
  brief: "Analyze dataset A.",
  inputs: [],
  deliverables: [{ name: "report", schema: "md_v1", required: true }],
  acceptance_tests: ["includes methodology"],
  allowed_tools: ["read_input"],
  model_route_ids: ["route_1"],
  allowed_child_service_ids: [],
  dependency_plan_hash: HASH,
  execution_policy_hash: HASH,
  limits: {
    max_micro_usd: "1000",
    max_turns: 10,
    max_tool_calls: 20,
    max_depth: 2,
    max_revisions: 2,
    max_output_bytes: 65536,
    max_input_tokens: 10000,
    max_output_tokens: 4000,
    max_media_duration_ms: 0,
    max_storage_bytes: 65536,
    max_concurrent_effects: 1,
  },
  payer: "recipient" as const,
  reservation_scope: "order_lifetime" as const,
  settlement_rule: "verified_usage" as const,
  payer_policy_hash: HASH,
  export_policy_hash: HASH,
  retention_policy_hash: HASH,
  cancellation_terms_hash: HASH,
  permitted_subprocessor_ids: [],
  partial_delivery_allowed: false,
  independent_review_required: false,
  deadline_at: 1_800_000_000_000,
};


describe("acceptance test duplicate key lone combining marks", () => {
  it("rejects duplicates differing only by lone marks at an edge or beside whitespace", () => {
    for (const acceptance_tests of [
      ["includes methodology", "\u0301includes methodology"],
      ["includes methodology", "includes \u0301methodology"],
      ["includes methodology", "includes methodology \u20d0"],
      ["includes methodology", " \u0301\u20d0 includes methodology"],
    ]) {
      const result = termsSchema.safeParse({ ...baseTerms, acceptance_tests });
      expect(result.success, JSON.stringify(acceptance_tests)).toBe(false);
      if (!result.success)
        expect(result.error.issues.some(i=>i.message==="Duplicate acceptance test"&&i.path.join(".")==="acceptance_tests")).toBe(true);
    }
  });
  it("keeps marks on a visible base and retained terms distinct", () => {
    expect(termsSchema.safeParse({...baseTerms,acceptance_tests:["cafe check","cafe\u0301 check"]}).success).toBe(true);
    expect(termsSchema.safeParse({...baseTerms,acceptance_tests:["includes methodology","includes methodology\u0301"]}).success).toBe(true);
    expect(retainedTermsSchema.safeParse({...baseTerms,acceptance_tests:["includes methodology","\u0301includes methodology"]}).success).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import {
  retainedTermsSchema,
  termsSchema,
} from "../src/commissioning/contracts";

const HASH = `sha256:${"a".repeat(64)}`;

function makeTerms() {
  return {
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
}

describe("commissioning terms input-token limit", () => {
  it("refuses new terms whose model route gets no input tokens", () => {
    const base = makeTerms();
    expect(
      termsSchema.safeParse({
        ...base,
        limits: { ...base.limits, max_input_tokens: 0 },
      }).success,
    ).toBe(false);
  });

  it("accepts new terms with a positive input-token budget", () => {
    const base = makeTerms();
    expect(
      termsSchema.safeParse({
        ...base,
        limits: { ...base.limits, max_input_tokens: 1 },
      }).success,
    ).toBe(true);
  });

  it("keeps retained terms with a zero budget readable", () => {
    const base = makeTerms();
    expect(
      retainedTermsSchema.safeParse({
        ...base,
        limits: { ...base.limits, max_input_tokens: 0 },
      }).success,
    ).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { hash } from "../src/common";
import {
  createServiceCard,
  validateCandidateManifest,
  validateCommissionTerms,
} from "../src/commissioning/protocol";

const h = (c: string) => "sha256:" + c.repeat(64);
const now = 1_000_000;
const offer = {
  offer_id: "offer_1",
  offer_version: 2,
  agent_id: "agent_contact",
  agent_version: 3,
  enabled: true,
  accepted_input_schema: "brief_v1",
  max_request_bytes: 4096,
  max_run_micro_usd: "500000",
} as never;
const capability = {
  name: "research.cited_findings",
  available: true,
  reason: null,
} as never;
const publication = {
  service_id: "svc_1",
  version: 1,
  room_id: "room_a",
  name: "Cited research",
  description: "Findings from supplied sources only.",
  contact_public_agent_id: "agent_contact",
  capability: "research.cited_findings",
  output_schemas: ["markdown_v1"],
  cancellation_terms_hash: h("c"),
};
const card = () => createServiceCard(publication, offer, capability);

function terms(partialDeliveryAllowed: boolean) {
  return validateCommissionTerms(
    {
      schema_version: "work_order.v1",
      order_id: "order_1",
      root_objective_id: "objective_1",
      parent_order_id: null,
      requester_room_id: "room_b",
      submitting_role_id: "role_1",
      recipient_service_id: "svc_1",
      service_card_hash: hash(card()),
      capability: "research.cited_findings",
      brief: "Summarize the supplied sources.",
      inputs: [],
      deliverables: [
        { name: "report", schema: "markdown_v1", required: true },
        { name: "appendix", schema: "markdown_v1", required: false },
      ],
      acceptance_tests: ["Every claim cites a supplied source."],
      allowed_tools: [],
      model_route_ids: ["route_1"],
      allowed_child_service_ids: [],
      dependency_plan_hash: h("d"),
      execution_policy_hash: h("e"),
      limits: {
        max_micro_usd: "400000",
        max_turns: 4,
        max_tool_calls: 0,
        max_depth: 0,
        max_revisions: 1,
        max_output_bytes: 65536,
        max_input_tokens: 10000,
        max_output_tokens: 4000,
        max_media_duration_ms: 0,
        max_storage_bytes: 0,
        max_concurrent_effects: 1,
      },
      payer: "recipient",
      reservation_scope: "order_lifetime",
      settlement_rule: "verified_usage",
      payer_policy_hash: h("1"),
      export_policy_hash: h("2"),
      retention_policy_hash: h("3"),
      cancellation_terms_hash: h("c"),
      permitted_subprocessor_ids: [],
      partial_delivery_allowed: partialDeliveryAllowed,
      independent_review_required: true,
      deadline_at: now + 3_600_000,
    },
    card(),
    now,
  );
}

const item = (name: string, artifact: string) => ({
  deliverable_name: name,
  schema: "markdown_v1",
  artifact_id: artifact,
  artifact_revision: 1,
  content_hash: h("1"),
  byte_length: 128,
  mime_type: "text/markdown",
  license_hash: h("2"),
  provenance_hash: h("3"),
});

function manifest(checked: ReturnType<typeof terms>, names: string[]) {
  return {
    schema_version: "commission_manifest.v1" as const,
    order_id: checked.order_id,
    terms_hash: hash(checked),
    attempt_id: "attempt_1",
    executor_agent_id: "agent_exec",
    executor_agent_version: 1,
    items: names.map((name, index) => item(name, `art_${index + 1}`)),
    checks: [
      {
        acceptance_test: "Every claim cites a supplied source.",
        passed: true,
        evidence_hash: h("4"),
      },
    ],
  };
}

describe("candidate manifest partial delivery", () => {
  it("refuses a manifest missing an optional deliverable when partial delivery is not allowed", () => {
    const checked = terms(false);
    expect(() =>
      validateCandidateManifest(manifest(checked, ["report"]), checked),
    ).toThrow("DELIVERABLE_MISSING");
  });

  it("accepts the same manifest when partial delivery is allowed", () => {
    const checked = terms(true);
    expect(
      validateCandidateManifest(manifest(checked, ["report"]), checked).items,
    ).toHaveLength(1);
  });

  it("accepts a complete manifest when partial delivery is not allowed", () => {
    const checked = terms(false);
    expect(
      validateCandidateManifest(
        manifest(checked, ["report", "appendix"]),
        checked,
      ).items,
    ).toHaveLength(2);
  });
});

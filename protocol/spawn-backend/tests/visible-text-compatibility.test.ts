import { expect, it } from "vitest";
import { memory, message } from "../../src/api/schemas";
import { workflowTagKey } from "../../src/api/contentWorkflowSchemas";
import { memeLookCatalogue } from "../../src/api/memeLookSchemas";
import { config } from "../../src/api/roomSchemas";
import { termsSchema } from "../src/commissioning/contracts";
import { hasVisibleLabel, hasVisibleText } from "../../src/api/visibleText";
import { providerDisplaySchema } from "../../src/features/models/providerDisplaySchema";

const display = {
  model_selection_id: "vendor/model", name: "Model", output_modalities: ["text"],
  input_usd_per_million_tokens: "1", output_usd_per_million_tokens: "2",
  token_price_status: "known", has_conditional_pricing: false,
  additional_price_dimensions: [], additional_prices: [],
};

it("preserves visible multilingual prose, decomposed marks, spacing marks and emoji", () => {
  const texts = [
    "Cafe\u0301", "क्षमा", "می\u200cروم", "ภาษาไทย\u200bต่อไป",
    "\u093e", "👩‍👩‍👧‍👦", "🏳️‍🌈", "line one\nline two",
    "\u{1f3f4}\u{e0067}\u{e0062}\u{e0077}\u{e006c}\u{e0073}\u{e007f}",
  ];
  for (const text of texts) {
    expect(message.parse({ message_id: "m1", role: "user", text }).text).toBe(text);
    expect(providerDisplaySchema.parse({ ...display, model_selection_id: text }).model_selection_id).toBe(text);
  }
});

it("treats mixed invisible fillers and unattached marks as one label check", () => {
  for (const text of ["\u0301\u200d", "\u2800\u0301", "\u0085\u20dd", "\uFFF9\u0301"]) {
    expect(providerDisplaySchema.safeParse({ ...display, model_selection_id: text }).success).toBe(false);
  }
});

it("text of only unassigned code points is not visible", () => {
  // Reserved holes across blocks, a tag gap and noncharacters are all
  // \p{Cn}: no glyph of their own, so alone they render as nothing.
  const holes = [
    "\u0B80", "\u13F6", "\u038B", "\u0895", "\u{1F848}",
    "\u{E0002}", "\uFDD0", "\uFFFE", "\u0B80\u13F6", " \u0B80\u200d",
  ];
  for (const text of holes) {
    expect(hasVisibleText(text), JSON.stringify(text)).toBe(false);
    expect(hasVisibleLabel(text), JSON.stringify(text)).toBe(false);
    expect(providerDisplaySchema.safeParse({ ...display, model_selection_id: text }).success).toBe(false);
  }
  // Assigned neighbours and embedded holes in visible text stay untouched
  // (inspect-only predicate); a Mongolian free variation selector after a
  // Mongolian letter is an assigned mark, not Cn.
  for (const text of ["\u0B85", "Neon\u0B80Room", "Cafe\u0301", "\u1820\u180B", "\u{1F469}\u200D\u{1F469}", "\u093E"]) {
    expect(hasVisibleText(text), JSON.stringify(text)).toBe(true);
    expect(hasVisibleLabel(text), JSON.stringify(text)).toBe(true);
  }
});

// Stripping/canonicalisation call sites, not just the visibility
// predicate: adding \p{Cn} to a duplicate key deliberately merges
// spellings that differ only by a reserved hole (they render as the
// plain spelling), while an assigned neighbour (Tamil U+0B85) keeps
// entries distinct. \p{Cn} follows the runtime's Unicode tables, so
// a code point assigned in a newer Unicode than the runtime's would
// be treated as blank until the runtime catches up -- the same skew
// every \p{...} class here already carries; the hole examples above
// are the ones to recheck on a Unicode bump.
it("unassigned code points fold in tag and look-name duplicate keys", () => {
  expect(workflowTagKey("hero\u0B80")).toBe(workflowTagKey("hero"));
  expect(workflowTagKey("he\u13F6ro")).toBe(workflowTagKey("hero"));
  expect(workflowTagKey("\u038B hero \u0B80")).toBe(workflowTagKey("hero"));
  expect(workflowTagKey("hero\u0B85")).not.toBe(workflowTagKey("hero"));

  const look = (look_id: string, name: string) => ({
    look_id, name, prompt: "prompt", products: ["meme_pack"], sample: null,
  });
  const catalogue = (names: string[]) => ({
    schema: "spawn.meme-looks.v1",
    looks: names.map((name, i) => look(`look_${i + 1}`, name)),
    default_look_ids: ["look_1"],
  });
  for (const names of [
    ["Deep fried", "Deep\u0B80 fried"],
    ["Deep fried", "Deep fried\u13F6"],
  ]) {
    expect(memeLookCatalogue.safeParse(catalogue(names)).success, JSON.stringify(names)).toBe(false);
  }
  expect(memeLookCatalogue.safeParse(catalogue(["Deep fried", "Deep\u0B85 fried"])).success).toBe(true);
});

it("unassigned code points fold in room question duplicate keys", () => {
  const research = (questions: string[]) => ({
    kind: "research", questions, citation_policy: "provided_sources_only",
  });
  expect(config.safeParse(research(["What changed?", "What\u0B80 changed?"])).success).toBe(false);
  expect(config.safeParse(research(["What changed?", "What changed?\u13F6"])).success).toBe(false);
  expect(config.safeParse(research(["What changed?", "What\u0B85 changed?"])).success).toBe(true);
});

it("memory provenance keys trim unassigned padding at the edges only", () => {
  const mem = (ids: string[]) => ({
    memory_id: "m1", agent_id: "a1", scope: "room", visibility: "private",
    text: "note", trust: "user_asserted",
    provenance: ids.map((id) => ({ kind: "run", id })),
  });
  // Edge padding folds onto the plain id: one entry, listed twice.
  expect(memory.safeParse(mem(["run-1", "\u0B80run-1\u13F6"])).success).toBe(false);
  // Interior characters are part of the opaque id and stay, and an
  // assigned neighbour at the edge is a different id.
  expect(memory.safeParse(mem(["run-1", "ru\u0B80n-1"])).success).toBe(true);
  expect(memory.safeParse(mem(["run-1", "\u0B85run-1"])).success).toBe(true);
});

it("acceptance-test keys strip unassigned padding at edges and beside whitespace", () => {
  const HASH = `sha256:${"a".repeat(64)}`;
  const baseTerms = {
    schema_version: "work_order.v1" as const,
    order_id: "order_1", root_objective_id: "obj_1", parent_order_id: null,
    requester_room_id: "room_req", submitting_role_id: "role_1",
    recipient_service_id: "svc_1", service_card_hash: HASH,
    capability: "research_v1", brief: "Analyze dataset A.", inputs: [],
    deliverables: [{ name: "report", schema: "md_v1", required: true }],
    acceptance_tests: ["includes methodology"],
    allowed_tools: ["read_input"], model_route_ids: ["route_1"],
    allowed_child_service_ids: [], dependency_plan_hash: HASH,
    execution_policy_hash: HASH,
    limits: {
      max_micro_usd: "1000", max_turns: 10, max_tool_calls: 20,
      max_depth: 2, max_revisions: 2, max_output_bytes: 65536,
      max_input_tokens: 10000, max_output_tokens: 4000,
      max_media_duration_ms: 0, max_storage_bytes: 65536,
      max_concurrent_effects: 1,
    },
    payer: "recipient" as const, reservation_scope: "order_lifetime" as const,
    settlement_rule: "verified_usage" as const, payer_policy_hash: HASH,
    export_policy_hash: HASH, retention_policy_hash: HASH,
    cancellation_terms_hash: HASH, permitted_subprocessor_ids: [],
    partial_delivery_allowed: false, independent_review_required: false,
    deadline_at: 1_800_000_000_000,
  };
  for (const acceptance_tests of [
    ["includes methodology", "includes\u0B80 methodology"],
    ["includes methodology", "\u13F6includes methodology\u0B80"],
  ]) {
    const result = termsSchema.safeParse({ ...baseTerms, acceptance_tests });
    expect(result.success, JSON.stringify(acceptance_tests)).toBe(false);
    if (!result.success)
      expect(result.error.issues.some((issue) => issue.message === "Duplicate acceptance test")).toBe(true);
  }
  // Between letters the hole is kept in the key (like a joiner), and
  // an assigned neighbour beside whitespace stays distinct.
  expect(termsSchema.safeParse({
    ...baseTerms,
    acceptance_tests: ["includes methodology", "incl\u0B80udes methodology"],
  }).success).toBe(true);
  expect(termsSchema.safeParse({
    ...baseTerms,
    acceptance_tests: ["includes methodology", "includes\u0B85 methodology"],
  }).success).toBe(true);
});

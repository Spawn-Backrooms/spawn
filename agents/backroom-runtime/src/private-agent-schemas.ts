import * as v from 'valibot';
import { canonicalJson, receiptSchema, requireCondition, sha256 } from './contracts.ts';
import {
  PRIVATE_AGENT_OWNER,
  PRIVATE_AGENT_PROTOCOL,
  privateAgentConversation,
} from './private-agent-contract.ts';

const identifier = v.pipe(
  v.string(),
  v.regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/),
);
const digest = v.pipe(v.string(), v.regex(/^sha256:[a-f0-9]{64}$/));
export const privateAgentSelectorSchema = v.strictObject({
  owner_id: identifier,
  project_id: identifier,
  room_id: identifier,
  run_id: identifier,
  run_epoch: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(1),
    v.maxValue(Number.MAX_SAFE_INTEGER),
  ),
});
const bindingSchema = v.strictObject({
  version: v.literal(PRIVATE_AGENT_PROTOCOL),
  runtime_owner: v.literal(PRIVATE_AGENT_OWNER),
  selector: privateAgentSelectorSchema,
  owner_hash: digest,
  binding_ref: identifier,
  binding_hash: digest,
  conversation_id: v.string(),
  delivery_key: identifier,
  deadline_ms: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(1),
    v.maxValue(Number.MAX_SAFE_INTEGER),
  ),
});
// An admission is the same receipt the native and research bridges
// record: it must name a submission and an instance and carry a real
// acceptance instant. Bare strings let a dispatch answer with no
// submission id be recorded via admitted() and later read back by
// that empty id, and an impossible acceptedAt pass as proof.
export const privateAgentAdmissionSchema = receiptSchema;
export const privateAgentReceiptSchema = v.strictObject({
  version: v.literal(PRIVATE_AGENT_PROTOCOL),
  binding_hash: digest,
  state: v.picklist(['succeeded', 'needs_attention', 'pending', 'cancelled']),
  result_ref: digest,
});
export async function parsePrivateAgentBinding(value: unknown) {
  // A schema-invalid binding is a binding-changed condition like the hash
  // check below, as in parseResearchBinding; do not leak the raw ValiError.
  const parsed = v.safeParse(bindingSchema, value);
  requireCondition(parsed.success, 'PRIVATE_ROOM_RUNTIME_BINDING_CHANGED');
  const binding = parsed.output,
    { binding_hash, ...payload } = binding;
  requireCondition(
    binding.conversation_id === privateAgentConversation(binding.selector) &&
      binding_hash === (await sha256(canonicalJson(payload))),
    'PRIVATE_ROOM_RUNTIME_BINDING_CHANGED',
  );
  return binding;
}

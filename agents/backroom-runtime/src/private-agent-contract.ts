export const PRIVATE_AGENT_OWNER = 'flue_private_native_loop_v1' as const;
export const PRIVATE_AGENT_PROTOCOL = 'spawn.private-native-agent.v1' as const;
export const PRIVATE_AGENT_PROVIDER = 'private-native-v1' as const;
export const PRIVATE_AGENT_MODEL = 'opaque-private-native-v1' as const;
export const PRIVATE_AGENT_SYSTEM =
  'Dispatch the retained native private work. Return only its opaque status receipt.';
export const PRIVATE_AGENT_MESSAGE = 'Continue the retained private work.';
export const PRIVATE_AGENT_STATUS = 'Native private work status retained.';

export interface PrivateAgentSelector {
  owner_id: string;
  project_id: string;
  room_id: string;
  run_id: string;
  run_epoch: number;
}
export interface PrivateAgentBinding {
  version: typeof PRIVATE_AGENT_PROTOCOL;
  runtime_owner: typeof PRIVATE_AGENT_OWNER;
  selector: PrivateAgentSelector;
  owner_hash: string;
  binding_ref: string;
  binding_hash: string;
  conversation_id: string;
  delivery_key: string;
  deadline_ms: number;
}
export interface PrivateAgentTicket {
  selector: PrivateAgentSelector;
  binding_ref: string;
  binding_hash: string;
}
export interface PrivateAgentAdmission {
  submissionId: string;
  acceptedAt: string;
  uid: string;
  deduplicated?: boolean;
}
export interface PrivateAgentReceipt {
  version: typeof PRIVATE_AGENT_PROTOCOL;
  binding_hash: string;
  state: 'succeeded' | 'needs_attention' | 'pending' | 'cancelled';
  result_ref: string;
}
export interface PrivateAgentAuthority {
  resolve(
    selector: PrivateAgentSelector,
    action: 'dispatch' | 'read' | 'abort',
  ): Promise<PrivateAgentBinding>;
  resolveConversation(conversationId: string): Promise<PrivateAgentBinding>;
  admitted(
    ticket: PrivateAgentTicket,
    receipt: PrivateAgentAdmission,
  ): Promise<void>;
  admission(
    selector: PrivateAgentSelector,
  ): Promise<PrivateAgentAdmission | null>;
  execute(ticket: PrivateAgentTicket): Promise<PrivateAgentReceipt>;
  stop(selector: PrivateAgentSelector): Promise<void>;
}
export interface PrivateAgentRuntimePort {
  send(selector: PrivateAgentSelector): Promise<PrivateAgentAdmission>;
  read(selector: PrivateAgentSelector): Promise<unknown>;
  abort(selector: PrivateAgentSelector): Promise<void>;
}
const SELECTOR_COMPONENT = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/;

export function privateAgentConversation(
  selector: PrivateAgentSelector,
): string {
  // The conversation id is the routing key for this run, and '~' is its
  // separator: a component containing '~' (owner "a~b" in project "c"
  // versus owner "a" in project "b~c") would mint the same id for two
  // different selectors, and an epoch the parser cannot read back would
  // mint an id no selector resolves to. Validate the same shape
  // privateAgentConversationSelector accepts, as the research
  // conversation builder does for its selector.
  if (
    !selector ||
    ![selector.owner_id, selector.project_id, selector.room_id, selector.run_id]
      .every((part) => typeof part === 'string' && SELECTOR_COMPONENT.test(part)) ||
    !Number.isSafeInteger(selector.run_epoch) ||
    selector.run_epoch < 1
  )
    throw new Error('PRIVATE_ROOM_RUNTIME_SCOPE_INVALID');
  return [
    'spawn-private-v1',
    selector.owner_id,
    selector.project_id,
    selector.room_id,
    selector.run_id,
    selector.run_epoch,
  ].join('~');
}
export function privateAgentConversationSelector(
  value: string,
): PrivateAgentSelector {
  if (typeof value !== 'string')
    throw new Error('PRIVATE_ROOM_RUNTIME_SCOPE_INVALID');
  const [version, owner_id, project_id, room_id, run_id, epoch, extra] =
    value.split('~');
  const run_epoch = /^[1-9][0-9]{0,15}$/.test(epoch ?? '')
    ? Number(epoch)
    : Number.NaN;
  if (
    version !== 'spawn-private-v1' ||
    extra !== undefined ||
    !Number.isSafeInteger(run_epoch) ||
    ![owner_id, project_id, room_id, run_id].every((part) =>
      SELECTOR_COMPONENT.test(part ?? ''),
    )
  )
    throw new Error('PRIVATE_ROOM_RUNTIME_SCOPE_INVALID');
  return { owner_id, project_id, room_id, run_id, run_epoch };
}

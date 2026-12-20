import * as v from 'valibot';
import type { RuntimeConversation } from './bridge.ts';
import { canonicalJson, requireCondition } from './contracts.ts';
import {
  PRIVATE_AGENT_MESSAGE,
  type PrivateAgentAuthority,
  type PrivateAgentSelector,
} from './private-agent-contract.ts';
import {
  parsePrivateAgentBinding,
  privateAgentAdmissionSchema,
  privateAgentSelectorSchema,
} from './private-agent-schemas.ts';

function hasMethods(value: unknown, methods: readonly string[]): boolean {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
      return false;
    const record = value as Record<string, unknown>;
    return methods.every((method) => typeof record[method] === 'function');
  } catch {
    return false;
  }
}

export class PrivateAgentBridge {
  private native: PrivateAgentAuthority;
  private conversation: (id: string) => RuntimeConversation;
  constructor(
    native: PrivateAgentAuthority,
    conversation: (id: string) => RuntimeConversation,
  ) {
    // The native and research bridges validate their authority and
    // conversation handles up front; the private bridge trusted both, so
    // a malformed binding or a throwing conversation factory escaped as a
    // raw TypeError (or the factory's own message) instead of the typed
    // private-runtime code the entrypoint already uses for a missing
    // authority.
    requireCondition(
      hasMethods(native, ['resolve', 'admission', 'admitted', 'stop']),
      'PRIVATE_ROOM_RUNTIME_AUTHORITY_UNAVAILABLE',
    );
    requireCondition(
      typeof conversation === 'function',
      'PRIVATE_ROOM_RUNTIME_CONVERSATION_UNAVAILABLE',
    );
    this.native = native;
    this.conversation = conversation;
  }
  private openConversation(id: string): RuntimeConversation {
    let conversation: RuntimeConversation;
    try {
      conversation = this.conversation(id);
    } catch {
      throw new Error('PRIVATE_ROOM_RUNTIME_CONVERSATION_UNAVAILABLE');
    }
    requireCondition(
      hasMethods(conversation, ['dispatch', 'read', 'abort']),
      'PRIVATE_ROOM_RUNTIME_CONVERSATION_UNAVAILABLE',
    );
    return conversation;
  }
  async send(input: PrivateAgentSelector) {
    const selector = v.parse(privateAgentSelectorSchema, input);
    const binding = await parsePrivateAgentBinding(
      await this.native.resolve(selector, 'dispatch'),
    );
    requireCondition(
      canonicalJson(binding.selector) === canonicalJson(selector),
      'PRIVATE_ROOM_RUNTIME_SCOPE_CHANGED',
    );
    // Expiry prevents a fresh delivery; it must not hide an existing
    // original admission, as in the native and research bridges. The
    // private binding's deadline_ms was previously never read here or
    // in the provider, so an expired binding still dispatched (and
    // executed) retained private work.
    if (Date.now() >= binding.deadline_ms) {
      const recorded = await this.native.admission(selector);
      requireCondition(
        recorded !== null && recorded !== undefined,
        'PRIVATE_ROOM_RUNTIME_DEADLINE_EXCEEDED',
      );
      return v.parse(privateAgentAdmissionSchema, recorded);
    }
    const ticket = {
      selector,
      binding_ref: binding.binding_ref,
      binding_hash: binding.binding_hash,
    };
    const receipt = v.parse(
      privateAgentAdmissionSchema,
      await this.openConversation(binding.conversation_id).dispatch({
        message: PRIVATE_AGENT_MESSAGE,
        initialData: {
          binding_ref: binding.binding_ref,
          binding_hash: binding.binding_hash,
        },
        idempotencyKey: binding.delivery_key,
      }),
    );
    await this.native.admitted(ticket, receipt);
    return receipt;
  }
  async read(input: PrivateAgentSelector) {
    const selector = v.parse(privateAgentSelectorSchema, input);
    const binding = await parsePrivateAgentBinding(
      await this.native.resolve(selector, 'read'),
    );
    requireCondition(
      canonicalJson(binding.selector) === canonicalJson(selector),
      'PRIVATE_ROOM_RUNTIME_SCOPE_CHANGED',
    );
    // The authority answers null for a run it never admitted (the contract
    // types admission() as PrivateAgentAdmission | null). Surface that as
    // the typed refusal the sibling bridges raise, instead of feeding null
    // into the admission schema and leaking a raw validation error.
    const admission = await this.native.admission(selector);
    requireCondition(
      admission !== null && admission !== undefined,
      'PRIVATE_ROOM_RUNTIME_ADMISSION_NOT_RECORDED',
    );
    const receipt = v.parse(privateAgentAdmissionSchema, admission);
    return this.openConversation(binding.conversation_id).read(
      receipt.submissionId,
    );
  }
  async abort(input: PrivateAgentSelector) {
    const selector = v.parse(privateAgentSelectorSchema, input);
    const binding = await parsePrivateAgentBinding(
      await this.native.resolve(selector, 'abort'),
    );
    requireCondition(
      canonicalJson(binding.selector) === canonicalJson(selector),
      'PRIVATE_ROOM_RUNTIME_SCOPE_CHANGED',
    );
    // Both effects are attempted, as in the sibling bridges: a failing
    // native stop must not skip the conversation abort, or the live
    // conversation keeps running. The first failure surfaces.
    let failure: unknown;
    let failed = false;
    try {
      await this.native.stop(selector);
    } catch (error) {
      failure = error;
      failed = true;
    }
    try {
      await this.openConversation(binding.conversation_id).abort();
    } catch (error) {
      if (!failed) {
        failure = error;
        failed = true;
      }
    }
    if (failed) throw failure;
  }
}

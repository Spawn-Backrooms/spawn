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

export class PrivateAgentBridge {
  private native: PrivateAgentAuthority;
  private conversation: (id: string) => RuntimeConversation;
  constructor(
    native: PrivateAgentAuthority,
    conversation: (id: string) => RuntimeConversation,
  ) {
    this.native = native;
    this.conversation = conversation;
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
    const ticket = {
      selector,
      binding_ref: binding.binding_ref,
      binding_hash: binding.binding_hash,
    };
    const receipt = v.parse(
      privateAgentAdmissionSchema,
      await this.conversation(binding.conversation_id).dispatch({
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
    const receipt = v.parse(
      privateAgentAdmissionSchema,
      await this.native.admission(selector),
    );
    return this.conversation(binding.conversation_id).read(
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
      await this.conversation(binding.conversation_id).abort();
    } catch (error) {
      if (!failed) {
        failure = error;
        failed = true;
      }
    }
    if (failed) throw failure;
  }
}

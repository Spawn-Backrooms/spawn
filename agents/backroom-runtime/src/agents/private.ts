'use agent';
import * as v from 'valibot';
import { useModel } from '@flue/runtime';
import {
  PRIVATE_AGENT_MODEL,
  PRIVATE_AGENT_PROVIDER,
  PRIVATE_AGENT_SYSTEM,
} from '../private-agent-contract.ts';

export function PrivateNativeAgent() {
  useModel(`${PRIVATE_AGENT_PROVIDER}/${PRIVATE_AGENT_MODEL}`, {
    thinkingLevel: 'off',
    compaction: false,
  });
  return PRIVATE_AGENT_SYSTEM;
}
PrivateNativeAgent.agentName = 'spawn-private-native-v1';
// The same shapes the private binding schema requires of the binding the
// bridge copies these fields from, as research.ts does for its initial data.
PrivateNativeAgent.initialData = v.strictObject({
  binding_ref: v.pipe(v.string(), v.regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/)),
  binding_hash: v.pipe(v.string(), v.regex(/^sha256:[a-f0-9]{64}$/)),
});
PrivateNativeAgent.durability = { maxAttempts: 3, timeoutMs: 120_000 };

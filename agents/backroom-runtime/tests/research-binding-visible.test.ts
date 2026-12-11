import assert from 'node:assert/strict';
import test from 'node:test';
import {
  NATIVE_RESEARCH_NORMALIZATION, NATIVE_RESEARCH_OWNER, NATIVE_RESEARCH_PROTOCOL,
  nativeResearchConversation,
} from '../src/native-research-contract.ts';
import { canonicalJson, sha256 } from '../src/contracts.ts';
import { parseResearchBinding } from '../src/research-contracts.ts';

async function bindingWith(systemInstructions: string, message: string) {
  const selector = { owner_id: 'native_owner', project_id: 'native_project', run_id: 'native_run' };
  const basis = {
    version: 'spawn.native-research-binding.v2', selector,
    binding_ref: 'original_research', owner_hash: await sha256('owner'),
    conversation_id: nativeResearchConversation(selector), delivery_key: 'original_delivery',
    protocol: NATIVE_RESEARCH_PROTOCOL, runtime_owner: NATIVE_RESEARCH_OWNER,
    normalization_version: NATIVE_RESEARCH_NORMALIZATION, transport: 'synthetic_native',
    system_instructions: systemInstructions, message,
    date_label: 'Thu, Jan 1, 1970', max_output_tokens: 512,
    deadline_ms: Date.now() + 120_000,
  };
  return { ...basis, binding_hash: await sha256(canonicalJson(basis)),
    wire_sha256: await sha256('retained wire') };
}

// The binding's system instructions and message are the exact funded call.
// A blank-rendering one dispatches a paid research run with no instructions
// or no source text, and a lone surrogate has no UTF-8 encoding, so the text
// sent is not the text the binding hash covers.
test('parseResearchBinding refuses blank-rendering system instructions or message', async () => {
  for (const [system, message] of [
    ['   ', 'Ledger A says 12 of 20.'],
    ['Use only supplied source.', '​'],
    ['⁠﻿', 'Ledger A says 12 of 20.'],
    ['Use only supplied source.', '\n\t '],
  ] as const) {
    await assert.rejects(parseResearchBinding(await bindingWith(system, message)));
  }
});

test('parseResearchBinding refuses a lone surrogate in system instructions or message', async () => {
  await assert.rejects(parseResearchBinding(await bindingWith('\uD800x', 'Ledger A.')));
  await assert.rejects(parseResearchBinding(await bindingWith('Use source.', 'x\uDC00')));
});

test('parseResearchBinding still accepts visible instructions and message', async () => {
  const binding = await parseResearchBinding(
    await bindingWith('Use only supplied source.', 'Ledger A says 12 of 20.'));
  assert.equal(binding.message, 'Ledger A says 12 of 20.');
});

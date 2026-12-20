import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { normalizeContext, type Model, type Tool, type TranscriptContext } from '@earendil-works/pi-ai';
import {
  NATIVE_RESEARCH_MODEL, NATIVE_RESEARCH_OWNER, NATIVE_RESEARCH_PROTOCOL,
  NATIVE_RESEARCH_NORMALIZATION, NATIVE_RESEARCH_PROVIDER,
  nativeResearchConversation, nativeResearchSystem,
  type NativeResearchBinding,
} from '../src/native-research-contract.ts';
import { canonicalJson, sha256 } from '../src/contracts.ts';
import { selectResearchOriginal } from '../src/research-wire.ts';

const task = JSON.parse(readFileSync(new URL('./fixtures/flue-2.3.0-task.json', import.meta.url), 'utf8')) as Tool;
const model = {
  id: NATIVE_RESEARCH_MODEL,
  name: NATIVE_RESEARCH_MODEL,
  api: NATIVE_RESEARCH_PROTOCOL,
  provider: NATIVE_RESEARCH_PROVIDER,
  baseUrl: 'https://invalid.local',
  reasoning: false,
  input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 128_000,
  maxTokens: 2048,
} as unknown as Model<typeof NATIVE_RESEARCH_PROTOCOL>;

async function makeBinding(): Promise<NativeResearchBinding> {
  const selector = { owner_id: 'native_owner', project_id: 'native_project', run_id: 'native_run' };
  const basis = {
    version: 'spawn.native-research-binding.v2' as const,
    selector,
    binding_ref: 'research_wire_tools_snapshot_binding',
    owner_hash: await sha256('owner'),
    conversation_id: nativeResearchConversation(selector),
    delivery_key: 'research_wire_tools_snapshot_delivery',
    protocol: NATIVE_RESEARCH_PROTOCOL,
    runtime_owner: NATIVE_RESEARCH_OWNER,
    normalization_version: NATIVE_RESEARCH_NORMALIZATION,
    transport: 'synthetic_native' as const,
    system_instructions: 'Use only supplied source.',
    message: 'Exact research prompt.',
    date_label: 'Thu, Jan 1, 1970',
    max_output_tokens: 2048,
    deadline_ms: Date.now() + 60_000,
  };
  return {
    ...basis,
    binding_hash: await sha256(canonicalJson(basis)),
    wire_sha256: await sha256('retained wire'),
  };
}

function contextWithTools(binding: NativeResearchBinding, toolsAdded: unknown): TranscriptContext {
  const base = normalizeContext({
    systemPrompt: nativeResearchSystem(binding.system_instructions, 'Thu, Nov 12, 2026'),
    tools: [structuredClone(task)],
    messages: [{ role: 'user', content: binding.message, timestamp: 0 }],
  });
  return {
    ...base,
    messages: base.messages.map(m =>
      m.role === 'system' ? { ...m, toolsAdded: toolsAdded as Tool[] } : m,
    ),
  } as TranscriptContext;
}

test('selectResearchOriginal refuses a non-array toolsAdded iterable instead of replaying it', async () => {
  const binding = await makeBinding();
  let yielded = 0;
  function* hostileTools() {
    yielded++;
    yield structuredClone(task);
  }
  await assert.rejects(
    selectResearchOriginal(binding, 'root', model, contextWithTools(binding, hostileTools())),
    /NATIVE_RESEARCH_TOOL_NOT_QUALIFIED/,
  );
  assert.equal(yielded, 0);
});

test('selectResearchOriginal refuses an accessor tool name instead of reading the getter', async () => {
  const binding = await makeBinding();
  let reads = 0;
  const unstable = { description: task.description, parameters: task.parameters };
  Object.defineProperty(unstable, 'name', {
    enumerable: true,
    get() { reads++; return task.name; },
  });
  await assert.rejects(
    selectResearchOriginal(binding, 'root', model, contextWithTools(binding, [unstable])),
    /NATIVE_RESEARCH_TOOL_NOT_QUALIFIED/,
  );
  assert.equal(reads, 0);
});

test('selectResearchOriginal refuses an over-cap toolsAdded list before reading any item', async () => {
  const binding = await makeBinding();
  let reads = 0;
  const many = Array.from({ length: 513 }, () => structuredClone(task));
  Object.defineProperty(many[0], 'name', {
    enumerable: true,
    get() { reads++; return task.name; },
  });
  await assert.rejects(
    selectResearchOriginal(binding, 'root', model, contextWithTools(binding, many)),
    /NATIVE_RESEARCH_TOOL_NOT_QUALIFIED/,
  );
  assert.equal(reads, 0);
});

test('selectResearchOriginal still qualifies the ordinary framework tool', async () => {
  const binding = await makeBinding();
  const selected = await selectResearchOriginal(
    binding, 'root', model, contextWithTools(binding, [structuredClone(task)]),
  );
  assert.equal(selected.binding_ref, binding.binding_ref);
});

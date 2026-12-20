import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeContext, type Api, type Model, type Tool } from '@earendil-works/pi-ai';
import {
  MODEL_ID, PROVIDER_ID, RUNTIME_VERSION, TOOL_VERSION, WIRE_PROTOCOL,
  sha256, type NativeWorkBinding,
} from '../src/contracts.ts';
import { prepareModelRequest } from '../src/wire.ts';

const model = {
  id: MODEL_ID, name: MODEL_ID, api: WIRE_PROTOCOL, provider: PROVIDER_ID,
  baseUrl: 'https://native.invalid', reasoning: false, input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 16_384, maxTokens: 2048,
} as unknown as Model<Api>;

async function makeBinding(): Promise<{ binding: NativeWorkBinding; hash: string }> {
  const digest = await sha256('wire-tool-parameters-fixture');
  return {
    hash: digest,
    binding: {
      version: 'spawn.native-runtime-binding.v1', binding_ref: 'binding_wire_tool_parameters',
      tenant_id: 'tenant_1', room_id: 'room_1', work_id: 'work_1', command_id: 'command_1',
      actor_id: 'actor_1', authority_ref: 'authority_1', accepted_plan_hash: digest,
      accepted_quote_hash: digest, budget_root_id: 'budget_1', runtime_version: RUNTIME_VERSION,
      tool_version: TOOL_VERSION, transport: 'synthetic', gateway_protocol: WIRE_PROTOCOL,
      model_id: MODEL_ID, max_output_tokens: 512, deadline_ms: Date.now() + 60_000,
      message: 'Run bounded check.',
    },
  };
}

const contextWith = (tools: Tool[]) => normalizeContext({
  tools, messages: [{ role: 'user', content: 'Use a tool.', timestamp: 0 }],
});

test('prepareModelRequest charges tool parameters against the wire budget as each tool is read', async () => {
  const { binding, hash } = await makeBinding();
  const reads = [0, 0, 0];
  const tools = reads.map((_, index) => ({
    name: `tool_${index}`,
    description: 'A tool.',
    get parameters() {
      reads[index]++;
      return { type: 'object', properties: { pad: { description: 'x'.repeat(100_000) } } };
    },
  })) as unknown as Tool[];
  // Two 100k parameter schemas already exceed the 131,072-byte wire cap, so
  // the third declaration must never be read, let alone canonicalized into
  // the wire text before the size check runs.
  await assert.rejects(prepareModelRequest(binding, hash, 'root', model, contextWith(tools)),
    /NATIVE_REQUEST_TOO_LARGE/);
  assert.deepEqual(reads, [1, 1, 0]);
});

test('prepareModelRequest charges multibyte tool parameters by wire bytes, not UTF-16 units', async () => {
  const { binding, hash } = await makeBinding();
  const reads = [0, 0, 0];
  const tools = reads.map((_, index) => ({
    name: `tool_${index}`,
    description: 'A tool.',
    get parameters() {
      reads[index]++;
      // 50,000 "é" is 50,057 UTF-16 units but 100,057 UTF-8 wire bytes:
      // two such schemas already exceed the 131,072-byte wire cap, so the
      // third declaration must never be read, exactly as with the ASCII
      // 100k pad above. Charging .length would undercharge each schema
      // by ~50k and let the third getter run.
      return { type: 'object', properties: { pad: { description: 'é'.repeat(50_000) } } };
    },
  })) as unknown as Tool[];
  await assert.rejects(prepareModelRequest(binding, hash, 'root', model, contextWith(tools)),
    /NATIVE_REQUEST_TOO_LARGE/);
  assert.deepEqual(reads, [1, 1, 0]);
});

test('prepareModelRequest keeps canonicalJson refusals for non-canonical tool parameters', async () => {
  const { binding, hash } = await makeBinding();
  const cyclic: Record<string, unknown> = { type: 'object' };
  cyclic.self = cyclic;
  const badParameters: Array<[unknown, RegExp]> = [
    [{ type: 'object', properties: { count: Number.NaN } }, /NATIVE_JSON_NUMBER/],
    [{ type: 'object', get properties() { return {}; } }, /NATIVE_JSON_ACCESSOR/],
    [cyclic, /NATIVE_JSON_DEPTH/],
  ];
  for (const [parameters, code] of badParameters) {
    const tool = { name: 'lookup', description: 'Look up.', parameters } as unknown as Tool;
    await assert.rejects(prepareModelRequest(binding, hash, 'root', model, contextWith([tool])), code);
  }
});

test('prepareModelRequest refuses a tool whose description or parameters getter throws', async () => {
  const { binding, hash } = await makeBinding();
  const hostile: Tool[] = [
    {
      name: 'lookup',
      get description(): never { throw new Error('hostile description'); },
      parameters: { type: 'object' },
    } as unknown as Tool,
    {
      name: 'lookup', description: 'Look up.',
      get parameters(): never { throw new Error('hostile parameters'); },
    } as unknown as Tool,
  ];
  for (const tool of hostile) {
    await assert.rejects(prepareModelRequest(binding, hash, 'root', model, contextWith([tool])),
      /NATIVE_TOOL_PARAMETERS_INVALID/);
  }
});

test('prepareModelRequest still sends ordinary tool parameters unchanged', async () => {
  const { binding, hash } = await makeBinding();
  const parameters = {
    type: 'object',
    properties: { query: { type: 'string' }, limit: { type: 'integer', maximum: 10 } },
    required: ['query'],
  };
  const tool = { name: 'lookup', description: 'Look up.', parameters } as unknown as Tool;
  const request = await prepareModelRequest(binding, hash, 'root', model, contextWith([tool]));
  assert.deepEqual(JSON.parse(request.wire_text).tools, [{
    type: 'function', function: { name: 'lookup', description: 'Look up.', parameters },
  }]);
});

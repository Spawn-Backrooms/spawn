import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

type CapturedTool = {
  name: string;
  run: (ctx: {
    data: { evidence_ref: string };
    toolCallId: string;
    step: { do: <T>(name: string, fn: () => Promise<T>) => Promise<T> };
  }) => Promise<{ output: unknown }>;
};

const state = {
  tools: [] as CapturedTool[],
  executed: [] as string[],
};

(globalThis as unknown as { __spawnBackroomReadState: typeof state }).__spawnBackroomReadState = state;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cloudflare:workers') {
      return {
        shortCircuit: true,
        url: 'data:text/javascript,' + encodeURIComponent(`
          export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
          export const env = {
            NATIVE_WORK: {
              executeTool: async request => {
                globalThis.__spawnBackroomReadState.executed.push(request.evidence_ref);
                return {
                  version: 'spawn.native-read-result.v1',
                  operation_id: request.operation_id,
                  evidence_ref: request.evidence_ref,
                  text: 'text of ' + request.evidence_ref,
                };
              },
            },
          };
        `),
      };
    }
    if (specifier === '@flue/runtime') {
      return {
        shortCircuit: true,
        url: 'data:text/javascript,' + encodeURIComponent(`
          export const init = () => ({});
          export const instrument = () => {};
          export const setProvider = () => {};
          export const defineSubagent = x => x;
          export const useInitialData = () => ({
            binding_ref: 'b-1',
            binding_hash: 'sha256:' + 'a'.repeat(64),
            tool_version: 'spawn.native-tools.v1',
          });
          export const useModel = () => {};
          export const useSubagent = () => {};
          export const useTool = t => { globalThis.__spawnBackroomReadState.tools.push(t); };
        `),
      };
    }
    return nextResolve(specifier, context);
  },
});

const { Backroom } = await import('../src/agents/backroom.ts');

test('native_read_v1 binds its durable step to the evidence_ref, so a reused tool call id reads the later evidence', async () => {
  state.tools.length = 0;
  state.executed.length = 0;
  Backroom();
  const read = state.tools.find(t => t.name === 'native_read_v1');
  assert.ok(read, 'native_read_v1 must be registered');

  // Flue keys a step memo by tool call id and step name only (see the
  // native_summarize_v1 step name). A later turn may declare the same id
  // again; simulate that memo across both calls.
  const memo = new Map<string, unknown>();
  const stepFor = (toolCallId: string) => ({
    do: async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
      const key = `${toolCallId}:${name}`;
      if (!memo.has(key)) memo.set(key, await fn());
      return memo.get(key) as T;
    },
  });

  const first = await read.run({
    data: { evidence_ref: 'doc-a' },
    toolCallId: 'call_0',
    step: stepFor('call_0'),
  });
  assert.deepEqual(first, {
    output: {
      version: 'spawn.native-read-result.v1',
      operation_id: 'call_0',
      evidence_ref: 'doc-a',
      text: 'text of doc-a',
    },
  });

  // Same declared id, different evidence: must execute the second read, not
  // replay the first result into the evidence_ref validation.
  const second = await read.run({
    data: { evidence_ref: 'doc-b' },
    toolCallId: 'call_0',
    step: stepFor('call_0'),
  });
  assert.deepEqual(second, {
    output: {
      version: 'spawn.native-read-result.v1',
      operation_id: 'call_0',
      evidence_ref: 'doc-b',
      text: 'text of doc-b',
    },
  });
  assert.deepEqual(state.executed, ['doc-a', 'doc-b']);

  // An exact replay (same id, same evidence) still hits the memo.
  const replay = await read.run({
    data: { evidence_ref: 'doc-a' },
    toolCallId: 'call_0',
    step: stepFor('call_0'),
  });
  assert.deepEqual(replay, first);
  assert.deepEqual(state.executed, ['doc-a', 'doc-b']);
});

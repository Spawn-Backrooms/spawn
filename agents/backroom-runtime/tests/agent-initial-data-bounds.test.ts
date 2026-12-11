import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import * as v from 'valibot';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cloudflare:workers') {
      return { shortCircuit: true, url: 'data:text/javascript,export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export const env = {};' };
    }
    if (specifier === '@flue/runtime') {
      return {
        shortCircuit: true,
        url: 'data:text/javascript,' + encodeURIComponent(`
          export const init = () => ({});
          export const instrument = () => {};
          export const setProvider = () => {};
          export const defineSubagent = x => x;
          export const useInitialData = () => ({});
          export const useModel = () => {};
          export const useSubagent = () => {};
          export const useTool = () => {};
        `),
      };
    }
    return nextResolve(specifier, context);
  },
});

const { Backroom } = await import('../src/agents/backroom.ts');
const { NativeResearch } = await import('../src/agents/research.ts');

const digest = 'sha256:' + 'a'.repeat(64);

test('Backroom initial data holds binding_ref and binding_hash to the binding contract', () => {
  const schema = (Backroom as unknown as { initialData: v.GenericSchema }).initialData;
  assert.equal(v.safeParse(schema, { binding_ref: 'b-1', binding_hash: digest, tool_version: 'spawn.native-tools.v1' }).success, true);
  for (const bad of [
    { binding_ref: '', binding_hash: digest, tool_version: 'spawn.native-tools.v1' },
    { binding_ref: 'b 1', binding_hash: digest, tool_version: 'spawn.native-tools.v1' },
    { binding_ref: 'x'.repeat(201), binding_hash: digest, tool_version: 'spawn.native-tools.v1' },
    { binding_ref: 'b-1', binding_hash: '', tool_version: 'spawn.native-tools.v1' },
    { binding_ref: 'b-1', binding_hash: 'not-a-digest', tool_version: 'spawn.native-tools.v1' },
    { binding_ref: 'b-1', binding_hash: 'sha256:' + 'A'.repeat(64), tool_version: 'spawn.native-tools.v1' },
  ]) {
    assert.equal(v.safeParse(schema, bad).success, false, JSON.stringify(bad));
  }
});

test('NativeResearch initial data bounds the system instructions it returns as its prompt', () => {
  const schema = (NativeResearch as unknown as { initialData: v.GenericSchema }).initialData;
  assert.equal(v.safeParse(schema, { binding_ref: 'b-1', binding_hash: digest, system_instructions: 'Use only supplied source.' }).success, true);
  for (const bad of [
    { binding_ref: '', binding_hash: digest, system_instructions: 'Use only supplied source.' },
    { binding_ref: 'b-1', binding_hash: 'not-a-digest', system_instructions: 'Use only supplied source.' },
    { binding_ref: 'b-1', binding_hash: digest, system_instructions: '' },
    { binding_ref: 'b-1', binding_hash: digest, system_instructions: 'x'.repeat(32769) },
  ]) {
    assert.equal(v.safeParse(schema, bad).success, false, JSON.stringify({ ...bad, system_instructions: bad.system_instructions.slice(0, 40) }));
  }
});

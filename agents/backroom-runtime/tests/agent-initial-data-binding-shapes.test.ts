import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import * as v from 'valibot';

// The agents import the Flue runtime and its Cloudflare entry; stub both so
// the initial-data schemas can be exercised without a Flue host.
const stub = [
  'export const init = () => ({});',
  'export const instrument = () => {};',
  'export const setProvider = () => {};',
  'export const useInitialData = () => ({});',
  'export const useModel = () => {};',
  'export const useSubagent = () => {};',
  'export const useTool = () => {};',
  'export const defineSubagent = (value) => value;',
  'export const extend = (value) => value;',
].join('\n');
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@flue/runtime' || specifier === '@flue/runtime/cloudflare') {
      return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true };
    }
    if (specifier === 'cloudflare:workers') {
      return { url: 'data:text/javascript,export class WorkerEntrypoint {} export const env = {};', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { Backroom } = await import('../src/agents/backroom.ts');
const { PrivateNativeAgent } = await import('../src/agents/private.ts');
const { TOOL_VERSION } = await import('../src/contracts.ts');

const binding = { binding_ref: 'binding-1', binding_hash: `sha256:${'a'.repeat(64)}` };
const badBindings = [
  { ...binding, binding_ref: '' },
  { ...binding, binding_ref: 'not an identifier' },
  { ...binding, binding_hash: '' },
  { ...binding, binding_hash: 'sha256:not-a-digest' },
];

for (const [name, schema, extra] of [
  ['backroom', Backroom.initialData, { tool_version: TOOL_VERSION }],
  ['private', PrivateNativeAgent.initialData, {}],
] as const) {
  test(`${name} agent initial data is bound to the binding shapes`, () => {
    assert.equal(v.safeParse(schema, { ...binding, ...extra }).success, true);
    for (const payload of badBindings) {
      assert.equal(v.safeParse(schema, { ...payload, ...extra }).success, false, JSON.stringify(payload));
    }
  });
}

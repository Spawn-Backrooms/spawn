import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CONFORMANCE_CASES, EXECUTORS, runConformance,
  type ConformanceHost, type ConformanceReply,
} from '../src/monid-conformance.ts';

// A pure scripted receipt projection, not an actual mounted or provider host.
// All other case replies match their authored expectations so the test isolates
// whether stop evidence contributes to the receipt's overall passing status.
function scriptedProjection(stop: 'omitted' | 'none' | 'requested' | 'accepted'): ConformanceHost {
  const cases = CONFORMANCE_CASES.flatMap(item => item.executors.map(executor => ({ item, executor })));
  let openIndex = 0;
  return {
    async open(executor) {
      const entry = cases[openIndex++]!;
      assert.equal(executor, entry.executor);
      let stepIndex = 0;
      return {
        async given() {},
        async ask(_role, _executor, action) {
          const step = entry.item.steps[stepIndex++]!;
          assert.equal(action, step.do);
          const expected = typeof step.expect === 'string' ? step.expect : step.expect[0]!;
          let reply: ConformanceReply;
          if (expected === 'options') {
            reply = { kind: 'options', tools: Array.from({ length: step.tools ?? 1 }, (_, i) => `fixture-tool-${i}`) };
          } else if (/^[A-Z_]+$/.test(expected)) {
            reply = { kind: 'refused', code: expected };
          } else {
            reply = {
              kind: 'operation', status: expected, operationRef: 'fixture-original',
              showsResult: step.shows === 'result',
              ...(entry.item.id === 'stop' && stop !== 'omitted' ? { stop: action === 'stop' ? stop : 'none' } : {}),
            };
          }
          return { reply, raw: JSON.stringify(reply) };
        },
        // These are synthetic observations, never sent or charged.
        async sends() {
          return Array.from({ length: entry.item.paidRuns }, (_, i) => ({
            paidRun: true, idempotencyKey: `fixture-key-${i}`, tenant: 'fixture-tenant',
          }));
        },
        async expected() { return { tenant: 'fixture-tenant', neverShown: [] }; },
      };
    },
  };
}

const sourceRevision = 'a'.repeat(40);
const casesForStop = (receipt: Awaited<ReturnType<typeof runConformance>>) =>
  receipt.results.filter(result => result.case === 'stop');

test('legacy fixture projections may still omit the optional stop field', async () => {
  const receipt = await runConformance(scriptedProjection('omitted'), { level: 'fixture', sourceRevision });
  assert.equal(receipt.passed, true);
  assert.deepEqual(casesForStop(receipt).map(({ executor, passed }) => [executor, passed]),
    EXECUTORS.map(executor => [executor, true]));
});

for (const level of ['mounted-synthetic', 'installed-host'] as const) {
  test(`${level} conformance cannot pass without observed stop evidence`, async () => {
    const receipt = await runConformance(scriptedProjection('omitted'), { level, sourceRevision });
    assert.equal(receipt.passed, false);
    assert.deepEqual(receipt.results.filter(result => !result.passed), casesForStop(receipt));
    assert.deepEqual(casesForStop(receipt).map(({ executor, problems }) => [executor, problems]),
      EXECUTORS.map(executor => [executor, [{ step: 1, problem: 'wrong-answer' }]]));
  });
  test(`${level} conformance accepts a recorded stop request or acceptance while running`, async () => {
    for (const stop of ['requested', 'accepted'] as const) {
      const receipt = await runConformance(scriptedProjection(stop), { level, sourceRevision });
      assert.equal(receipt.passed, true);
      assert.deepEqual(casesForStop(receipt).map(({ executor, passed }) => [executor, passed]),
        EXECUTORS.map(executor => [executor, true]));
    }
  });
}
test('a visible none state stays a non-passing stop in fixture and host projections', async () => {
  for (const level of ['fixture', 'mounted-synthetic', 'installed-host'] as const) {
    const receipt = await runConformance(scriptedProjection('none'), { level, sourceRevision });
    assert.equal(receipt.passed, false);
    assert.deepEqual(casesForStop(receipt).map(({ passed }) => passed), [false, false]);
  }
});

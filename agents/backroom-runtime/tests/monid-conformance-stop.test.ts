import assert from 'node:assert/strict';
import test from 'node:test';
import { EXECUTORS, runConformance, type ConformanceReply } from '../src/monid-conformance.ts';
import { fixtureConformanceHost } from './fixtures/monid-conformance-host.ts';

const ABOUT = { level: 'fixture' as const, sourceRevision: 'a'.repeat(40) };

for (const executor of EXECUTORS) {
  test(`${executor} reads a running operation and sends its stop to the provider`, async () => {
    const stops: string[] = [];
    let providerRunId: string | undefined;
    const room = await fixtureConformanceHost(({ w }) => {
      const respond = w.response;
      w.response = async () => {
        const request = w.sent.at(-1);
        const response = await respond();
        if (request?.method === 'POST' && request.path === '/v1/run') {
          providerRunId = JSON.parse(response.text).runId;
        }
        if (request?.method === 'POST' && request.path.endsWith('/stop')) stops.push(request.path);
        return response;
      };
    }).open(executor);
    const run = await room.ask('assignee', executor, 'run', null);
    assert.ok(run.reply.kind === 'operation');
    const { operationRef } = run.reply;
    const read = await room.ask('assignee', executor, 'read', operationRef);
    const stopState = (raw: string): string => {
      const answer = JSON.parse(raw);
      return (executor === 'native' ? answer : answer.data).stop;
    };
    assert.equal(stopState(read.raw), 'none');
    assert.deepEqual(stops, []);

    const stop = await room.ask('assignee', executor, 'stop', operationRef);
    assert.ok(stop.reply.kind === 'operation' && read.reply.kind === 'operation');
    assert.equal(stop.reply.operationRef, operationRef);
    assert.equal(stop.reply.status, read.reply.status);
    assert.equal(stop.reply.status, 'running');
    assert.equal(stopState(stop.raw), 'accepted');
    assert.ok(providerRunId);
    assert.deepEqual(stops, [`/v1/runs/${providerRunId}/stop`]);
  });
}

test('conformance detects a stop handled as a read for either executor', async () => {
  const good = await runConformance(fixtureConformanceHost(), ABOUT);
  const replaced = await runConformance(fixtureConformanceHost(({ tools }) => {
    const handle = tools.handle.bind(tools);
    tools.handle = (principal, place, request) => handle(principal, place,
      request.action === 'stop' ? { ...request, action: 'read' } : request);
  }), ABOUT);
  const results = (receipt: typeof good) => receipt.results.filter((entry) => entry.case === 'stop');
  assert.deepEqual(results(good).map(({ executor, passed }) => [executor, passed]),
    EXECUTORS.map((executor) => [executor, true]));
  assert.deepEqual(results(replaced).map(({ executor, problems }) => [executor, problems]),
    EXECUTORS.map((executor) => [executor, [{ step: 1, problem: 'wrong-answer' }]]));
});

type OperationReply = Extract<ConformanceReply, { kind: 'operation' }>;

function withoutStop({ kind, status, operationRef, showsResult }: OperationReply): OperationReply {
  return { kind, status, operationRef, showsResult };
}

const replyVariants: ReadonlyArray<{
  name: string;
  project: (reply: OperationReply) => OperationReply;
  passed: boolean;
}> = [
  { name: 'reports requested while running', project: (reply) => reply, passed: true },
  { name: 'rejects a host omitting stop throughout', project: withoutStop, passed: false },
  { name: 'rejects missing stop after it was visible', project: (reply) => reply.stop === 'requested' ? withoutStop(reply) : reply, passed: false },
  { name: 'rejects an undefined stop property', project: (reply) => reply.stop === 'requested' ? { ...reply, stop: undefined } : reply, passed: false },
  { name: 'rejects a stop value of the wrong type', project: (reply) => {
    if (reply.stop === 'requested') Reflect.set(reply, 'stop', 42);
    return reply;
  }, passed: false },
  { name: 'rejects completion in place of a request', project: (reply) => reply.stop === 'requested'
    ? { ...reply, status: 'cancelled', stop: 'confirmed' }
    : reply, passed: false },
];

for (const { name, project, passed } of replyVariants) {
  test(`stop conformance with a delayed provider: ${name}`, async () => {
    const observed: Array<[status: string, stop: string, storedStatus: string | undefined, storedStop: string | undefined]> = [];
    let readStoredStop: (operationRef: string) => { status: string; stop: string } | undefined;
    const host = fixtureConformanceHost(({ w }) => {
      readStoredStop = (operationRef) => w.runs.load(operationRef)?.state;
      const respond = w.response;
      w.response = () => {
        const request = w.sent.at(-1);
        return request?.method === 'POST' && request.path.endsWith('/stop')
          ? { status: 429, headers: { 'retry-after': '30' }, text: '{"code":"RATE_LIMITED"}' }
          : respond();
      };
    }, undefined, (reply, raw) => {
      if (reply.kind !== 'operation') return { reply, raw };
      if (reply.stop === 'requested') {
        const stored = readStoredStop(reply.operationRef);
        observed.push([reply.status, reply.stop, stored?.status, stored?.stop]);
      }
      return { reply: project(reply), raw };
    });
    const receipt = await runConformance(host, ABOUT);
    assert.equal(receipt.passed, passed);
    assert.deepEqual(observed, EXECUTORS.map(() => ['running', 'requested', 'RUNNING', 'requested']));
    const results = receipt.results.filter((entry) => entry.case === 'stop');
    assert.deepEqual(results, EXECUTORS.map((executor) => ({
      case: 'stop', executor, passed, problems: passed ? [] : [{ step: 1, problem: 'wrong-answer' }],
    })));
  });
}

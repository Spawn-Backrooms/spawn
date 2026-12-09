import assert from 'node:assert/strict';
import test from 'node:test';
import { nativeExecutionContext, nativeExecutionInstrumentation, withNativeCallSite } from '../src/execution-context.ts';

const flue = { instanceId: 'conv_exec_guard_1' } as never;

test('withNativeCallSite rejects reserved tool: prefix so callers cannot spoof a task call site', async () => {
  const instrumentation = nativeExecutionInstrumentation();
  await instrumentation.interceptor({ type: 'model', turnId: 't1' } as never, flue, async () => {
    for (const spoofed of ['tool:task:spoofed', 'tool:other:1', 'tool:']) {
      await assert.rejects(
        async () => withNativeCallSite(spoofed, async () => {
          return instrumentation.interceptor({ type: 'task' } as never, flue, async () => 'bypassed');
        }),
        /NATIVE_CALL_SITE_INVALID/,
      );
    }
  });
});

test('withNativeCallSite rejects non-string call-site names instead of coercing them', async () => {
  const instrumentation = nativeExecutionInstrumentation();
  await instrumentation.interceptor({ type: 'model', turnId: 't1' } as never, flue, async () => {
    for (const bad of [null, undefined, 123, { toString: () => 'summary:0' }]) {
      await assert.rejects(
        async () => withNativeCallSite(bad as never, async () => nativeExecutionContext().callSite),
        /NATIVE_CALL_SITE_INVALID/,
      );
    }
  });
});

test('nativeExecutionInstrumentation rejects malformed toolName and toolCallId that could spoof /tool:task', async () => {
  const instrumentation = nativeExecutionInstrumentation();
  const cases = [
    { toolName: 'other', toolCallId: '1/tool:task:spoofed' },
    { toolName: 'other/tool:task', toolCallId: '1' },
    { toolName: 'task:extra', toolCallId: '1' },
    { toolName: '', toolCallId: '1' },
    { toolName: 'task', toolCallId: '' },
    { toolName: 'task', toolCallId: undefined },
    { toolName: undefined, toolCallId: '1' },
  ];
  for (const op of cases) {
    await assert.rejects(
      () => instrumentation.interceptor({ type: 'tool', ...op } as never, flue, async () => {
        return instrumentation.interceptor({ type: 'task' } as never, flue, async () => 'bypassed');
      }),
      /NATIVE_CALL_SITE_INVALID/,
    );
  }
});

test('legitimate summary call site and genuine tool:task frame continue to work', async () => {
  const instrumentation = nativeExecutionInstrumentation();
  const summarySite = await instrumentation.interceptor(
    { type: 'tool', toolName: 'native_summarize_v1', toolCallId: 'call_1' } as never,
    flue,
    () => withNativeCallSite('summary:0', async () => nativeExecutionContext().callSite),
  );
  assert.equal(summarySite, 'root/tool:native_summarize_v1:call_1/summary:0');

  const taskResult = await instrumentation.interceptor(
    { type: 'tool', toolName: 'task', toolCallId: 'task_call_1' } as never,
    flue,
    () => instrumentation.interceptor({ type: 'task' } as never, flue, async () => nativeExecutionContext().callSite),
  );
  assert.equal(taskResult, 'root/tool:task:task_call_1');

  await assert.rejects(
    () => instrumentation.interceptor(
      { type: 'tool', toolName: 'native_read_v1', toolCallId: 'read_1' } as never,
      flue,
      () => instrumentation.interceptor({ type: 'task' } as never, flue, async () => 'nope'),
    ),
    /NATIVE_TASK_CALL_SITE_REQUIRED/,
  );
});

test('nativeExecutionInstrumentation snapshots operation fields once so mutating getters cannot spoof /tool:task and revoked proxies fail closed', async () => {
  const instrumentation = nativeExecutionInstrumentation();

  let idReads = 0;
  const mutatingIdOp: Record<string, unknown> = { type: 'tool', toolName: 'other' };
  Object.defineProperty(mutatingIdOp, 'toolCallId', {
    enumerable: true,
    get() {
      idReads += 1;
      return idReads <= 2 ? '1' : '1/tool:task:spoofed';
    },
  });
  await assert.rejects(
    () => instrumentation.interceptor(mutatingIdOp as never, flue, async () => {
      assert.equal(nativeExecutionContext().callSite, 'root/tool:other:1');
      return instrumentation.interceptor({ type: 'task' } as never, flue, async () => 'bypassed');
    }),
    /NATIVE_TASK_CALL_SITE_REQUIRED/,
  );
  assert.equal(idReads, 1);

  let typeReads = 0;
  const mutatingTypeOp: Record<string, unknown> = {};
  Object.defineProperty(mutatingTypeOp, 'type', {
    enumerable: true,
    get() {
      typeReads += 1;
      return typeReads <= 2 ? 'task' : 'model';
    },
  });
  await assert.rejects(
    () => instrumentation.interceptor(mutatingTypeOp as never, flue, async () => 'bypassed'),
    /NATIVE_TASK_CALL_SITE_REQUIRED/,
  );
  assert.equal(typeReads, 1);

  const { proxy: revokedOp, revoke } = Proxy.revocable({}, {});
  revoke();
  await assert.rejects(
    () => instrumentation.interceptor(revokedOp as never, flue, async () => 'nope'),
    /NATIVE_CALL_SITE_INVALID/,
  );

  const throwingOp = Object.defineProperty({}, 'type', {
    enumerable: true,
    get() {
      throw new Error('boom');
    },
  });
  await assert.rejects(
    () => instrumentation.interceptor(throwingOp as never, flue, async () => 'nope'),
    /NATIVE_CALL_SITE_INVALID/,
  );
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { nativeExecutionContext, nativeExecutionInstrumentation, withNativeCallSite } from '../src/execution-context.ts';

const flue = { instanceId: 'conv_exec_task_callsite' } as never;

test('a task operation inside a named segment of the task tool is accepted', async () => {
  const instrumentation = nativeExecutionInstrumentation();
  const result = await instrumentation.interceptor(
    { type: 'tool', toolName: 'task', toolCallId: 'task_call_1' } as never,
    flue,
    () => withNativeCallSite('dispatch:0', async () =>
      instrumentation.interceptor({ type: 'task' } as never, flue, async () => nativeExecutionContext().callSite)),
  );
  assert.equal(result, 'root/tool:task:task_call_1/dispatch:0');
});

test('a task operation inside a different tool nested in the task tool is still refused', async () => {
  const instrumentation = nativeExecutionInstrumentation();
  await assert.rejects(
    () => instrumentation.interceptor(
      { type: 'tool', toolName: 'task', toolCallId: 'task_call_1' } as never,
      flue,
      () => instrumentation.interceptor(
        { type: 'tool', toolName: 'native_read_v1', toolCallId: 'read_1' } as never,
        flue,
        () => withNativeCallSite('dispatch:0', async () =>
          instrumentation.interceptor({ type: 'task' } as never, flue, async () => 'nope')),
      ),
    ),
    /NATIVE_TASK_CALL_SITE_REQUIRED/,
  );
});

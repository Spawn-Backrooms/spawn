import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runConversationConformance } from './conversation-conformance.mjs';

// The first case opens by checking that A discovers B's exact target. A host
// that answers with a lookalike target must fail that check: an extra
// undefined-valued field is not the same target, and NaN is not the null the
// target carries. Comparing JSON.stringify copies equated both pairs
// (undefined keys are dropped, NaN serializes as null), so these hosts
// passed the discovery check and only failed later, if at all.
function hostAnswering(listedTarget) {
  return () => ({
    targets: { a: { id: 'a' }, b: { id: 'b', parent: null }, b_private: { id: 'bp' }, missing: { id: 'm' } },
    pageSize: 4,
    call(who, tool) {
      if (tool === 'spawn_list_conversation_targets') return { targets: [{ target: listedTarget, label: 'B' }] };
      throw Error('STOP_AFTER_DISCOVERY');
    },
    close() {},
  });
}

for (const [name, listed] of [
  ['an extra undefined-valued field', { id: 'b', parent: null, extra: undefined }],
  ['NaN where the target carries null', { id: 'b', parent: NaN }],
]) {
  test(`conformance discovery rejects a target with ${name}`, () => {
    const [first] = runConversationConformance(hostAnswering(listed));
    assert.equal(first.id, 'two-project-flow');
    assert.equal(first.ok, false);
    assert.match(first.detail, /a discovers b as a public target/);
  });
}

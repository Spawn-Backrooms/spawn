import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { A, B, C, openFixtureWorkbench } from './fixture-host.mjs';
import { isCliEntry } from '../../examples/bull-commission/cli-entry.mjs';

export function runDemo({ keep = false, openWorkbench = openFixtureWorkbench, tmpBase = tmpdir(), log = console.log } = {}) {
  const dir = mkdtempSync(join(tmpBase, 'spawn-offline-demo-'));
  let host;
  let completed = false;
  let summary;
  let failure;
  let failed = false;
  try {
    host = openWorkbench(dir);
    const a = () => host.ws(A).conversation;
    const b = () => host.ws(B).conversation;
    const request = host.msg(A, B, 'demo-original', 'demo', null, 'Check the selected evidence.');
    const original = a().enqueue(request, host.who(A).user);
    const lease = a().claim(host.who(A).service);
    a().assertLease(lease, host.who(A).service);
    // Commit at the recipient, intentionally drop the response at the sender.
    b().receive(lease.packet, host.who(A).service);
    const before = host.worker.snapshot();
    host.reopen();
    const recovered = host.worker.reconcileConversation(A, original.original_id, host.who(A).user);
    const reply = b().enqueue(host.msg(B, A, 'demo-reply', 'demo', original.original_id, 'The original evidence is retained.'), host.who(B).user);
    host.worker.tick();
    const read = a().read(reply.original_id, host.who(A).user);
    const research = host.ws(A).research.transport.append(host.research(A, C, 'demo-research'), host.who(A).user);
    const researchLease = host.ws(A).research.claim(host.who(A).service);
    host.ws(A).research.assertLease(researchLease, host.who(A).service);
    host.ws(C).research.transport.receive(researchLease.packet, host.who(A).service);
    host.reopen();
    const researchRecovered = host.worker.reconcileResearch(A, research.delivery_id, host.who(A).user);
    const researchStatus = host.ws(A).research.transport.status(research.delivery_id, host.who(A).user);
    const uncertain = a().enqueue(host.msg(A, B, 'demo-unresolved', 'second'), host.who(A).user);
    a().claim(host.who(A).service);
    a().cancel(uncertain.original_id, host.who(A).user);
    const absent = host.worker.reconcileConversation(A, uncertain.original_id, host.who(A).user);
    const drained = host.worker.drain();
    summary = {profile:'local-synthetic-only',original,unresolvedBeforeRecovery:before.unresolved,recovered,reply:read.text,researchStatus:researchStatus.state,researchAttempts:researchStatus.attempts,researchRecovered,absent,drain:drained,retainedDirectory:keep?dir:null};
    log(JSON.stringify(summary,null,2));
    completed = true;
  } catch (error) {
    failure = error;
    failed = true;
  }
  // Cleanup must run even when close() throws (a workspace close failure
  // surfaces from the fixture host): a throwing close in a finally block
  // skipped the removal below, leaking the temp directory despite keep=false
  // and masking the demo's own error. The first failure wins.
  try { host?.close(); } catch (error) { if (!failed) { failure = error; failed = true; } }
  if (!keep || !completed) {
    try { rmSync(dir,{recursive:true,force:true}); } catch (error) { if (!failed) { failure = error; failed = true; } }
  }
  if (failed) throw failure;
  return summary;
}


if (isCliEntry(import.meta)) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--keep')) {
    throw Error('Usage: node protocol/workbench/demo.mjs [--keep]');
  }
  runDemo({ keep: args.length === 1 });
}

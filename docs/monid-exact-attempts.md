# Monid exact attempts and recovery (M06)

Spawn issue: [#1127](https://github.com/Spawn-Backrooms/spawn/issues/1127). Builds on [room admission](monid-room-admission.md) (M03) and [spending limits](monid-spending-limits.md) (M05).
Implementation: `agents/backroom-runtime/src/monid-original-store.ts` and `recover` in `monid-admission.ts`. Tests: `agents/backroom-runtime/tests/monid-exact-attempts.test.ts`.

A paid request is stored exactly as it will be sent, before it is sent. If the process dies or the reply is lost, the store does not guess whether the tool ran. Nothing is mounted, and no endpoint is qualified for recovery.

## Identity

One original is one attempt at one operation: owner, room, stage, `operationId`, `attempt`. The idempotency key is a digest of those and the tenant, so a retry of the same attempt always has the same key. Two identical requests that are both meant need two operation ids.

Asking for the same attempt again is refused with `MONID_ALREADY_CLAIMED`. Asking for it with a different input, route, workspace, account, payer or tenant is refused with `MONID_OPERATION_REUSED`. The entry point is not part of the identity, so a native agent and a connected agent converge on one attempt. If the stage or room has no money left for the new request, it is refused with `MONID_BUDGET_INSUFFICIENT` before the duplicate is noticed.

## States

| State | Meaning | Money |
| --- | --- | --- |
| `claimed` | Stored. A worker may be sending it. | Held |
| `unknown` | It may have run. No run id is known. | Held |
| `acknowledged` | Monid returned a run id. | Held until the final cost is known |
| `rejected` | Monid refused the only send, so nothing ran. | Freed |

The issue names a `submitted` state. This store has none, because a process cannot record the moment a request leaves. `claimed` therefore already means "may have been sent". A run Monid reports as blocked or failed has a run id, so it is `acknowledged`; M07 reads its status.

Only 400, 401, 402, 403, 404, 410 and 429 count as a refusal, and only when they answer the first and only send. 409, 422, every 5xx, a timeout, and an unreadable reply leave the original `unknown`. That a listed status always means nothing ran is read from Monid's documentation as recorded in M02, not observed.

## Recovery

`recover(principal, originalId)` repeats the stored request with its stored key. If Monid has the run, it returns it. If the first send never left, the repeat is the first real run. The two cannot be told apart beforehand, so recovery needs everything a new run needs:

- the caller may reconcile this original;
- current authority still matches the digest it was admitted under, checked again in the transaction that takes it over;
- a current `spawn.monid-replay-qualification.v1` for the endpoint and adapter revision;
- no other worker holds the lease;
- the replay window is open.

If any of these fails, the original stays as it was and its money stays held. After a revocation or a workflow change an unknown original cannot be recovered this way. It waits for a person or for reconciliation (M12).

The outcome is stored first. Then the caller sees what `authorizeReconciliation` allows after the call: the result, status and cost only, or a refusal whose effect is `unknown`.

Monid keeps a key for seven days. Recovery stops one hour before that, so a slow repeat cannot arrive after the key is forgotten and start a second run. The run id of an acknowledged original has no such limit. `unresolved()` lists what still needs attention and marks what is past the window.

## Workers

A claim gives a lease and a fence number. A worker sends only if its whole timeout still fits in the lease, and records only if its fence is still current. A replaced worker gets `MONID_SUPERSEDED_WORKER` and changes nothing. The lease must be longer than the gate's timeout; the defaults are 120 and 30 seconds.

## New attempts and fallbacks

`attempt: 1` is allowed only when attempt 0 is `rejected`, within the room's `maxAttempts`. Each attempt has its own original, key, reservation and authority check.

A different paid operation at the same stage may be a fallback for one whose outcome is unknown. The authority's `budget.onUnresolved` decides: `hold` refuses it with `MONID_ATTEMPT_UNRESOLVED`, and `allow-new-liability` accepts that both may be paid. The hold applies only after the first worker has finished or lost its lease, so two operations started together at one stage both run.

## Endpoint evidence

The replay qualification names a reviewer, an evidence reference and an expiry. It has two separate answers:

- `hostedReplay: returns-original`: Monid returns the first run for a repeated key;
- `upstream`: whether the tool behind Monid can still repeat its effect when Monid retries it.

Only the first is required, because Spawn's repeat stops at Monid. The second is disclosed and never treated as exactly-once.

## What the host must supply

Construct `MonidOriginalStore` on the same SQLite database as the `MonidBudgetLedger` and the authority records. `authorityIsCurrent` is called inside the transaction and must be synchronous. In a Durable Object, `transaction` is `storage.transactionSync`.

## What is and is not proven

Proven on fixtures, against a simulated provider that keeps one run per key for seven days: one execution and one charge after the process dies at each of eleven points in a run and nine in a recovery; refusal of a repeat outside the window, without evidence or without authority; fencing; and the fallback rule.

Not proven:

- No live Monid call has been made. Key behaviour, the seven-day window and the refusal statuses come from issue #1127 and the M02 notes on Monid's documentation, which could not be opened from here.
- No endpoint has replay evidence, so `recover` refuses for every real endpoint today.
- Exactly-once execution by the upstream tool is not claimed.
- The store was tested on `node:sqlite`, not inside a Durable Object.

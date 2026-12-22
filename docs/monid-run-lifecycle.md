# Monid long runs and stopping (M07)

Spawn issue: [#1128](https://github.com/Spawn-Backrooms/spawn/issues/1128). Builds on [exact attempts](monid-exact-attempts.md) (M06).
Implementation: `agents/backroom-runtime/src/monid-run-lifecycle.ts`. Tests: `agents/backroom-runtime/tests/monid-run-lifecycle.test.ts`.

A run that Monid accepted is followed to its end by a scheduler, with no agent session open and no second start. Nothing is mounted.

- `reduceMonidRun` is the only place a run changes. It is pure.
- `MonidRunStore` keeps the state and the time of the next check. `MonidOriginalStore` calls its `track` in the transaction that records the run id, so an acknowledged run cannot be left unfollowed.
- `MonidRunDriver` does the checks and stops. The host calls `tick()` at `nextWakeMs()`, for example from a Durable Object alarm.

## Four separate facts

| Fact | Values |
| --- | --- |
| What the provider says | `READY`, `RUNNING`, `STOPPING`, then one of `COMPLETED`, `FAILED`, `BLOCKED`, `STOPPED`, `TIMED_OUT` |
| The stop | `none`, `requested`, `accepted`, `unsupported`, `refused`, `unanswered`, `confirmed`, `too-late` |
| The bill | Monid's reported cost, or none reported |
| Use by the room | Not taken, or taken once with one disposition |

## State table

| Report | From an active status | From an ended status |
| --- | --- | --- |
| Same or later active status | Moves to it | Ignored |
| Earlier active status | Ignored | Ignored |
| An ended status | Ends there | Same: nothing. Different: the first is kept and flagged `conflicting-status` |
| A failed check | Status unchanged, checked again later | Status unchanged |

Repeated and reordered reports give the same result.

## Checks

The wait starts at 2 seconds and doubles to 5 minutes, starting over when the status changes. A longer `Retry-After` is honoured up to one hour. A check that never comes back is made again after 2 minutes. Checks stop after 2,500 and the run is flagged `checks-exhausted`; `recheck` starts them again. Five failed checks in a row, or passing the stage's deadline, flags the run and checking continues. The next good check clears `check-failing`.

`needsAttention()` lists every flagged run for a person or for M12. Nothing here sends a notification.

## Stopping

`stop` needs `authorizeStop`. The request is stored before it is sent, so it survives a crash. It has its own times, apart from the checks, and runs out separately from them.

- With no answer it is tried again after 15 seconds, then twice as long each time up to 15 minutes. After ten tries, about an hour, it is `unanswered` and flagged `stop-unanswered`.
- A longer `Retry-After` is honoured up to one hour, also when someone asks again.
- Tries are made as the person who asked last.
- After `unanswered` or `refused` a person may ask again, and it starts over. `unsupported` is final.
- An answer starts the checks again if they had run out, because only a check can show how the run ends.

- Only a `STOPPED` report confirms a stop. An accepted request, a local timeout or a passed deadline does not.
- An endpoint reviewed as `unsupported` is not called. The answer says so, and the run is followed to its end.
- If the run ends another way after a stop was asked for, the stop is `too-late`. The cost is kept and the output is not used.

A run whose id is not known yet cannot be stopped (`MONID_RUN_IDENTITY_UNKNOWN`).

## The bill

A reported cost is recorded once. A different later cost is flagged and does not replace it. No reported cost is not zero: the run is flagged `cost-unreported`. The M02 adapter reads a cost only from `COMPLETED`, so every other ending is flagged.

The reservation stays held in every case. Settling it needs billing evidence, which is M12.

## Handing the result to the room

`take(originalId)` answers once. The host calls it inside the transaction that moves the stage.

| Disposition | When |
| --- | --- |
| `ready-for-review` | Completed without a provider error, no stop asked for, and the room's work is still current. This is not acceptance |
| `superseded` | The workflow or stage changed, or access was revoked, at any time before `take` |
| `cancelled` | A stop was asked for |
| `provider-error` | Completed, but the tool behind Monid failed |
| `not-completed` | Failed, blocked, stopped or timed out |

`result-unavailable` means the output is withheld from the scheduler's principal, too large to store (1 MB), or in conflict. The run is not marked as taken.

`MonidAdmissionGate.run` still returns a quick result directly to the agent that asked. That is information for the agent. Only `take` may move a stage.

## Webhooks

Not supported. A webhook would become one more `observed` event, but only after its signature, account, tenant and run are verified. No verification contract for Monid webhooks is known here.

## What is and is not proven

Proven on fixtures: the full state table, every order of a run's reports, restart and lost checks, stop races, late results, and one use per result.

Not proven:

- No live Monid run has been followed. This is a fixture-only boundary.
- The store was tested on `node:sqlite`, not with a Durable Object alarm.
- Monid's real run times, rate limits and stop behaviour have not been observed.
- Resource cleanup after a stop is M11's work.

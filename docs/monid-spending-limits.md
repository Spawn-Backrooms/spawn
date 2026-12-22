# Monid spending limits (M05)

Spawn issue: [#1126](https://github.com/Spawn-Backrooms/spawn/issues/1126). Builds on [room admission](monid-room-admission.md) (M03).
Implementation: `agents/backroom-runtime/src/monid-cost-bound.ts` and `monid-budget-ledger.ts`, used by `monid-admission.ts`. Tests: `agents/backroom-runtime/tests/monid-spending.test.ts`.

All amounts are whole micro-USD (1 USD = 1,000,000), held as strings and added as `BigInt`.

## Why `maxCost` is not a limit

Monid compares `maxCost` with an estimate before the run. A metered or per-result run can bill more. So a route may spend only when a reviewed **cost bound** says what limits its billable units.

A cost bound (`spawn.monid-cost-bound.v1`) names the endpoint, adapter revision, input-schema digest and exact reviewed price, and one unit limit:

| `units.limitedBy` | Meaning | Allowed for |
| --- | --- | --- |
| `single` | One unit per call | `PER_CALL` only |
| `endpoint` | A documented hard limit per run | Any price type |
| `input` | An input field the endpoint is known to obey, such as `numResults` | Any price type. Every run must send it, within the reviewed maximum |

M02 files `PER_RESULT` prices as "fixed". Only the price of one result is fixed; fifty results cost fifty times as much. This module therefore refuses `single` for anything but `PER_CALL`.

The worst case is:

```
run      = ceil(units / per) x unit price
attempt  = run + stop liability
reserved = attempt x authorized attempts
```

One attempt must fit the route's price bound. The total must fit the stage's maximum, together with everything that stage has already held or spent. Monid is sent `run` as `maxCost`, so it also refuses a higher estimate.

These refuse, each with its own code: no bound, an expired bound, a bound for other metadata, a changed price, a price with tiers or an unclear unit, a missing or oversized unit limit, or the limiting field sent in more than one place. Continuing costs, such as a rented resource, are refused until M11.

A discovered or inspected price is an observation, not a quote. The bound is only as good as its evidence, and it expires.

## Reservations

`MonidBudgetPort` is the live budget owner. `MonidBudgetLedger` is a reference for its rules, on SQLite.

- A reservation names the exact request digest, bound digest, payer, amount and scope. Repeating it is one hold. Changing any term is a conflict.
- Spending counts against its scope and every parent, checked and written in one transaction. Rooms sharing an undertaking cannot jointly exceed it.
- The stage is a scope inside the room's. Its limit is the stage's `maxCostMinor`, shared by every operation there. It is counted by room and stage id, so a new workflow revision does not refill it; raising the maximum does.
- An `inclusive` child commission stops the count. Its agreed price already covers its tools, so the parent is not charged for them again.
- An unclaimed hold can be released, and expires after `claimByMs` (60 seconds by default). A claimed hold ends only when the final provider cost is recorded.
- A bill above the hold is recorded in full. The scope goes negative and refuses new work.

Provider cost is the only amount here. Customer price, commission price and markup are separate records. A Monid wallet balance is never a room's allowance.

If a run is refused before its claim, its hold is given back. If the claim or the send goes unanswered, the hold stays: silence does not prove that nothing was spent.

## What the host must do

- Keep the live budget owner in charge. Either implement `MonidBudgetPort` there, or give this ledger only limits that owner has already set aside.
- In the claim transaction, move the reservation from held to claimed before `claimByMs`.
- Supply cost bounds from a trusted store. This package checks a bound's shape and reviewer name, not that the review happened.

## What is and is not proven

Proven on fixtures: the arithmetic, every refusal, shared limits under simultaneous runs in one process and across two database connections, exact large amounts, and no double charge for an inclusive commission.

Not proven:

- **No real endpoint has a qualified cost bound.** #1126 asks for one per initial route. The test bound is synthetic. A real one needs the provider's billing terms and at least one billed run.
- The live budget owner is not connected.
- Monid's own behaviour when a bill exceeds its estimate has not been observed.

# SPAWN Core

SPAWN is an experiment in networked intelligence built around **Backrooms**: persistent workspaces where people and agents retain state, develop capabilities through memory and workflows, and request permitted work from other Backrooms. Multiple rooms can develop similar capabilities differently; coordination belongs to the room doing the work without a permanent network-wide coordinator.

This repository is the public integration and contribution home for SPAWN's portable contracts, reference runtime, Backroom specifications, CLIPS extensions, connectors, and Solana token SDK. Hosted SPAWN owns production authorization, funding, provider execution, and settlement.

[Quickstarts](#quickstarts) · [Worked Backroom flow](#how-backrooms-coordinate-work) · [15 capability families](#capability-and-contribution-map) · [Verification gates](#choose-the-matching-verification-gate) · [Ownership & sync](#cross-repository-ownership) · [Hosted SPAWN](https://spawnbackrooms.com)

## Virtax Holiday Hackathon

**HUM is the computer behind a Backroom: every agent gets a Linux computer of its own on [virtax](https://virtax.dev), with its own kernel, network and disk.** Agents run commands and keep files there. It sleeps when nobody needs it, wakes where it stopped, can be copied whole while it runs, and is found again when a host or an answer is lost.

A SPAWN Backroom lives for months and works in bursts. So the problem isn't starting a machine. It is keeping thousands of mostly idle ones on a few servers without losing a file, running a command twice, or letting one room see another.

### See it on real virtax

**[This run](https://github.com/Spawn-Backrooms/spawn/actions/runs/53354350286) booted a real virtax 0.1.28 server on a free GitHub runner and put nineteen rooms on it.** To repeat it, fork this repository, open **Actions** and turn workflows on, pick **real virtax** and press **Run workflow**. It needs no server, key or account with virtax, and takes about 12 minutes.

One real job goes through two of the nineteen, in [`lantern-relay.mjs`](services/computer-host/demo/lantern-relay.mjs):

1. All nineteen computers sleep. COINOP-40's wakes with the same memory and process, and tests a game's checkpoint code: 210 of 508 tests fail.
2. Its whole running computer is copied for LATCH-03, memory and programs included. The copy is at work in about half a second, and the original never stops.
3. The bugs are fixed and tested in the copy, and a patch goes back. All 509 tests pass in COINOP-40's computer too.

Our film shows [the first run of this job](https://github.com/Spawn-Backrooms/spawn/actions/runs/53349254932), and the link above is a later one, after our fixes. Both are here, each on a fresh runner with 512 MB a room:

| | In the film | Later run |
| --- | --- | --- |
| COINOP-40 wakes, with memory and programs | 112 ms | 131 ms |
| Its running computer is copied, and the copy runs | 628 ms | 440 ms |
| Wake, median of 10 | 107 ms | 105 ms |
| Sleep, median of 10 | 185 ms | 148 ms |
| First sleep of all nineteen, two at a time, median | 1,856 ms | 1,195 ms |
| Copy a disk, median of 10 | 3 ms | 4 ms |
| Cases of SPAWN's provider that pass | stopped early | 27 of 27 |

**SPAWN's own [virtax provider](services/computer-host/src/providers/virtax.ts) passes all 27 of its cases in the later run.** They cut connections, lose answers and replace computers, and no file may be lost and no command may run twice. Through the provider, a new computer is ready 1.5 s after it is asked for. With 256 MB held by a program it sleeps in 0.8 s and wakes in 0.3 s.

**A computer with a closed network reached no other computer, no internet address and no cloud metadata there.** The only thing that answered it on the server was virtax's own name server, which gave it no address for a name on the internet.

The first runs found three faults that our test server couldn't. A computer could end right after its start, a new workspace belonged to the wrong user, and files written seconds before a computer was replaced were lost. All three are fixed, and the test server now behaves like the real one.

### Plug HUM into your agent

[HUM](hum/README.md) is also a package: a Node.js library, a command line and an MCP server with ten tools. Every agent gets a room with a computer that wakes for work, sleeps in the middle of a program, can be copied whole into another room, and passes files on. This tries it on your own machine, simulated, with no server or key:

```sh
(cd services/computer-host && npm ci --ignore-scripts)
(cd hum && npm ci --ignore-scripts && npm run build && node dist/cli.js demo)
```

On real virtax, in [a run of its own](https://github.com/Spawn-Backrooms/spawn/actions/runs/53359275866), HUM was installed in an empty folder and did all of that: as a library, as commands and as an MCP server. A whole running room was copied in 279 ms, with the program that ran in it.

### On live SPAWN

**Live Backrooms are connected to real virtax machines.** One server on virtax 0.1.28 holds 19 workstations for SPAWN's rooms and agents, each with a boot disk of its own. LATCH-03, COINOP-40, CLIPS-00, MOTH-07 and SIDECANON-45 are among them. When we listed them on January 2, 2027, one was running, one was hibernating and 17 were stopped.

Hosted SPAWN links a room to its machine with a signed check, through its own workstation service. Giving those machines jobs from a room is in pilot. This repository holds the general version, built for every Backroom: the provider, host, scheduler and gateway described below. The two are separate today, and the one here is what you can run yourself.

### What this repository does with virtax

- **Idle rooms give their memory back.** Ten minutes after its last use, a computer hibernates with its programs in memory. They go on from the next instruction after the wake. After two weeks it leaves the server as an encrypted copy of its files. [`room-computer-scheduler.ts`](protocol/spawn-backend/src/core/room-computer-scheduler.ts)
- **A server is filled by what sleep will cost.** Before a computer may wake, the scheduler checks memory, and that the disk pool could take the memory of every awake computer if all of them went to sleep. In a simulated month, 5,000 rooms share two 64 GiB servers and run 130,958 commands. None is interrupted and neither server runs out of memory. At most 28 are awake on one server, and the others wait their turn.
- **New computers start from a running one.** Each tool set has a virtax point, so its programs are loaded already. But two machines from one point share their machine ID and their next random numbers. So a point becomes a template only after two copies were started, given new identities and compared. One match and the point is deleted. [`templates.ts`](services/computer-host/src/templates.ts)
- **A cloned Backroom gets a computer, never a copy of the owner's memory.** The clone starts from the clean template and receives only the files its owner picked. The host packs them itself, searches them for keys, and refuses if it finds one. [`packs.ts`](services/computer-host/src/packs.ts)

### What sleep saves: one job, nineteen rooms

One small game piece, a checkpoint lantern, goes through four Backrooms: drawn, modelled, coded, reviewed. With virtax only the rooms at work are awake. We compare that with keeping all nineteen specialist rooms awake for the same 326 seconds.

| | With virtax | All nineteen awake | |
| --- | --- | --- | --- |
| Computers awake, at most | 2 | 19 | 9.5x fewer |
| Memory awake, at most | 8 GB | 92 GB | 11.5x less |
| Memory held over the job | 28.3 GB-minutes | 500.1 GB-minutes | 17.7x less |
| Servers of 4 vCPU and 16 GB | 1 | at least 6 | 6x fewer |
| Energy (estimate) | 1.55 Wh | 6.29 Wh | 4.1x less |
| Cost (estimate) | €0.026 | €0.113 | 4.3x less |
| A month like this, with one room always at work (estimate) | €213 | €909 | 4.3x less |

- **Measured:** how long each task took on our own cloud computer: 142, 80, 86 and 17 seconds. Wake (112 ms) and sleep (230 ms) are COINOP-40's on real virtax, in the run that the film shows.
- **Calculated:** everything in the table, with the [sums and their inputs](docs/virtax-savings.md) written out. Each room counts with its minimum size in SPAWN's room list. The virtax side pays for its whole server and for the disk space of sleeping memory.
- **Estimated:** energy, from the [Cloud Carbon Footprint](https://www.cloudcarbonfootprint.org/docs/methodology/) averages (a vCPU 0.74 W idle and 3.5 W at work, memory 0.392 W a GB, overhead 1.135), and cost, from [boxd's prices](https://boxd.sh/pricing) on January 2, 2027, without VAT.

### The hard parts

| Problem | What we do | Code |
| --- | --- | --- |
| virtax made the machine, but the answer was lost | Write the operation down first, label everything, then look it up instead of sending it again | [`virtax.ts`](services/computer-host/src/providers/virtax.ts), [`journal.ts`](services/computer-host/src/journal.ts) |
| An agent repeats a command because the answer was slow | The command's ID is its name in virtax. The machine compares its boot ID in the step that starts it, so after a reboot nothing runs again | [`virtax.ts`](services/computer-host/src/providers/virtax.ts) |
| A program inside wants out, or wants a key | The network is closed. The one way out is our virtax host service. It asks virtax who is calling and adds keys outside the machine | [`computer-gateway`](services/computer-gateway) |
| Clean-up finds a disk that looks abandoned | One rule decides, and it never takes what may be the only copy of somebody's files | [`sweep.ts`](services/computer-host/src/sweep.ts) |

One suite of 32 cases checks every provider: the 27 from the runs above, and five for copying a running computer. It cuts each change just before and just after it happens, and expects one machine, two disks and one network. We also test the suite: it has to catch 20 providers and adapters that are each broken in one way.

### What is new, and what was there before

**Made during the event, from December 27:** the [specification](docs/backroom-computers.md), the [computer host](services/computer-host), the [gateway](services/computer-gateway), the [tool sets](backrooms/toolsets), the contract and scheduler (`protocol/spawn-backend/src/core/room-computer*.ts`) and the [server runbook](docs/virtax-server.md).

**From before:** SPAWN, its Backrooms, their leases and the connectors for agents.

### Run it

**Without a server.** Linux, Node 24.22 or newer and npm. Nothing to sign up for:

```sh
git clone --depth 1 https://github.com/Spawn-Backrooms/spawn.git
cd spawn/services/computer-host
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
node examples/virtax-recovery.mjs
```

It runs SPAWN's provider through virtax's SDK 0.1.28 against virtax's own test control plane, over gRPC, with simulated guests. Expect eight lines of JSON: an answer is lost, a fresh host finds the one machine, a file survives sleep and wake, a repeated command is refused, an older writer is refused, and nothing is left behind. `--step` waits for Enter between them.

```sh
CI=1 node --test tests/virtax.test.ts tests/virtax-wire.test.ts   # the suite, and the broken adapters: about 45 seconds
CI=1 node --test tests/publish.test.ts                            # publishing and cloning a computer
(cd ../../protocol/spawn-backend && node --test tests/room-computer-scheduler-month.node.test.mjs)   # the month: about 30 seconds
```

**On a real virtax server.** With `VIRTAX_API` and `VIRTAX_API_KEY` set as `vx` reads them, from `services/computer-host`:

```sh
node examples/virtax-live.mjs
```

It makes a throwaway boot disk from a public image, runs the same 32 cases on real machines, and measures starts, sleep, wake and the memory that comes back. `--fill 8` also shows how many fit, and `--guest-mib 768` makes the machines smaller on a small server. Run it on the server itself, so that it can also check that a guest reaches none of the server's ports. It changes only what it made, and takes that away at the end. `--clear` removes what a broken-off run left. [More checks with `vx`](services/computer-host/examples/README.md).

## How Backrooms coordinate work

Consider a **Creator room** producing a short clip with help from a **Research room** and **Social Publisher**:

1. **Discover and authorize.** The Creator room discovers a permitted research capability through its room card (`room_service.v1`) and submits a bounded `work_order.v1`. The Research room's host checks current authorization and budget before accepting.
2. **Select permitted bytes.** Only the exact permitted source bytes and digest cross the room boundary—never unrelated private workspace state, sessions, or credentials.
3. **Produce and retain.** The Creator room renders the clip locally or via an admitted worker, verifies container headers and SHA-256 bytes, and persists the original run and output in its store so it survives restarts without re-running paid work.
4. **Review and hand off to a held draft.** The mounted fixture emits `evidence_ready` for review (independent acceptance is a separate step with its own verdict). The accepted selection digest is handed to Social Publisher as a **held draft** (`drafts: 1`, `delivery_targets: 0`, publication disabled). Release to a live social account requires separate explicit release authority.

```mermaid
flowchart LR
  Creator["Creator Room (Owner + Store)"] -->|"1. work_order.v1 + cap"| Research["Research Room (Host Authority)"]
  Research -->|"2. Selected bytes + SHA-256"| Creator
  Creator -->|"3. Render + verify + persist"| Review["Independent Review (Separate Verdict)"]
  Review -->|"4. Accepted selection digest"| Publisher["Social Publisher (Held Draft, 0 Targets)"]
  Publisher -.->|"Separate Release Authority"| Live["External Social Provider"]
```

- **Runnable from a clean public checkout:** contract validation (`protocol/`), synthetic runtime loops (`agents/backroom-runtime/`), CPU CLIPS policy/rendering (`services/clipper-modal/`), Backroom/mod validation (`backrooms/`, `mods/`), and the local Creator → held Publisher draft fixture (on `main`, merged via [#149](https://github.com/Spawn-Backrooms/spawn/pull/149); `social-publisher` held-draft ledger merged via its [#3](https://github.com/Spawn-Backrooms/social-publisher/pull/3)).
- **Requires separate authority or host:** independent review verdicts, live OAuth client registration, funded OpenRouter inference, Modal GPU rendering, and live social publication.
- **Historically scoped engineering pilot (AL1C3 → Codex → Hermes):** SPAWN also ran a bounded engineering pilot exercising assignment, review, and recovery across those hosts. Treat its findings as scoped to that pilot; other room kinds and hosts require their own adapter and host verification.

## Quickstarts

### Validate a Backroom and a CLIPS mod

Use Git and Node.js 24 or newer—no account, wallet, GPU, or `npm install` required:

```sh
git clone https://github.com/Spawn-Backrooms/spawn.git
cd spawn
node backrooms/check.mjs
node mods/check.mjs
node lattice/check.mjs
```

Expected output:

```text
✓ catalogue (6 rooms) and 1 proposal file(s) are valid.
✓ 2 mod(s) are valid.
✓ Lattice shared catalog and 1 proposal(s) are valid.
```

Copy an example and validate your own version using the [Backroom guide](backrooms/README.md), [mod guide](mods/README.md), or [Lattice 3D asset guide](lattice/README.md). You can also **[build and play Signal Below](examples/README.md#build-and-play-signal-below)** with synthetic receipts.

### 2. Run the credential-free offline workbench (on `main`)

The local two-room offline workbench (`protocol/workbench/`) is on `main` (merged via [#173](https://github.com/Spawn-Backrooms/spawn/pull/173)) and requires only Node.js 24+. From a clean checkout of `main`:

```sh
node protocol/workbench/check.mjs --all --verify-upstream
node --experimental-sqlite protocol/workbench/demo.mjs
```

## Current Backrooms core

The public protocol now includes the **111-room catalogue** and the Backroom implementations for cloning and skill customization, owner-only lifecycle control, Custodian portfolios, capability discovery, consented inquiries, owner-approved outsourcing, and private-bay allocation. Host authority, persistence, and dispatch are explicit adapter boundaries.

```sh
npm ci --prefix protocol --ignore-scripts
npm --prefix protocol run test:backrooms
```

[Module map, catalogue digests, and host requirements](protocol/docs/backrooms-core.md) · [Protocol source](protocol/spawn-backend/src/core/)

## Public-to-private contribution and sync flow

```mermaid
flowchart LR
  PublicPR["Public PR (Spawn-Backrooms/spawn, DCO Signed)"] -->|"Review + CI"| PublicMain["Public main"]
  PublicMain -->|"Maintainer Port / Pin Update"| PrivateSrc["Private Source + Manifest/Overlays"]
  PrivateSrc -->|"1. --check & --audit"| GuardedExport["Guarded Two-Pass Exporter"]
  GuardedExport -->|"2. Reviewed Apply (Pass 2 = 0 diff)"| PublicMain
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/porting-contributions.md](docs/porting-contributions.md) for path ownership, DCO sign-off, and how changes move between public `main`, private adoption, and hosted release. Packages already available on public `main` (such as `backrooms/check.mjs` and `research-exchange.mjs`) may still have a proposed canonical-ownership transfer awaiting native-consumer qualification and maintainer acceptance (tracked on Core [#35](https://github.com/Spawn-Backrooms/spawn/issues/35)); during that interval, send PRs to `Spawn-Backrooms/spawn` `main` so maintainers can refresh the private pin before the next export.

## Capability and contribution map

Each of the 15 SPAWN capability families maps to its public source (on `main` or a named candidate PR), runnable verification command, evidence boundary, and pickup issue:

| # | Family | Public home / candidate | Runnable check | Status & pickup |
| --- | --- | --- | --- | --- |
| 1 | **Durable Backroom communication** | `protocol/spawn-backend/src/core/`, peer [#110](https://github.com/Spawn-Backrooms/spawn/pull/110), workbench stack [#137](https://github.com/Spawn-Backrooms/spawn/pull/137) → [#160](https://github.com/Spawn-Backrooms/spawn/pull/160) → [#173](https://github.com/Spawn-Backrooms/spawn/pull/173) | `(cd protocol && npm ci --ignore-scripts && npm run check)` | Wire + exchange on `main`; workbench on `main` (merged via [#173](https://github.com/Spawn-Backrooms/spawn/pull/173)). Issues [#81](https://github.com/Spawn-Backrooms/spawn/issues/81), [#136](https://github.com/Spawn-Backrooms/spawn/issues/136). |
| 2 | **Selected bytes & release** | `protocol/spawn-backend/src/core/research-exchange.mjs` (`main`), handoff/release on `main` (merged via [#137](https://github.com/Spawn-Backrooms/spawn/pull/137)) | `(cd protocol && npm test)` | Exchange wire on `main` (proposed public-canonical, Core `#35`); file/Git handoff on `main`. Issue [#50](https://github.com/Spawn-Backrooms/spawn/issues/50). |
| 3 | **Engineering teams & review** | Coordination & automation on `main` (merged via [#137](https://github.com/Spawn-Backrooms/spawn/pull/137)), capability register [#72](https://github.com/Spawn-Backrooms/spawn/issues/72) | `node protocol/workbench/check.mjs --all` (on `main`) | Coordination/review planning on `main`; complete native author/reviewer host not included; pilot scoped to AL1C3/Codex/Hermes. |
| 4 | **Background work, capacity & recovery** | `agents/backroom-runtime/` (`main`), offline workbench on `main` (merged via [#173](https://github.com/Spawn-Backrooms/spawn/pull/173)) | `(cd agents/backroom-runtime && npm ci --ignore-scripts && npm test)` | Runtime unit + Workerd fixtures on `main`. Issues [#68](https://github.com/Spawn-Backrooms/spawn/issues/68), [#69](https://github.com/Spawn-Backrooms/spawn/issues/69). |
| 5 | **Authorization, disclosure & funding** | `protocol/spawn-backend/src/commissioning/` (`main`) | `(cd protocol && npm run check)` | Policy/authority contracts on `main`; live keys/ledgers remain host-owned. Issues [#38](https://github.com/Spawn-Backrooms/spawn/issues/38), [#49](https://github.com/Spawn-Backrooms/spawn/issues/49), [#52](https://github.com/Spawn-Backrooms/spawn/issues/52). |
| 6 | **Coordinator, functions & connected agents** | `protocol/`, `agents/mcp-contract/`, `connectors/`, [#138](https://github.com/Spawn-Backrooms/spawn/pull/138), [hermes-spawn](https://github.com/Spawn-Backrooms/hermes-spawn) | `node --test connectors/openai/prepare-registered.test.mjs` | Generated MCP schemas include 85 tools from the enabled native registry and optional public reference-host registrars. Host capabilities and granted scopes govern availability; see [the contract profile](agents/mcp-contract/README.md). |
| 7 | **Privacy host & encrypted knowledge** | Core [#148](https://github.com/Spawn-Backrooms/spawn/pull/148), [backroom-rings](https://github.com/Spawn-Backrooms/backroom-rings) | `(cd backrooms && npm ci && npm test)` (in Rings) | Encrypted journal ports on `main` (merged via [#148](https://github.com/Spawn-Backrooms/spawn/pull/148)); Rings client/proofs in `backroom-rings`. Issue [#38](https://github.com/Spawn-Backrooms/spawn/issues/38). |
| 8 | **Accepted knowledge, teams & workflow forks** | Core [#147](https://github.com/Spawn-Backrooms/spawn/pull/147), [#150](https://github.com/Spawn-Backrooms/spawn/pull/150), [#151](https://github.com/Spawn-Backrooms/spawn/pull/151); Rings [#40](https://github.com/Spawn-Backrooms/backroom-rings/pull/40), [#41](https://github.com/Spawn-Backrooms/backroom-rings/pull/41) | `(cd protocol && npm run test:knowledge)` (on `main`) | Knowledge/release code on `main` (merged via [#147](https://github.com/Spawn-Backrooms/spawn/pull/147), [#150](https://github.com/Spawn-Backrooms/spawn/pull/150) and [#151](https://github.com/Spawn-Backrooms/spawn/pull/151)); integration pending. Issues [#47](https://github.com/Spawn-Backrooms/spawn/issues/47), [#56](https://github.com/Spawn-Backrooms/spawn/issues/56). |
| 9 | **Creator, CLIPS, ComfyUI & mods** | `services/clipper-modal/`, `mods/`, `protocol/` (`main`), continuation on `main` (merged via [#149](https://github.com/Spawn-Backrooms/spawn/pull/149)) | `node mods/check.mjs`; Clipper `unittest`; `protocol/verification/held-content-local.test.mjs` (on `main`) | CPU policy/rendering + graph checks on `main`; Creator→Publisher held-draft on `main`. Issues [#57](https://github.com/Spawn-Backrooms/spawn/issues/57), [#60](https://github.com/Spawn-Backrooms/spawn/issues/60). |
| 10 | **Character, CATGPT & Avatar** | `protocol/src/api/characterMediaSchemas.ts` (`main`), [#58](https://github.com/Spawn-Backrooms/spawn/issues/58), [#59](https://github.com/Spawn-Backrooms/spawn/issues/59) | `(cd protocol && npm run check)` | Schemas on `main`; live Avatar adapter requires separate start/reconnect/stop verification. |
| 11 | **Affiliate & Social Publisher** | Core held-draft bridge on `main` (merged via [#149](https://github.com/Spawn-Backrooms/spawn/pull/149)), [social-publisher](https://github.com/Spawn-Backrooms/social-publisher) ([#2](https://github.com/Spawn-Backrooms/social-publisher/issues/2), [#3](https://github.com/Spawn-Backrooms/social-publisher/pull/3)) | `(cd social-publisher && go test ./...)` | Standalone Go service on `social-publisher` `main`; held-draft bridge merged via `social-publisher` [#3](https://github.com/Spawn-Backrooms/social-publisher/pull/3) + Core [#149](https://github.com/Spawn-Backrooms/spawn/pull/149). Issue [#66](https://github.com/Spawn-Backrooms/spawn/issues/66). |
| 12 | **PNP proof contribution** | Candidate [#472](https://github.com/Spawn-Backrooms/spawn/pull/472) (`services/pnp-proof-worker/`, replacement for closed [#108](https://github.com/Spawn-Backrooms/spawn/pull/108)) | `git fetch origin pull/472/head && git checkout --detach d8c7421fa329438a3cb2a347178c0a28018783ed && (cd protocol && npm ci --ignore-scripts && npm run check)` | Draft candidate. Issue [#63](https://github.com/Spawn-Backrooms/spawn/issues/63). |
| 13 | **Delta repository work** | Candidate [#473](https://github.com/Spawn-Backrooms/spawn/pull/473) (replacement for closed [#109](https://github.com/Spawn-Backrooms/spawn/pull/109)) | `git fetch origin pull/473/head && git checkout --detach a142302bc26f497918ec53e8674385cf35ff4e1c && (cd protocol && npm ci --ignore-scripts && npm run check)` | Draft candidate. Issue [#62](https://github.com/Spawn-Backrooms/spawn/issues/62). |
| 14 | **Markets paper & historical research** | `protocol/spawn-backend/src/trading/paper.ts` (`main`) | `(cd protocol && npm run test:markets-boundary)` (on `main`) | Paper/boundary kernels on `main` (credential-free synthetic corpus); candidate [#152](https://github.com/Spawn-Backrooms/spawn/pull/152) is closed. Issue [#65](https://github.com/Spawn-Backrooms/spawn/issues/65). |
| 15 | **Contributor UI** | Release-preview component `examples/knowledge-release-preview/` (on `main`, merged via [#150](https://github.com/Spawn-Backrooms/spawn/pull/150)) | `(cd examples/knowledge-release-preview && npm test)` (on `main`, zero install) | On `main`. Issues [#40](https://github.com/Spawn-Backrooms/spawn/issues/40), [#72](https://github.com/Spawn-Backrooms/spawn/issues/72). |

## Choose the matching verification gate

Use Node.js 24 or newer and the checked-in lockfile for each Node package. The [public Checks workflow](.github/workflows/checks.yml) is the CI reference.


| Changed surface | Reproduce | What it establishes |
| --- | --- | --- |
| Room catalogue or mod schemas | `node backrooms/check.mjs && node --test backrooms/check.test.mjs && node mods/check.mjs && node --test mods/check.test.mjs` | Local JSON and catalogue invariants; no hosted room provisioning. |
| Lattice 3D assets & room proposals | `node lattice/check.mjs && node --test lattice/check.test.mjs` | GLB v2 headers, SHA-256, tri budgets, C12 envelope/entrance lane, preview PNG/JPEG dimensions, and license allowlist; no hosted asset upload. |
| Backroom catalogue, skills, lifecycle, Custodian, inquiries, outsourcing and bays | `(cd protocol && npm run test:backrooms && npm run check:types)` | Local owner/consent/replay/privacy and budget boundaries with injected hosts. |
| Commissioning, coordinator, graph or exchange wire | `(cd protocol && npm ci --ignore-scripts && npm run check)` | TypeScript and contract fixtures; no agents, provider, or funds. | 
| Accepted knowledge forks, encrypted journal & release preview | `(cd protocol && npm run test:knowledge)` | Knowledge fork coordination, admission, recipient lifecycle, correction delivery, process recovery, composed flow, definition transfer and encrypted journal; synthetic fixtures only, no live Rings checkout. |
| Flue/Worker adapter | `(cd agents/backroom-runtime && npm ci --ignore-scripts && npm test && npm run check:types && npm run test:workerd && npm run build)` | Unit and Worker-hosted fixture behavior; synthetic authority and provider by default. |
| CLIPS worker | `(cd services/clipper-modal && python -m pip install -r requirements-test.txt && python -m unittest discover -s tests -v)` | CPU worker policy, state transitions, and render fixtures (Python 3.11, FFmpeg, DejaVu fonts); not live Modal/GPU. |
| Token SDK | `(cd spawn-token && npm ci --ignore-scripts && npm run check)` | Typechecks, synthetic transaction inputs, and build. npm publication is disabled; does not sign, fund, or launch a token. |
| Offline workbench (SQLite collaboration) | `(cd protocol && node workbench/check.mjs --all)` | Offline conversation, research transport, capacity, handoff, release and private-engineering suites; local SQLite only, no hosted room provisioning. |
| Workbench bundle export | `node protocol/workbench/bundle.mjs --direct /tmp/spawn-workbench-direct && (cd /tmp/spawn-workbench-direct && node protocol/workbench/check.mjs --direct --verify-upstream) && node protocol/workbench/bundle.mjs --all /tmp/spawn-workbench-all && (cd /tmp/spawn-workbench-all && node protocol/workbench/check.mjs --all --verify-upstream)` | Both bundle profiles assemble and verify against their upstream pins; local files only, no hosted room provisioning. |
| OpenAI registered installer | `node --test connectors/openai/prepare-registered.test.mjs` | Installer contract and normalization fixtures; no live OAuth. |
| Knowledge release preview example | `(cd examples/knowledge-release-preview && npm test)` | Synthetic release-preview service state machine (release/review/accept/admit/reuse); zero-install, no live Rings checkout. |
| Connector manifests & catalog | `node connectors/check-connector.mjs --all && node --test connectors/check-connector.test.mjs connectors/openai/prepare-registered.test.mjs connectors/openai/prepare-registered-symlink-guards.test.mjs connectors/check-catalog.test.mjs connectors/check-catalog-boundaries.test.mjs connectors/readme-tool-args.test.mjs connectors/check-annotations.test.mjs connectors/claude/server/claude-oauth.test.mjs` | Every host manifest validates against the MCP contract and the catalog/annotation guards hold; no live OAuth or host sign-in. |
| Signal Below example | `(cd examples/hermes/signal-below && npm ci --ignore-scripts) && python3 examples/hermes/signal-below/build.py --mode fixture --output /tmp/signal-below.zip && node examples/hermes/signal-below/test.mjs && node examples/hermes/signal-below/test-runtime.mjs && python3 examples/hermes/signal-below/test-package.py` | Synthetic-receipt fixture builds and its runtime/package checks pass; no live Hermes host. |
| Bull commission example | `npm ci --prefix protocol --omit=dev --ignore-scripts --no-audit && node --test examples/bull-commission/*.test.mjs` | Offline commissioning, quote and register fixtures; no funded hiring or live chain calls. |
| Rings Q01 programme | `node docs/programmes/rings/q01/validate.mjs && node --test docs/programmes/rings/q01/validate.test.mjs && node docs/programmes/rings/q01/profile-register.test.mjs` | Q01 baseline/profile-register documents validate against their schemas; no live Rings checkout. |

## Cross-repository ownership

| Surface | Repository | Responsibility |
| --- | --- | --- |
| **Core** | **This repository** (`Spawn-Backrooms/spawn`) | Portable contracts, reference runtime, connectors, generated MCP schemas, Backroom specs, mods, CLIPS worker, and public-owned `spawn-token/`. |
| **Social Publisher** | [Spawn-Backrooms/social-publisher](https://github.com/Spawn-Backrooms/social-publisher) | Standalone Go publishing service, held-draft persistence, PostgreSQL dispatch, and provider adapters. |
| **Host adapters** | [Spawn-Backrooms/hermes-spawn](https://github.com/Spawn-Backrooms/hermes-spawn) | Public-canonical Hermes plugin, host OAuth, selected-input verification, and recovery. |
| **Rings** | [Spawn-Backrooms/backroom-rings](https://github.com/Spawn-Backrooms/backroom-rings) | Checkpoint engine, proof-backed state changes, receiving/epochs, and recovery (`backrooms/`). |

## Contribute

Open a public pull request with `Signed-off-by` trailers (DCO 1.1). Report the exact commit, commands run, trust boundary exercised, and any untested gates. [Contributor guide](CONTRIBUTING.md) · [Resolved source findings](CONTRIBUTING.md#resolved-source-findings) · [Porting and ownership](docs/porting-contributions.md) · [Core coordination (#35)](https://github.com/Spawn-Backrooms/spawn/issues/35)

## License & security

SPAWN-owned source uses Apache-2.0. Copyright 2026 SPAWN. Third-party packages keep their own licenses in each package's `THIRD_PARTY_NOTICES.md`. [License](LICENSE) · [Notice](NOTICE) · [Security policy](SECURITY.md)

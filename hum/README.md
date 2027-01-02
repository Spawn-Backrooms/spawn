# HUM

The Backrooms are infinite. Our servers aren't.

HUM is an autonomous computer for agent swarms, built on [virtax](https://virtax.dev). Every agent gets a room with a real computer that wakes for work, sleeps mid-program when idle, copies whole into another room, and passes files on.

![HUM swarm lifecycle](assets/hum-flow.svg)

## Install

Requires **Node.js 24 or newer** (HUM checks the Node version first and exits with one line if it is older). `@spawn-backrooms/hum` is not on npm yet; install and run it from this repository:

```sh
git clone --depth 1 https://github.com/Spawn-Backrooms/spawn.git
cd spawn/services/computer-host && npm ci --ignore-scripts
cd ../../hum && npm ci --ignore-scripts && npm run build
node dist/cli.js demo
```

To put `hum` on your `PATH`, run `npm link` from `spawn/hum`, or pack and install the tarball into another folder (using `./node_modules/.bin/hum`):

```sh
cd spawn/hum && npm pack
npm install /path/to/spawn/hum/spawn-backrooms-hum-0.1.0.tgz
```

Common CLI commands once `hum` is on your `PATH` (every command supports `--json` and `--help`):

```sh
hum rooms                              # list rooms, state, memory
hum run coder -- node --test           # stream output, return command exit code
hum put coder ./app.js                 # copy a file into /workspace
hum get coder app.js                   # read a file from /workspace
hum sleep coder && hum wake coder      # hibernate and wake, printing real ms
hum copy coder reviewer                # copy a whole running computer
hum pass reviewer coder fix.patch      # pass selected files between rooms
hum meter                              # memory awake now, against all rooms always on
hum doctor                             # check Node, endpoint, key, virtax, space
```

## Ten-line example

```ts
import { hum } from "@spawn-backrooms/hum";

const swarm = await hum({ endpoint, apiKey });        // real virtax. Also from HUM_ENDPOINT and HUM_API_KEY
// const swarm = await hum({ local: true });          // simulated, needs nothing

const coder = await swarm.room("coder", { image, size: "small" });
await coder.write("app.test.js", source);             // wakes it if it sleeps
const run = await coder.run("node --test");           // { code, output, ms }
await coder.sleep();

const reviewer = await swarm.copy("coder", "reviewer"); // the whole running computer: memory, files, programs
await swarm.pass("reviewer", "coder", ["fix.patch"]);   // a file goes from room to room
swarm.meter();                                          // what it costs, against always on
await swarm.close();                                    // rooms stay as they are
```

Four runnable local examples live in [`examples/`](examples/): [`first-room.mjs`](examples/first-room.mjs), [`relay.mjs`](examples/relay.mjs), [`copy-and-fix.mjs`](examples/copy-and-fix.mjs), and [`agent-loop.mjs`](examples/agent-loop.mjs).

## Plug it into your agent

`hum mcp` serves 10 tools over stdio (`hum_rooms`, `hum_run`, `hum_read`, `hum_write`, `hum_list`, `hum_sleep`, `hum_wake`, `hum_copy`, `hum_pass`, `hum_meter`). Read-only tools are marked read-only, long output is cut with a note on reading further, and no tool removes a room. Drop `"--local"` and pass `HUM_ENDPOINT` and `HUM_API_KEY` in `env` to use a real virtax server.

**Claude Code** — `.mcp.json` *(not tested in client; stdio MCP protocol tested with `@modelcontextprotocol/sdk` client)*:

```json
{
  "mcpServers": {
    "hum": { "command": "node", "args": ["/absolute/path/to/spawn/hum/dist/cli.js", "mcp", "--local"] }
  }
}
```

**Codex** — `~/.codex/config.toml` *(not tested in client; stdio MCP protocol tested with `@modelcontextprotocol/sdk` client)*:

```toml
[mcp_servers.hum]
command = "node"
args = ["/absolute/path/to/spawn/hum/dist/cli.js", "mcp", "--local"]
```

**Gemini CLI** — `~/.gemini/settings.json` *(not tested in client; stdio MCP protocol tested with `@modelcontextprotocol/sdk` client)*:

```json
{
  "mcpServers": {
    "hum": { "command": "node", "args": ["/absolute/path/to/spawn/hum/dist/cli.js", "mcp", "--local"] }
  }
}
```

**Cursor** — `.cursor/mcp.json` *(not tested in client; stdio MCP protocol tested with `@modelcontextprotocol/sdk` client)*:

```json
{
  "mcpServers": {
    "hum": { "command": "node", "args": ["/absolute/path/to/spawn/hum/dist/cli.js", "mcp", "--local"] }
  }
}
```

## What it does when a room sleeps

Calling `sleep()` — or leaving a room idle past `idleMs` (default 10 minutes; never while a command is running) — hibernates the machine in virtax. RAM and paused processes are saved to disk, freeing all live server memory.

Calling `wake()` (or running a command or file call) restores RAM and running processes in place with the same Linux boot ID (`sameBoot: true`) and reports real elapsed `ms`. Before any wake, HUM checks live memory and storage pool space. If the server is tight, HUM sleeps the longest-idle room first; if nothing can be freed, it throws `HumError` (`code: "no_space"`) with a `hint`.

Because an idle timer only lives inside a running process, CLI commands (`hum run`, `hum put`, `hum get`, `hum copy`, `hum pass`) put their room to sleep when they finish and print one line on stderr — pass `--keep-awake` to leave it awake. `hum mcp` puts its idle rooms to sleep when it closes. In the library, `swarm.close()` leaves rooms as they are.

## Copying and passing work

- **`copy(from, to)`** clones the entire running computer: live RAM, every disk, and running programs. The clone starts on its own closed network with a new machine ID. The source room and its disks are untouched.
- **`pass(from, to, paths)`** copies only the named `/workspace` paths from one room to another. Relative escapes (`..`) and symlinks leaving `/workspace` are refused.

Use `copy` when another agent needs the exact live runtime state (failing tests, warm memory, open processes). Use `pass` when only files or patches should move between rooms.

## Running on a real server

Set up one Linux x86-64 KVM server with virtax `0.1.28` using [`services/computer-host/deploy/cluster.toml`](../services/computer-host/deploy/cluster.toml) (walkthrough in [`docs/virtax-server.md`](../docs/virtax-server.md)). Point HUM at it and check readiness with `hum doctor`:

```sh
export HUM_ENDPOINT="your-virtax-endpoint"
export HUM_API_KEY="your-virtax-api-key"
node dist/cli.js doctor
```

`hum doctor` checks Node.js 24+, endpoint reachability, API key, virtax version, free memory, and disk pool space, printing a fix for anything missing. Pass any plain OCI image (such as `docker.io/library/node:24.24.0-trixie`): HUM pins its digest and prepares the `room` user and `/workspace` directory automatically on first start.

The very first room on a server takes one to two minutes, because its image is fetched and prepared. A new room from the same image then takes about two seconds. So run `hum run first -- true` once by hand before you plug HUM into an agent, whose calls may have a limit of a minute.

## Limits

- **No outbound internet by default.** Every room starts with `egress: false`. Opening specific sites per room requires `services/computer-gateway`, which HUM `0.1.0` does not wire in.
- **One server per swarm.** Multi-server room moves, `hum up`, Python bindings, published images, and per-agent keys are deferred past `0.1.0` (see [`CHANGELOG.md`](CHANGELOG.md)).
- **Observed usage only.** `meter()` reports live awake RAM and GB-minutes against always-on — never estimated dollars or power.

## Security

- **`copy()` copies live RAM.** Secrets, tokens, and keys held in memory travel with a copy. Copies stay inside one swarm; the cross-owner rule in `services/computer-host/src/packs.ts` is unchanged (another owner never gets a copy of a running computer).
- **`local: true` isolates nothing.** `hum({ local: true })`, `hum demo`, and `hum mcp --local` are simulated on your machine and say so on their first line. Never run untrusted code in local mode.
- **Workspace boundary.** File reads, writes, deletes, and `pass()` are restricted to `/workspace`.

### What was tested, and where

**Real virtax 0.1.28**, in [this public run](https://github.com/Spawn-Backrooms/spawn/actions/runs/53359275866) on a GitHub runner with 4 CPUs and 16 GB. HUM was packed, installed in an empty folder, and used there as a library, as commands and as an MCP server:

| On real virtax | Result |
| --- | --- |
| Sleep a room, and wake it | 255 ms and 215 ms, with the same boot and the program inside still answering |
| Copy a whole running room | 279 ms, with its running program in the copy, and a machine ID of its own |
| Fix a bug in the copy, and pass the file back | tests red, then green in both rooms |
| One command ID | asked three times, ran once, also after a sleep |
| Command line | each command a process of its own: it finds the room by name and leaves it asleep |
| MCP server | eight of the ten tools, called by the official MCP client over stdio. Its rooms sleep once the client is gone |
| A room's network | no way to the internet |
| The provider under it | all 32 cases, five of them for copying |

Repeat it from a fork: **Actions**, **real virtax**, **Run workflow**.

**Simulated only:** the four examples, `large` rooms, and eviction when a server is full. **Not tested yet:** the settings above inside Claude Code, Codex, Gemini CLI and Cursor themselves.

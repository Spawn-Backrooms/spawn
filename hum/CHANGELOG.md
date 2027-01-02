# Changelog

All notable changes to `@spawn-backrooms/hum` are documented in this file.

## 0.1.0 (unreleased)

### Added

- Standalone `@spawn-backrooms/hum` ESM package with TypeScript declarations (`dist/index.d.ts`), bundling the virtax provider while keeping `virtax` (`0.1.28`) as a dependency.
- `hum()` programmatic API (`room`, `rooms`, `copy`, `pass`, `meter`, `on`, `close`), `Room` handle (`run`, `read`, `write`, `list`, `delete`, `sleep`, `wake`, `remove`), and `HumError` with actionable `hint` messages.
- Whole-computer `copy(from, to)` via provider `fork()`, cloning live RAM, running processes, and all disks onto a separate closed network within one swarm.
- `/workspace`-scoped file operations and `pass(from, to, paths)` handoffs that refuse `..` and escaping symlinks.
- Automatic idle hibernation (`idleMs`, default 10 minutes), pre-wake capacity checks with longest-idle eviction before `no_space`, and awake vs always-on GB-minute metering (`meter()`).
- Automatic preparation of plain OCI images on first start (`room` user and `/workspace` directory), pinned to digest.
- Simulated `local: true` mode backed by virtax's test control plane (labeled as simulated on its first line; provides no isolation).
- `hum` CLI (`demo`, `rooms`, `run`, `put`, `get`, `sleep`, `wake`, `copy`, `pass`, `meter`, `doctor`, `rm`, `mcp`) with `--json`, `--help`, and script-friendly exit codes.
- Stdio MCP server (`hum mcp`) using `@modelcontextprotocol/sdk` with 10 tools (`hum_rooms`, `hum_run`, `hum_read`, `hum_write`, `hum_list`, `hum_sleep`, `hum_wake`, `hum_copy`, `hum_pass`, `hum_meter`), read-only annotations on read-only tools, and no destructive room removal tool.
- Quickstart documentation (`hum/README.md`), lifecycle diagram (`hum/assets/hum-flow.svg`), and four runnable local examples (`first-room.mjs`, `relay.mjs`, `copy-and-fix.mjs`, `agent-loop.mjs`).
- CI verification job (`hum` in `.github/workflows/checks.yml`) covering build, strict consumer typecheck, tests, examples, and packed tarball installation into an empty folder.

### Not in 0.1.0 (deferred)

- Selective outbound network access per room via `services/computer-gateway` (all rooms run with `egress: false`).
- Single-server setup command (`hum up`).
- Python client SDK and pre-published room container images.
- Moving rooms between servers and per-agent credentials.
- npm registry publication (install from the repository until published by maintainers).

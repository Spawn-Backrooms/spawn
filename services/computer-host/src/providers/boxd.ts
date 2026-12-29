import type { Boxd } from "@boxd-sh/sdk";
import type { DatabaseSync } from "node:sqlite";
import { canonical, computerId, digest, inputDigest, operationId, toolsetPin, type ToolsetPin } from "../contract.ts";
import {
  ProviderError, type ComputerProvider, type MachineSpec, type MachineView, type ProviderFiles,
  type CommandSpec, type PipeSpec, type Target, type TemplateSpec, type TemplateView, type ProviderSpace,
} from "../provider.ts";
import { Turns, type SweepRule } from "../sweep.ts";
import { BoxdJournal, type Binding } from "./boxd-journal.ts";

/** C26 qualification adapter. No connection or credentials at module load.
 * Only a trusted host constructs this with an org-scoped client. No automatic
 * provider fallback. The daemon keeps its production version gate closed. */
export const BOXD_SDK = "0.3.11";
export const BOXD_CLIENT_OPTIONS = Object.freeze({ baseURL: "https://boxd.sh:9443", maxRetries: 0, timeout: 10_000 });
export type BoxdClient = {
  machines: Pick<Boxd["machines"], "list" | "get" | "create" | "delete" | "start" | "stop" | "hibernate" | "wake" | "setAutoHibernateTimeout">;
  snapshots: Pick<Boxd["snapshots"], "list" | "versions">;
  orgs: Pick<Boxd["orgs"], "getMachineLimit">;
};
type Machine = Awaited<ReturnType<BoxdClient["machines"]["get"]>>;
type Action = "ensure" | "start" | "stop" | "hibernate" | "wake" | "delete" | "active" | "idle";
type Claim = Target & { action: Action; op: string; digest: string; machine: string | null };
type Guest = Pick<ComputerProvider, "files" | "startCommand" | "joinCommand" | "pipe">;
const GiB = 1024 ** 3;

/** One approved CPU shape, provider region, clean template and disk policy per
 * journal. Logical 'small' does not mean this vendor bills 2 GiB. */
export type BoxdPin = {
  org: string; region: "fra" | "nyc";
  snapshot: { id: string; name: string; version: number };
  image: string; toolset: ToolsetPin; diskBytes: number; workspaceBytes: number;
  idleSeconds: number; maxMachines: number; qualificationDigest: string;
};

/** Host-only trust boundary. Proofs must come from independent authenticated
 * evidence. Neither a public name, a mutable label nor a guest assertion is
 * evidence. The observation path cannot exec, connect to or wake the guest. */
export interface BoxdGuard {
  qualified(pin: BoxdPin): boolean;
  /** A true permit must already reserve any required physical resources.
   * Only an explicit capacity denial for an allocation is safe to report as
   * no_space. A failed grant or unknown availability remains a refusal. */
  authorize(claim: Claim, allocation: "create" | "start" | "wake" | null): boolean | "no_space";
  // Only an independent original receipt can resolve a lost create or delete.
  recover(claim: Claim): Promise<string | null>;
  inspect(target: Target, machine: string): Promise<{
    machine: string; boot: string | null; image: string; workspaceBytes: number;
    isolatedNetwork: boolean; privateIngress: boolean; exclusiveWorkspace: boolean;
    noInheritedAuthority: boolean; ready: boolean;
  }>;
  // The bridge enforces the exact grant and boot on every guest call and stream.
  guest(target: Target, machine: string, boot: string): Guest;
}

function fail(): never { throw new ProviderError("refused"); }
function unclear(): never { throw new ProviderError("unclear"); }
const validId = (id: string) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const positive = (value: number) => Number.isSafeInteger(value) && value > 0;

async function read<T>(call: () => Promise<T>): Promise<T> {
  try { return await call(); } catch { throw new ProviderError("unreachable"); }
}
async function effect<T>(call: () => Promise<T>): Promise<T> {
  try { return await call(); } catch { return unclear(); }
}
function targetOf(input: Target): Target {
  if (!positive(input.generation)) fail();
  try { return { computer_id: computerId(input.computer_id, "computer_id"), generation: input.generation }; }
  catch { return fail(); }
}
function labels(row: Binding) {
  return { "spawn.computer": row.computer, "spawn.generation": String(row.generation),
    "spawn.original": row.original, "spawn.policy": row.pin.slice(7) };
}
function matchesPin(machine: Machine, row: Binding, pin: BoxdPin) {
  const { source, networking, egressAllow, resources, idle, spec, createdSpec } = machine;
  // Both creation-time and effective egress must be explicit. In particular an
  // empty list means unrestricted egress, also on a snapshot restore.
  if (machine.id !== row.machine || machine.org?.id !== pin.org || machine.region !== pin.region ||
      machine.os !== "linux" || machine.shared || machine.ssh || machine.rdp?.enabled ||
      machine.access.sshPort !== null || machine.access.customDomains.length ||
      !networking.isolated || networking.networks.length || canonical(egressAllow) !== '["none"]' ||
      resources.vcpu !== 2 || resources.memoryBytes !== 8 * GiB || resources.diskBytes !== pin.diskBytes ||
      source?.kind !== "snapshot" || source.id !== pin.snapshot.id || source.name !== pin.snapshot.name ||
      source.version !== pin.snapshot.version || machine.pausedAutomations || machine.requirements.length ||
      machine.packages.length || machine.deleteAt || machine.deleteAfterCron ||
      idle.suspendAfter !== 0 || idle.destroyAfter !== 0 ||
      (idle.hibernateAfter !== 0 && idle.hibernateAfter !== pin.idleSeconds) ||
      canonical(machine.labels) !== canonical(labels(row))) fail();
  for (const s of [spec, createdSpec]) {
    if (!s?.isolated || s.version !== 1 || canonical(s.egress ?? []) !== '["none"]' || s.assignTo ||
        s.networks?.length || s.agents?.length || s.secrets?.length || s.packages?.length ||
        Object.keys(s.env ?? {}).length || Object.keys(s.connections ?? {}).length) fail();
  }
}

export class BoxdProvider implements ComputerProvider {
  readonly name = "boxd";
  readonly can = { sleep_keeps_memory: true, sleeps_by_itself: true, start_from_running: false, names_the_caller: false };
  private readonly pin: BoxdPin;
  private readonly policy: string;
  private readonly sdk: BoxdClient;
  private readonly guard: BoxdGuard;
  private readonly journal: BoxdJournal;
  private readonly turns = new Turns();

  constructor(client: BoxdClient, db: DatabaseSync, guard: BoxdGuard, approved: BoxdPin) {
    this.sdk = client;
    this.guard = guard;
    const p = this.pin = structuredClone(approved);
    if (!validId(p.org) || !["fra", "nyc"].includes(p.region) ||
        !validId(p.snapshot.id) || !validId(p.snapshot.name) || !positive(p.snapshot.version) ||
        !/^\S+@sha256:[a-f0-9]{64}$/.test(p.image) || !positive(p.diskBytes) ||
        !positive(p.workspaceBytes) || p.workspaceBytes > 20 * GiB ||
        !positive(p.idleSeconds) || p.idleSeconds > 3600 || !positive(p.maxMachines)) fail();
    try {
      toolsetPin(p.toolset, "toolset");
      digest(p.qualificationDigest, "qualification");
    } catch { fail(); }
    this.policy = inputDigest("boxd.policy", p.org, 1, p);
    this.journal = new BoxdJournal(db);
  }

  // SDK compatibility is distinct from server qualification. C26 stays closed
  // until the entire shared suite, migration and live isolation probes pass.
  async version() { return { version: "sdk-" + (await import("@boxd-sh/sdk")).VERSION, supported: false }; }

  private async check() {
    if ((await import("@boxd-sh/sdk")).VERSION !== BOXD_SDK || this.guard.qualified(structuredClone(this.pin)) !== true) fail();
  }

  /** A dedicated single-region org only. Missing or partial inventory cannot
   * produce headroom. Count even stopped machines and never request a raise. */
  private async inventory() {
    await this.check();
    const { org, region, maxMachines } = this.pin;
    const [limit, all] = await read(() => Promise.all([
      this.sdk.orgs.getMachineLimit(org), this.sdk.machines.list({ org, region, allContexts: true }),
    ]));
    if (limit.orgId !== org || !positive(limit.maxVms) || limit.vmCount !== all.length ||
        all.unavailable.length || all.elsewhere.some(item => item.count !== 0) ||
        all.some(m => !validId(m.id) || m.region !== region || m.org?.id !== org) ||
        new Set(all.map(m => m.id)).size !== all.length) unclear();
    return { used: all.length, limit: Math.min(maxMachines, limit.maxVms), all };
  }

  // Org quota is not a measurement of available RAM or physical free disk.
  async space(): Promise<ProviderSpace> { return fail(); }

  private async snapshot() {
    const { org, region, snapshot } = this.pin;
    const list = await read(() => this.sdk.snapshots.list({ org, region }));
    const matches = list.filter(item => item.name === snapshot.name);
    const current = matches[0];
    if (list.unavailable.length || matches.length !== 1 || current?.id !== snapshot.id ||
        current.region !== region || current.archived || current.storage !== "local") fail();
    const versions = await read(() => this.sdk.snapshots.versions(snapshot.id, { org, region }));
    const exact = versions.filter(item => item.version === snapshot.version);
    const v = exact[0];
    if (exact.length !== 1 || v?.status !== "ready" || v.storage !== "local" ||
        v.os !== "linux" || v.vcpu !== 2 || v.memoryBytes !== 8 * GiB) fail();
  }

  private async view(row: Binding): Promise<MachineView> {
    if (!row.machine || row.removed || row.pin !== this.policy) unclear();
    const spec = this.pin;
    const machine = await read(() => this.sdk.machines.get(row.machine!, { region: spec.region }));
    matchesPin(machine, row, spec);
    const target = { computer_id: row.computer, generation: row.generation };
    const proof = await read(() => this.guard.inspect(target, machine.id));
    if (proof.machine !== row.machine || proof.image !== spec.image || proof.privateIngress !== true ||
        proof.noInheritedAuthority !== true || proof.isolatedNetwork !== true || proof.exclusiveWorkspace !== true ||
        proof.workspaceBytes !== spec.workspaceBytes) fail();
    const state = machine.status === "hibernated" ? "asleep" : machine.status === "stopped" ? "stopped" :
      machine.status === "running" && proof.ready === true && proof.boot ? "running" : "moving";
    return { ...target, state, machine: row.machine, size: "small", toolset: { ...spec.toolset },
      boot: state === "running" ? proof.boot : null,
      facts: { networks: 1, shares_network: false, may_reach: "nothing", workspace_attached: true, sized: true } };
  }

  async observe(computer: string) {
    await this.check();
    this.journal.check(computer);
    const row = this.journal.binding(computer);
    return row && !row.removed ? this.view(row) : null;
  }
  async list() {
    await this.check();
    const seen: MachineView[] = [];
    for (const row of this.journal.active()) {
      this.journal.check(row.computer);
      seen.push(await this.view(row));
    }
    return seen;
  }
  async hasWorkspace(computer: string) { return Boolean(await this.observe(computer)); }

  private checkSpec(spec: MachineSpec) {
    if (spec.size !== "small" || spec.image !== this.pin.image ||
        canonical(spec.toolset) !== canonical(this.pin.toolset) ||
        spec.workspace_bytes !== this.pin.workspaceBytes || !positive(spec.boot_disk_bytes) ||
        spec.boot_disk_bytes + spec.workspace_bytes > this.pin.diskBytes ||
        !["keep", "empty"].includes(spec.workspace)) fail();
  }

  private async create(row: Binding) {
    const { org, region, snapshot } = this.pin;
    const machine = await effect(() => this.sdk.machines.create({
      org, region, fromSnapshot: snapshot.id, snapshotVersion: snapshot.version,
      // The snapshot RPC rejects top-level labels or isolation beside a spec,
      // even though the SDK's structural type permits the combination.
      spec: { version: 1, isolated: true, labels: labels(row), egress: ["none"] },
      config: { autoSuspendTimeout: 0, autoDestroyTimeout: 0, ssh: false, rdp: false, proxies: [] },
    }));
    if (machine.pausedAutomations !== 0) {
      this.journal.quarantine(row);
      fail();
    }
    if (!validId(machine.id)) unclear();
    return machine.id;
  }

  private change(input: Target, op: string, action: Action, form?: MachineSpec): Promise<MachineView | null> {
    const target = targetOf(input);
    const { computer_id: computer, generation } = target;
    const spec = form && structuredClone(form);
    return this.turns.take(computer, async () => {
      await this.check();
      try { operationId(op, "operation"); } catch { fail(); }
      if (spec) this.checkSpec(spec);
      const digest = inputDigest("boxd." + action, computer, generation, { pin: this.policy, spec: spec ?? null });
      const previous = this.journal.binding(computer);
      const status = this.journal.check(computer, op, digest);
      if (previous && (previous.generation > generation || previous.pin !== this.policy)) throw new ProviderError("stale");
      if (status !== "new" && previous?.last !== op) throw new ProviderError("stale");
      if (status === "done") return previous!.removed ? null : this.view(previous!);

      const creating = !previous || previous.removed === 1;
      if (creating) {
        if (action === "delete") return null;
        if (!spec) throw new ProviderError("missing");
        if (spec.workspace === "keep") throw new ProviderError("gone");
        if (previous && previous.generation === generation) throw new ProviderError("stale");
      } else if (previous.generation !== generation) {
        // A snapshot and a separate disk cannot be atomically co-located.
        // Do not guess how to migrate, discard, or restore a workspace.
        throw new ProviderError("stale");
      }

      const row: Binding = creating
        ? { computer, generation, pin: this.policy, machine: null, original: op, last: op, removed: 0 }
        : { ...previous, last: op };
      const claim: Claim = { ...target, op, action, digest, machine: row.machine };
      const desired = action === "hibernate" ? "asleep" : action === "stop" ? "stopped" : "running";
      const timeout = action === "active" ? 0 : action === "idle" ? this.pin.idleSeconds : null;
      const { region } = this.pin;

      if (status === "new") {
        let rpc: Action | null = action, capacity: { limit: number; ids: Set<string> } | undefined;
        if (creating) {
          const { used, limit, all } = await this.inventory();
          if (all.some(m => m.labels["spawn.computer"] === computer)) unclear();
          if (used >= limit) throw new ProviderError("no_space");
          capacity = { limit, ids: new Set(all.map(m => m.id)) };
          await this.snapshot();
        } else {
          const before = await this.view(row);
          if (before.state === "moving") unclear();
          if (action === "active" || action === "idle") {
            if (before.state !== "running") throw new ProviderError("wrong_state");
          } else if (action !== "delete") {
            if (before.state === desired) rpc = null;
            else if (action === "ensure") rpc = before.state === "asleep" ? "wake" : "start";
            else if ((action === "start" && before.state !== "stopped") ||
                (action === "wake" && before.state !== "asleep") ||
                (action === "hibernate" && before.state !== "running")) throw new ProviderError("wrong_state");
          }
        }
        await this.check();
        // An ensure may resume an existing VM. Give the guard the actual
        // allocation alongside the unchanged logical operation and digest.
        const allocation = creating ? "create" : rpc === "wake" || rpc === "start" ? rpc : null;
        const permit = this.guard.authorize({ ...claim }, allocation);
        if (allocation && permit === "no_space") throw new ProviderError("no_space");
        if (permit !== true) fail();
        this.journal.claim(row, previous, digest, capacity);
        if (creating) {
          row.machine = await this.create(row);
          this.journal.bind(row, row.machine);
        } else if (timeout !== null) {
          await effect(() => this.sdk.machines.setAutoHibernateTimeout(row.machine!, timeout, { region }));
        } else if (rpc && rpc !== "ensure" && rpc !== "idle" && rpc !== "active") {
          const method = rpc;
          await effect(() => this.sdk.machines[method](row.machine!, { region }));
        }
      } else if (!row.machine) {
        const id = await read(() => this.guard.recover({ ...claim }));
        if (!id || !validId(id)) unclear();
        this.journal.bind(row, id);
        row.machine = id;
      }

      if (action === "delete") {
        if (status === "pending" && await read(() => this.guard.recover({ ...claim })) !== row.machine) unclear();
        const { all } = await this.inventory();
        if (all.some(m => m.id === row.machine || m.labels["spawn.computer"] === computer)) unclear();
        this.journal.confirm(row, true);
        return null;
      }
      const vm = await this.view(row);
      if (vm.state !== desired) unclear();
      if (timeout !== null) {
        const current = await read(() => this.sdk.machines.get(vm.machine, { region }));
        matchesPin(current, row, this.pin);
        if (current.idle.hibernateAfter !== timeout) unclear();
      }
      this.journal.confirm(row, false);
      return vm;
    });
  }

  async ensure(spec: MachineSpec, op: string) { return (await this.change(spec, op, "ensure", spec))!; }
  async sleep(t: Target, op: string) { return (await this.change(t, op, "hibernate"))!; }
  async wake(t: Target, op: string) { return (await this.change(t, op, "wake"))!; }
  async stop(t: Target, op: string, options?: { force?: boolean }) {
    if (options?.force) fail();
    return (await this.change(t, op, "stop"))!;
  }
  async start(t: Target, op: string) { return (await this.change(t, op, "start"))!; }
  async setActivity(t: Target, op: string, activity: "active" | "idle") {
    if (activity !== "idle" && activity !== "active") fail();
    return (await this.change(t, op, activity))!;
  }
  async remove(t: Target, op: string) { await this.change(t, op, "delete"); }

  private async guest(t: Target) {
    const target = targetOf(t);
    const vm = await this.observe(target.computer_id);
    if (!vm) throw new ProviderError("missing");
    if (vm.generation !== target.generation) throw new ProviderError("stale");
    if (!vm.boot || vm.state !== "running") throw new ProviderError("wrong_state");
    this.journal.check(target.computer_id);
    if (this.journal.binding(target.computer_id)?.machine !== vm.machine) throw new ProviderError("stale");
    return this.guard.guest(target, vm.machine, vm.boot);
  }

  // Never map a command id to machines.exec(). A disconnected exec may still
  // run. The guest bridge owns its durable start/join journal and user boundary.
  async startCommand(t: Target, cmd: CommandSpec) { return (await this.guest(t)).startCommand(t, cmd); }
  async joinCommand(t: Target, id: string, had: number) { return (await this.guest(t)).joinCommand(t, id, had); }
  async pipe(t: Target, spec: PipeSpec) { return (await this.guest(t)).pipe(t, spec); }
  readonly files: ProviderFiles = {
    stat: async (t, path) => (await this.guest(t)).files.stat(t, path),
    list: async (t, path) => (await this.guest(t)).files.list(t, path),
    read: async (t, path, from, most) => (await this.guest(t)).files.read(t, path, from, most),
    stream: (t, path) => this.stream(t, path),
    write: async (t, path, data) => (await this.guest(t)).files.write(t, path, data),
    remove: async (t, path) => (await this.guest(t)).files.remove(t, path),
    realpath: async (t, path) => (await this.guest(t)).files.realpath(t, path),
  };
  private async *stream(t: Target, path: string) { yield* (await this.guest(t)).files.stream(t, path); }

  async discard(t: Target, _op: string) {
    if (this.journal.binding(t.computer_id)?.generation !== t.generation) throw new ProviderError("stale");
    fail();
  }
  // No automatic cleanup by label or snapshot creation from a tenant machine.
  async sweep(_keep: SweepRule, _olderThanMs: number) { return 0; }
  async template(_toolset: ToolsetPin) { return null; }
  async buildTemplate(_spec: TemplateSpec): Promise<TemplateView> { return fail(); }
  async removeTemplate(_toolset: ToolsetPin) { fail(); }
  async tidyTemplates() { return 0; }
  async close() { /* The host owns the shared database and SDK transport. */ }
}

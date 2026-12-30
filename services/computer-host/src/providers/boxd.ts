import type { Boxd } from "@boxd-sh/sdk";
import type { DatabaseSync } from "node:sqlite";
import { canonical, computerId, operationIdFor, digest, inputDigest, operationId, toolsetPin, type ToolsetPin } from "../contract.ts";
import {
  ProviderError, type ComputerProvider, type MachineSpec, type MachineView, type ProviderFiles,
  type CommandSpec, type PipeSpec, type Target, type TemplateSpec, type TemplateTrial, type TemplateView, type ProviderSpace,
} from "../provider.ts";
import { BoxdTemplates, type BoxdTemplateGuard } from "./boxd-templates.ts";
import { Turns, type SweepRule } from "../sweep.ts";
import { BoxdJournal, retainsWorkspace, type Binding, type Residence, type Transition } from "./boxd-journal.ts";

/** C26 qualification adapter. No connection or credentials at module load.
 * Only a trusted host constructs this with an org-scoped client. No automatic
 * provider fallback. The daemon keeps its production version gate closed. */
export const BOXD_SDK = "0.3.11";
export const BOXD_CLIENT_OPTIONS = Object.freeze({ baseURL: "https://boxd.sh:9443", maxRetries: 0, timeout: 10_000 });
export type BoxdClient = {
  machines: Pick<Boxd["machines"], "list" | "get" | "create" | "delete" | "start" | "stop" | "hibernate" | "wake" | "setAutoHibernateTimeout" | "resize">;
  snapshots: Pick<Boxd["snapshots"], "list" | "versions" | "create" | "delete">;
  disks: Pick<Boxd["disks"], "create" | "list" | "attach" | "detach" | "delete">;
  orgs: Pick<Boxd["orgs"], "getMachineLimit">;
};
type Machine = Awaited<ReturnType<BoxdClient["machines"]["get"]>>;
type Action = "discard" | "ensure" | "start" | "stop" | "hibernate" | "wake" | "delete" | "active" | "idle";
type Claim = Target & { action: Action; op: string; digest: string; machine: string | null; size?: MachineSpec["size"]; step?: string; resource?: string; requestDigest?: string };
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
  templates?: BoxdTemplateGuard;
  now?(): number;
  /** A trusted inventory of independently receipted, unattached scratch disks.
   * A human-readable name or provider label is never deletion authority. */
  orphanBoots?(): Promise<Array<Target & { id: string; name: string; made: number }>>;
  qualified(pin: BoxdPin): boolean;
  /** A true permit must already reserve any required physical resources.
   * Only an explicit capacity denial for an allocation is safe to report as
   * no_space. A failed grant or unknown availability remains a refusal. */
  authorize(claim: Claim, allocation: "create" | "start" | "wake" | null): boolean | "no_space";
  // Allocation checks for a lifecycle and its create step refresh the SAME
  // reservation (op, requestDigest). Never charge or allocate a second time.
  // Only an independent original receipt can resolve a lost create or delete.
  // Create recovery must prove the original response had zero paused automations;
  // a GetVm response alone omits that create-only field.
  recover(claim: Claim): Promise<string | null>;
  inspect(target: Target, machine: string): Promise<{
    machine: string; workspaceId: string; boot: string | null; image: string; workspaceBytes: number;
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
function matchesPin(machine: Machine, row: Binding, pin: BoxdPin, large = false) {
  const { source, networking, egressAllow, resources, idle, spec, createdSpec } = machine;
  // Both creation-time and effective egress must be explicit. In particular an
  // empty list means unrestricted egress, also on a snapshot restore.
  if (machine.id !== row.machine || machine.org?.id !== pin.org || machine.region !== pin.region ||
      machine.os !== "linux" || machine.shared || machine.ssh || machine.rdp?.enabled ||
      machine.access.sshPort !== null || machine.access.customDomains.length ||
      !networking.isolated || networking.networks.length || canonical(egressAllow) !== '["none"]' ||
      resources.vcpu !== (large ? 4 : 2) || resources.memoryBytes !== (large ? 16 : 8) * GiB || resources.diskBytes !== pin.diskBytes ||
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
  private readonly templates: BoxdTemplates;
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
    this.templates = new BoxdTemplates(db, client, p, guard, this);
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

  private async snapshot(snapshot: BoxdPin["snapshot"]) {
    const { org, region } = this.pin;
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

  private async view(row: Binding, home = this.journal.residence(row.computer)): Promise<MachineView> {
    if (!row.machine || row.removed || row.pin !== this.policy) unclear();
    if (!home) unclear();
    const spec = { ...this.pin, snapshot: home.snapshot };
    await this.disk(home.disk, home.name, row.machine);
    const machine = await read(() => this.sdk.machines.get(row.machine!, { region: spec.region }));
    matchesPin(machine, row, spec, home.size === "large");
    const target = { computer_id: row.computer, generation: row.generation };
    const proof = await read(() => this.guard.inspect(target, machine.id));
    if (proof.machine !== row.machine || proof.workspaceId !== home.disk || proof.image !== spec.image || proof.privateIngress !== true ||
        proof.noInheritedAuthority !== true || proof.isolatedNetwork !== true || proof.exclusiveWorkspace !== true ||
        proof.workspaceBytes !== spec.workspaceBytes) fail();
    const state = machine.status === "hibernated" ? "asleep" : machine.status === "stopped" ? "stopped" :
      machine.status === "running" && proof.ready === true && proof.boot ? "running" : "moving";
    return { ...target, state, machine: row.machine, size: home.size, toolset: { ...home.toolset },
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
  async hasWorkspace(computer: string) {
    await this.check();
    this.journal.check(computer);
    const home = this.journal.residence(computer), row = this.journal.binding(computer);
    if (!row) return false;
    if (row.pin !== this.policy || (!home && !row.removed)) unclear();
    if (!home) return false;
    await this.disk(home.disk, home.name, row.removed ? null : row.machine);
    return true;
  }

  private async disks() {
    const inventory = await read(() => this.sdk.disks.list({ region: this.pin.region }));
    if (inventory.unavailable.length || inventory.elsewhere.some(item => item.count !== 0) ||
        inventory.some(d => d.region !== this.pin.region || !validId(d.id)) ||
        new Set(inventory.map(d => d.id)).size !== inventory.length) unclear();
    return inventory;
  }
  private async disk(id: string, name: string, machine: string | null) {
    if (this.journal.orphanFenced(id)) fail();
    const disks = await this.disks(), disk = disks.find(d => d.id === id);
    if (!disk || disk.status !== "ready") unclear();
    if (disk.name !== name || disk.sizeBytes !== this.pin.workspaceBytes) fail();
    const [link] = disk.attachments;
    if (!machine ? disk.attachments.length !== 0 :
        disk.attachments.length !== 1 || link?.machineId !== machine || link.mountMode !== "rw" ||
        link.mountPath !== "/workspace" || disks.some(d => d.id !== id && d.attachments.some(a => a.machineId === machine))) fail();
    return disk;
  }

  private checkSpec(spec: MachineSpec) {
    if (!["small","large"].includes(spec.size) || spec.image !== this.pin.image ||
        spec.workspace_bytes !== this.pin.workspaceBytes || !positive(spec.boot_disk_bytes) ||
        spec.boot_disk_bytes + spec.workspace_bytes > this.pin.diskBytes ||
        !["keep", "empty"].includes(spec.workspace)) fail();
    try { toolsetPin(spec.toolset, "toolset"); } catch { fail(); }
  }

  private async create(row: Binding, snapshot: BoxdPin["snapshot"]) {
    const { org, region } = this.pin;
    const machine = await effect(() => this.sdk.machines.create({
      org, region, fromSnapshot: snapshot.id, snapshotVersion: snapshot.version,
      // The snapshot RPC rejects top-level labels or isolation beside a spec,
      // even though the SDK's structural type permits the combination.
      spec: { version: 1, isolated: true, labels: labels(row), egress: ["none"] },
      config: { autoSuspendTimeout: 0, autoDestroyTimeout: 0, ssh: false, rdp: false, proxies: [] },
    }));
    if (machine.pausedAutomations !== 0) {
      this.journal.quarantineCreate(row, validId(machine.id) ? machine.id : null);
      fail();
    }
    if (!validId(machine.id)) unclear();
    return machine.id;
  }

  private permit(claim: Claim, allocation: "create" | "start" | "wake" | null) {
    const result = this.guard.authorize({ ...claim }, allocation);
    if (allocation && result === "no_space") throw new ProviderError("no_space");
    if (result !== true) fail();
  }

  /** One original receipt per mutation. Read errors and even an empty region do
   * not prove that a timed-out create, detach or destroy was never attempted. */
  private async once(row: Binding, plan: Transition, step: string, resource: string,
      call: () => Promise<string>, validate?: () => Promise<void>) {
    const digest = inputDigest("boxd.effect", row.computer, row.generation,
      { op: plan.op, request: plan.digest, step, resource, snapshot: plan.snapshot });
    const known = this.journal.effect(plan.op, step, digest);
    if (known) return known;
    const claim: Claim = { computer_id: row.computer, generation: row.generation,
      action: plan.action, op: plan.op, machine: step === "create" ? null :
        step === "attach" ? row.machine : plan.prior?.machine ?? null,
      step, digest, requestDigest: plan.digest, resource, size: plan.spec?.size };
    let result: string | null;
    if (known === null) {
      result = await read(() => this.guard.recover(claim));
    } else {
      await validate?.();
      await this.check();
      this.permit(claim, step === "create" ? "create" : null);
      this.journal.sending(row, step, digest);
      result = await call();
    }
    if (!result || !validId(result) || (step !== "create" && step !== "disk" && resource !== result)) unclear();
    this.journal.received(row, step, digest, result);
    return result;
  }

  /** The old target and chosen source are durable before the first effect.
   * No guest work is exposed during the handover, even after a host restart. */
  private async finish(row: Binding, plan: Transition) {
    const { prior, spec, snapshot, action } = plan;
    const { region } = this.pin, old = this.journal.residence(row.computer);
    if (this.journal.check(row.computer, plan.op, plan.digest) !== "pending" || row.pin !== this.policy) unclear();
    this.journal.assertWorkspaceAdmission(row.computer, row.generation, plan);
    const keep = retainsWorkspace(plan, row.generation, old);
    if (prior && !prior.removed) {
      if (!old || !prior.machine) unclear();
      const machine = prior.machine;
      const checkMachine = async () => {
        const vm = await read(() => this.sdk.machines.get(machine, { region }));
        matchesPin(vm, prior, { ...this.pin, snapshot: old.snapshot }, old.size === "large");
      };
      await this.once(row, plan, "detach", old.disk, async () => {
        await effect(() => this.sdk.disks.detach(old.disk, machine, { region }));
        return old.disk;
      }, async () => { await checkMachine(); await this.disk(old.disk, old.name, machine); });
      await this.once(row, plan, "destroy", machine, async () => {
        await effect(() => this.sdk.machines.delete(machine, { region }));
        return machine;
      }, async () => { await checkMachine(); await this.disk(old.disk, old.name, null); });
      if ((await this.inventory()).all.some(m => m.id === machine)) unclear();
    }
    const retire = async () => {
      if (!old || keep) return;
      await this.once(row, plan, "retire", old.disk, async () => {
        await effect(() => this.sdk.disks.delete(old.disk, { region }));
        return old.disk;
      }, async () => { await this.disk(old.disk, old.name, null); });
      if ((await this.disks()).some(d => d.id === old.disk && d.status !== "destroyed")) unclear();
    };
    if (!spec || !snapshot) {
      await retire();
      this.journal.confirm(row, true, keep ? old : null);
      return null;
    }
    const name = keep && old ? old.name : "sp-" + plan.digest.slice(7, 31);
    const disk = keep && old ? old.disk : await this.once(row, plan, "disk", name, async () => {
      const created = await effect(() => this.sdk.disks.create(name, this.pin.workspaceBytes, { region }));
      if (created.name !== name || created.sizeBytes !== this.pin.workspaceBytes) unclear();
      return created.id;
    });
    const machine = await this.once(row, plan, "create", snapshot.id, () => this.create(row, snapshot), async () => {
      await this.disk(disk, name, null);
      await this.snapshot(snapshot);
      const { used, limit, all } = await this.inventory();
      if (used >= limit || all.some(m => m.labels["spawn.computer"] === row.computer)) unclear();
    });
    this.journal.bind(row, machine);
    row.machine = machine;
    const checkNew = async (large: boolean) => {
      const vm = await read(() => this.sdk.machines.get(machine, { region }));
      matchesPin(vm, row, { ...this.pin, snapshot }, large);
    };
    if (spec.size === "large") await this.once(row, plan, "resize", machine, async () => {
      await effect(() => this.sdk.machines.resize(machine, { region, vcpu: 4 }));
      return machine;
    }, () => checkNew(false));
    await this.once(row, plan, "attach", disk, async () => {
      await effect(() => this.sdk.disks.attach(disk, machine, "/workspace", { region }));
      return disk;
    }, async () => {
      await checkNew(spec.size === "large");
      await this.disk(disk, name, null);
      // Do not expose even a byte to a guest before independently verifying
      // its image and isolation. Re-attest the actual mount again in view().
      const target = { computer_id: row.computer, generation: row.generation };
      const proof = await read(() => this.guard.inspect(target, machine));
      if (proof.machine !== machine || proof.workspaceId !== "" || proof.image !== this.pin.image ||
          proof.privateIngress !== true || proof.noInheritedAuthority !== true || proof.isolatedNetwork !== true ||
          !proof.boot) fail();
    });
    const home: Residence = { disk, name, snapshot, size: spec.size, toolset: spec.toolset,
      since: this.guard.now?.() ?? Date.now() };
    const view = await this.view(row, home);
    if (view.state !== "running") unclear();
    // Even a requested reset keeps the previous disk until the new workspace
    // has been mounted and independently verified.
    await retire();
    this.journal.confirm(row, false, home);
    return view;
  }

  async resume(computer: string) {
    await this.turns.take(computer, async () => {
      await this.check();
      const plan = this.journal.pending(computer), row = this.journal.binding(computer);
      if (plan && row) await this.finish(row, plan);
    });
  }

  private change(input: Target, op: string, action: Action, form?: MachineSpec, canSweep?: () => boolean): Promise<MachineView | null> {
    const target = targetOf(input);
    const { computer_id: computer, generation } = target;
    const spec = form && structuredClone(form);
    return this.turns.take(computer, async () => {
      await this.check();
      try { operationId(op, "operation"); } catch { fail(); }
      if (spec) this.checkSpec(spec);
      const digest = inputDigest("boxd." + action, computer, generation, { pin: this.policy, spec: spec ?? null });
      const previous = this.journal.binding(computer);
      if (previous && (previous.generation > generation || previous.pin !== this.policy)) throw new ProviderError("stale");
      const pending = this.journal.pending(computer);
      if (previous && pending && pending.op !== op && pending.prior && pending.action === "ensure" &&
          pending.digest === digest && pending.prior.generation < generation) {
        // An identical replacement can finish the original plan. It cannot
        // start a second replacement or take over a first allocation.
        this.journal.check(computer, pending.op, digest);
        this.journal.allowRecoveryAlias(computer, op, digest);
        return this.finish(previous, pending);
      }
      const status = this.journal.check(computer, op, digest);
      if (status !== "new" && previous?.last !== op) throw new ProviderError("stale");
      if (status === "done") return previous!.removed ? null : this.view(previous!);
      if (pending && previous) return canSweep && !canSweep() ? null : this.finish(previous, pending);

      const home = this.journal.residence(computer);
      const creating = !previous || !!previous.removed || previous.generation !== generation;
      if (creating || action === "delete" || action === "discard") {
        if (!spec) {
          if (action !== "discard" && action !== "delete") throw new ProviderError("missing");
          if (!previous || (previous.removed && (!home || action === "discard"))) return null;
          if (previous.generation !== generation) throw new ProviderError("stale");
        } else {
          if (!home && spec.workspace === "keep") throw new ProviderError("gone");
          if (previous?.generation === generation && !home) throw new ProviderError("stale");
        }
        if (previous && !previous.removed) await this.view(previous);
        if (previous?.removed && home) await this.disk(home.disk, home.name, null);
        const row: Binding = { computer, generation, pin: this.policy, machine: null, original: op, last: op, removed: 0 };
        const snapshot = spec ? this.templates.source(spec) : null;
        if (action !== "ensure" && action !== "discard" && action !== "delete") fail();
        const plan: Transition = { op, digest, action, prior: previous ?? null, snapshot, spec: spec ?? null };
        this.journal.assertWorkspaceAdmission(computer, generation, plan);
        let capacity;
        if (snapshot) {
          await this.snapshot(snapshot);
          const { limit, all } = await this.inventory();
          const other = all.filter(m => m.id !== previous?.machine);
          if (other.some(m => m.labels["spawn.computer"] === computer)) unclear();
          if (other.length >= limit) throw new ProviderError("no_space");
          capacity = { limit, ids: new Set(all.map(m => m.id)) };
          if (previous?.machine && !previous.removed) capacity.limit++;
        }
        await this.check();
        this.permit({ ...target, op, action, digest, requestDigest: digest, machine: previous?.machine ?? null, size: spec?.size }, spec ? "create" : null);
        if (canSweep && !canSweep()) return null;
        this.journal.claim(row, previous, digest, capacity, plan);
        return this.finish(row, plan);
      }

      if (!home || !previous.machine) unclear();
      if (spec && (home.size !== spec.size || canonical(home.toolset) !== canonical(spec.toolset))) fail();
      const row = { ...previous, last: op };
      const desired = action === "hibernate" ? "asleep" : action === "stop" ? "stopped" : "running";
      const timeout = action === "active" ? 0 : action === "idle" ? this.pin.idleSeconds : null;
      const { region } = this.pin;
      if (status === "new") {
        let rpc: Action | null = action;
        const before = await this.view(row);
        if (before.state === "moving") unclear();
        if (action === "active" || action === "idle") {
          if (before.state !== "running") throw new ProviderError("wrong_state");
        } else if (before.state === desired) rpc = null;
        else if (action === "ensure") rpc = before.state === "asleep" ? "wake" : "start";
        else if ((action === "start" && before.state !== "stopped") ||
            (action === "wake" && before.state !== "asleep") ||
            (action === "hibernate" && before.state !== "running")) throw new ProviderError("wrong_state");
        await this.check();
        this.permit({ ...target, op, action, digest, machine: previous.machine, size: home.size },
          rpc === "wake" || rpc === "start" ? rpc : null);
        this.journal.claim(row, previous, digest);
        if (timeout !== null) {
          await effect(() => this.sdk.machines.setAutoHibernateTimeout(previous.machine!, timeout, { region }));
        } else if (rpc && rpc !== "ensure" && rpc !== "idle" && rpc !== "active") {
          const method = rpc;
          await effect(() => this.sdk.machines[method](previous.machine!, { region }));
        }
      }
      const vm = await this.view(row);
      if (vm.state !== desired) unclear();
      if (timeout !== null) {
        const current = await read(() => this.sdk.machines.get(vm.machine, { region }));
        matchesPin(current, row, { ...this.pin, snapshot: home.snapshot }, home.size === "large");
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

  async discard(t: Target, op: string) { await this.change(t, op, "discard"); }

  async sweep(keep: SweepRule, olderThanMs: number) {
    await this.check();
    if (!positive(olderThanMs)) fail();
    const before = (this.guard.now?.() ?? Date.now()) - olderThanMs;
    let swept = 0;
    for (const row of this.journal.sweepable()) {
      const computer = row.computer, home = this.journal.residence(computer);
      const plan = this.journal.pending(computer);
      if (plan && !(plan.action === "delete" && plan.prior &&
          plan.op === operationIdFor("boxd-sweep",plan.prior.original,plan.prior.last))) continue;
      if (!home || !(home.since < before) ||
          this.templates.building(computer) || keep(computer) !== null) continue;
      // An old generation can still hold the only workspace. Only an
      // explicit absence, checked again at the journal claim, permits removal.
      const eligible = () => this.journal.binding(computer)?.last === row.last &&
        !this.templates.building(computer) && keep(computer) === null;
      if (!eligible()) continue;
      const op = plan?.op ?? operationIdFor("boxd-sweep", row.original, row.last);
      await this.change({ computer_id: computer, generation: row.generation }, op, "delete", undefined, eligible);
      if (this.journal.binding(computer)?.removed) swept++;
    }
    // Labels on disks are insufficient. Only explicitly receipted scratch
    // disks, never journaled workspaces or attached volumes, are candidates.
    const extras = await this.guard.orphanBoots?.() ?? [];
    for (const disk of extras) {
      const target = targetOf(disk), computer = target.computer_id;
      if (!validId(disk.id) || !positive(disk.made)) continue;
      await this.turns.take(computer, async () => {
        if (this.journal.protectedDisk(disk.id)) return;
        const op = operationIdFor("boxd-orphan", computer, disk.id);
        const digest = inputDigest("boxd.orphan", computer, target.generation, disk);
        const claim: Claim = { ...target, op, digest, action: "delete", step: "orphan", machine: null, resource: disk.id };
        const known = this.journal.effect(op, "orphan", digest);
        if (known === disk.id) return;
        if (known !== undefined && known !== null) unclear();
        if (known === null) {
          // An already-issued delete owns its original physical receipt, even
          // if that computer was retired, replaced, or is no longer kept.
          // This path may only reconcile the old effect; no destructive RPC.
          if (await read(() => this.guard.recover(claim)) !== disk.id) unclear();
        } else {
          // Fresh destructive sends still require the current, active owner,
          // exact generation and age, and all existing custody checks.
          const current = this.journal.binding(computer);
          if (disk.made >= before || this.templates.building(computer) ||
              !current || current.removed || current.generation !== target.generation ||
              this.journal.pending(computer) || keep(computer) !== target.generation) return;
          await this.observe(computer);
          if (this.journal.protectedDisk(disk.id)) return;
          const found = (await this.disks()).find(d => d.id === disk.id);
          if (!found || found.name !== disk.name || found.status !== "ready" || found.attachments.length ||
              !found.createdAt || found.createdAt.getTime() >= before) return;
          this.permit(claim, null);
          if (keep(computer) !== target.generation || !this.journal.fenceOrphan(current, disk.id, op, digest)) return;
          await effect(() => this.sdk.disks.delete(disk.id, { region: this.pin.region }));
        }
        if ((await this.disks()).some(d => d.id === disk.id && d.status !== "destroyed")) unclear();
        if (this.journal.completeOrphan({ computer, generation: target.generation }, disk.id, op, digest)) swept++;
      });
    }
    return swept;
  }

  async template(toolset: ToolsetPin) { await this.check(); return this.templates.template(toolset); }
  async buildTemplate(spec: TemplateSpec, op: string, trial: TemplateTrial): Promise<TemplateView> {
    await this.check();
    return this.templates.buildTemplate(spec, op, trial);
  }
  async removeTemplate(toolset: ToolsetPin, op: string) { await this.check(); await this.templates.removeTemplate(toolset, op); }
  async tidyTemplates(keep: readonly ToolsetPin[]) { await this.check(); return this.templates.tidyTemplates(keep); }
  async close() { /* The host owns the shared database and SDK transport. */ }
}

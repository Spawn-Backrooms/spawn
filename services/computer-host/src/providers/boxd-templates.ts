import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { canonical, inputDigest, operationId, operationIdFor, toolsetPin, type ToolsetPin } from "../contract.ts";
import {
  ProviderError, isTemplateMachine, templateMachines, type ComputerProvider, type MachineSpec,
  type Target, type TemplateSpec, type TemplateTrial, type TemplateView,
} from "../provider.ts";
import { Turns } from "../sweep.ts";
import { BOXD_SDK, type BoxdClient, type BoxdGuard, type BoxdPin } from "./boxd.ts";

type Source = BoxdPin["snapshot"];
type Host = Pick<ComputerProvider, "ensure" | "remove" | "observe"> & { resume(computer: string): Promise<void> };
type Capture = { name: string; machine: string };
type Attempt = {
  policy: string; spec: TemplateSpec; op: string; generation: number;
  trials: Target[]; capture?: Capture; source?: Source; deletion?: string; sends?: number;
  stage: "building" | "saving" | "saved" | "ready" | "deleting" | "gone";
};
type Grant = { action: "build" | "restore" | "capture" | "read" | "cleanup" | "delete"; spec: TemplateSpec;
  generation: number; op: string; capture?: Capture; source?: Source; digest: string; target?: Target };

/** Independent, authenticated host approval. A build requires a dedicated
 * namespace and single writer for its lifetime. Capture includes live memory:
 * verify the exact machine has no authority, sessions, automation or user data
 * and the disposable workspace is empty and excluded. Never use a tenant VM.
 * A receipt must bind this org, region, original operation, VM and snapshot.
 * 'unsent' means positive evidence it never left the sender. */
export interface BoxdTemplateGuard {
  authorize(pin: BoxdPin, grant: Grant): boolean;
  recover(pin: BoxdPin, grant: Grant): Promise<{ digest: string; result: Source | "unsent" } | null>;
}

const locks = new Turns();
const fail = (): never => { throw new ProviderError("refused"); };
const unclear = (): never => { throw new ProviderError("unclear"); };
async function read<T>(run: () => Promise<T>): Promise<T> {
  try { return await run(); } catch { throw new ProviderError("unreachable"); }
}
function check(toolset: ToolsetPin, op?: string) {
  try {
    toolsetPin(toolset, "toolset");
    if (arguments.length > 1) operationId(op, "op");
  } catch { fail(); }
}
const key = (toolset: ToolsetPin) => toolset.digest.slice(7, 31);

export class BoxdTemplates {
  private db: DatabaseSync;
  private sdk: BoxdClient;
  private pin: BoxdPin;
  private guard: BoxdGuard;
  private host: Host;
  private policy: string;
  private versions = new WeakMap<Attempt, string>();
  private trial = new AsyncLocalStorage<{ target: Target; source: Source }>();

  constructor(db: DatabaseSync, sdk: BoxdClient, pin: BoxdPin, guard: BoxdGuard, host: Host) {
    this.db = db;
    this.sdk = sdk;
    this.pin = pin;
    this.guard = guard;
    this.host = host;
    this.policy = inputDigest("boxd.templates", pin.org, 1, { pin, sdk: BOXD_SDK });
    db.exec(`
      CREATE TABLE IF NOT EXISTS boxd_templates(prefix TEXT PRIMARY KEY, record TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS boxd_template_remove(
        op TEXT PRIMARY KEY, digest TEXT NOT NULL, generation INTEGER NOT NULL
      ) STRICT;
    `);
  }

  private row(toolset: ToolsetPin): Attempt | undefined {
    const stored = this.db.prepare("SELECT record FROM boxd_templates WHERE prefix=?").get(key(toolset));
    if (!stored) return;
    const row = JSON.parse(String(stored.record)) as Attempt;
    if (row.policy !== this.policy || canonical(row.spec.toolset) !== canonical(toolset)) fail();
    this.versions.set(row, String(stored.record));
    return row;
  }
  // Turns serialize local builds. Refuse a stale writer if another host has
  // already changed the durable record while this host awaited an RPC.
  private save(row: Attempt, prior = row) {
    const before = this.versions.get(prior), next = JSON.stringify(row), prefix = key(row.spec.toolset);
    const claim = before === undefined
      ? this.db.prepare("INSERT OR IGNORE INTO boxd_templates VALUES(?,?)").run(prefix, next)
      : this.db.prepare("UPDATE boxd_templates SET record=? WHERE prefix=? AND record=?").run(next, prefix, before);
    if (claim.changes !== 1) unclear();
    this.versions.set(row, next);
  }
  private grant(row: Attempt, action: Grant["action"], target?: Target): Grant {
    const { spec, generation, capture, source } = row;
    const op = action === "delete" ? row.deletion ?? fail() : row.op;
    const digest = inputDigest("boxd.template." + action, this.policy, generation,
      { spec, op, capture: capture ?? null, source: source ?? null, target: target ?? null, sends: row.sends ?? 0 });
    const grant = { action, spec, generation, op, capture, source, digest, target };
    if (this.guard.qualified(structuredClone(this.pin)) !== true ||
        this.guard.templates?.authorize(structuredClone(this.pin), structuredClone(grant)) !== true) fail();
    return grant;
  }

  building(computer: string): boolean {
    if (!isTemplateMachine(computer)) return false;
    const stored = this.db.prepare("SELECT record FROM boxd_templates WHERE prefix=?").get(computer.slice(-24));
    return !!stored && (JSON.parse(String(stored.record)) as Attempt).trials.some(t => t.computer_id === computer);
  }

  // Preserve the clean, pinned small-machine path when no build is configured.
  // An unverified snapshot is visible only inside the two controlled restores.
  source(spec: MachineSpec): Source {
    check(spec.toolset);
    if (spec.image !== this.pin.image || !["small", "large"].includes(spec.size)) fail();
    const row = this.row(spec.toolset);
    if (!row || row.stage === "gone") {
      if (isTemplateMachine(spec.computer_id) || spec.size !== "small" ||
          canonical(spec.toolset) !== canonical(this.pin.toolset)) fail();
      return this.pin.snapshot;
    }
    if (row.spec.boot_disk_bytes !== spec.boot_disk_bytes) fail();
    let source: Source;
    if (isTemplateMachine(spec.computer_id)) {
      const trial = this.trial.getStore();
      if (!trial || trial.target.computer_id !== spec.computer_id ||
          trial.target.generation !== spec.generation || !this.building(spec.computer_id)) return fail();
      source = trial.source;
    } else if (row.stage === "ready") source = row.source ?? fail();
    else {
      if (spec.size !== "small" || row.stage === "deleting") fail();
      source = this.pin.snapshot;
    }
    this.grant({ ...row, source, spec: { ...row.spec, size: spec.size } }, "restore",
      { computer_id: spec.computer_id, generation: spec.generation });
    return source;
  }

  private get scope() { return { org: this.pin.org, region: this.pin.region }; }
  private async inventory() {
    if ((await import("@boxd-sh/sdk")).VERSION !== BOXD_SDK || !this.guard.templates ||
        this.guard.qualified(structuredClone(this.pin)) !== true) fail();
    const all = await read(() => this.sdk.snapshots.list(this.scope));
    if (all.unavailable.length || all.elsewhere.some(r => r.count)) unclear();
    return all;
  }

  private async verify(row: Attempt, wait = false) {
    const source = row.source ?? fail();
    this.grant(row, "read");
    const shape = (s: { os: string; vcpu: number; memoryBytes: number }) =>
      s.os === "linux" && s.vcpu === 2 && s.memoryBytes === 8 * 1024 ** 3;
    for (let n = 0; ; n++) {
      const matches = (await this.inventory()).filter(s => s.name === source.name || s.id === source.id);
      const s = matches[0];
      if (matches.length !== 1 || !s || s.id !== source.id || s.name !== source.name ||
          s.region !== this.pin.region || s.archived || s.storage !== "local") return fail();
      if (wait && s.status === "pending") {
        if (n >= 30) unclear();
        await delay(500);
        continue;
      }
      if (s.status !== "ready" || s.version !== 1 || !shape(s)) fail();
      const versions = await read(() => this.sdk.snapshots.versions(source.id, this.scope));
      const v = versions[0];
      if (versions.length !== 1 || !v || !v.current || v.staged || v.version !== 1 ||
          v.status !== "ready" || v.storage !== "local" || !shape(v)) fail();
      return;
    }
  }

  private record(row: Attempt, source: Source) {
    if (source.name !== row.capture?.name || typeof source.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(source.id) ||
        source.id === this.pin.snapshot.id || source.version !== 1) unclear();
    row.source = { id: source.id, name: source.name, version: source.version };
    row.stage = "saved";
    this.save(row);
  }

  private async capture(row: Attempt, machine: string) {
    // Boxd overwrites an existing name. A first save cannot be staged.
    const name = "spawn-" + randomBytes(12).toString("hex");
    if ((await this.inventory()).some(s => s.name === name)) fail();
    row.capture = { name, machine };
    this.grant(row, "capture");
    row.stage = "saving";
    this.save(row);
    const saved = await this.sdk.snapshots.create(machine, name, { region: this.pin.region }).catch(unclear);
    this.record(row, saved);
    if (saved.pausedAutomations !== 0 || saved.staged || !["ready", "pending"].includes(saved.status)) fail();
    await this.verify(row, true);
  }

  private async recover(row: Attempt) {
    const action = row.stage === "saving" ? "capture" : "delete";
    const request = this.grant(row, action);
    const receipt = await read(() => this.guard.templates!.recover(structuredClone(this.pin), structuredClone(request)));
    if (!receipt || receipt.digest !== request.digest || !receipt.result) return unclear();
    const { result } = receipt;
    if (result === "unsent") row.stage = action === "capture" ? "building" : "saved";
    else if (action === "capture") this.record(row, result);
    else {
      if (canonical(result) !== canonical(row.source)) unclear();
      row.stage = "gone";
    }
    this.save(row);
  }

  private async drop(row: Attempt, op = operationIdFor("trial.drop", row.op, row.generation)) {
    if (row.stage === "deleting") await this.recover(row);
    if (row.stage === "gone") return;
    if (row.stage === "saving" || row.trials.length) unclear();
    if (row.source) {
      await this.verify(row, true);
      row.deletion ??= op;
      row.sends = (row.sends ?? 0) + 1;
      this.grant(row, "delete");
      row.stage = "deleting";
      this.save(row);
      await this.sdk.snapshots.delete(row.source.id, this.scope).catch(unclear);
    }
    row.stage = "gone";
    this.save(row);
  }

  private async drain(row: Attempt) {
    // Keep the original builder until an ambiguous save has been resolved.
    if (row.stage === "saving") await this.recover(row);
    while (row.trials.length) {
      const t = row.trials[0]!;
      this.grant(row, "cleanup", t);
      await this.host.resume(t.computer_id);
      await this.host.remove(t, operationIdFor("trial.remove", row.op, t.computer_id, row.generation));
      row.trials.shift();
      this.save(row);
    }
  }

  private async create(row: Attempt, target: Target, source: Source) {
    row.trials.push(target);
    this.save(row);
    const spec: MachineSpec = { ...row.spec, ...target, workspace: "empty", workspace_bytes: this.pin.workspaceBytes };
    const op = operationIdFor("trial.create", row.op, target.computer_id, row.generation);
    return this.trial.run({ target, source }, () => this.host.ensure(spec, op));
  }

  async template(toolset: ToolsetPin): Promise<TemplateView | null> {
    check(toolset);
    const row = this.row(toolset);
    if (row?.stage !== "ready") return null;
    await this.verify(row);
    return { toolset: { ...row.spec.toolset }, provider_version: "sdk-" + BOXD_SDK, ready: true };
  }

  async buildTemplate(input: TemplateSpec, op: string, trial: TemplateTrial): Promise<TemplateView> {
    const spec = structuredClone(input), { toolset, boot_disk_bytes } = spec;
    check(toolset, op);
    if (spec.size !== "small" || spec.image !== this.pin.image || !Number.isSafeInteger(boot_disk_bytes) ||
        boot_disk_bytes < 1 || boot_disk_bytes + this.pin.workspaceBytes > this.pin.diskBytes) fail();
    return locks.take(key(toolset), async () => {
      const previous = this.row(toolset);
      if (previous && canonical(spec) !== canonical(previous.spec)) fail();
      const ready = await this.template(toolset);
      if (ready) return ready;
      const generation = (previous?.generation ?? 0) + 1;
      const row: Attempt = { generation, spec, op, policy: this.policy, stage: "building", trials: [] };
      this.grant(row, "build");
      if (previous) {
        await this.drain(previous);
        await this.drop(previous);
      }
      this.save(row, previous);
      const [builder, one, other] = templateMachines(toolset);
      for (const t of [builder, one, other]) t.generation = generation;
      try {
        const original = await this.create(row, builder, this.pin.snapshot);
        await trial.prepare({ ...builder });
        const current = await this.host.observe(builder.computer_id);
        if (!current || current.machine !== original.machine || current.boot !== original.boot ||
            current.state !== "running" || current.generation !== generation) fail();
        await this.capture(row, original.machine);
        await this.drain(row);
        await this.create(row, one, row.source!);
        await this.create(row, other, row.source!);
        await trial.compare({ ...one }, { ...other });
        await this.drain(row);
        await this.verify(row);
        row.stage = "ready";
        this.save(row);
        return { toolset, provider_version: "sdk-" + BOXD_SDK, ready: true };
      } catch (error) {
        await this.drain(row);
        await this.drop(row);
        throw error;
      }
    });
  }

  async removeTemplate(input: ToolsetPin, op: string) {
    const toolset = { ...input };
    check(toolset, op);
    return locks.take(key(toolset), async () => {
      const row = this.row(toolset);
      // A delayed retry must never erase a later rebuild of the same toolset.
      const digest = inputDigest("boxd.removeTemplate", this.policy, 1, toolset);
      this.db.prepare("INSERT OR IGNORE INTO boxd_template_remove VALUES(?,?,?)")
        .run(op, digest, row?.generation ?? 0);
      const request = this.db.prepare("SELECT * FROM boxd_template_remove WHERE op=?").get(op);
      if (request?.digest !== digest) fail();
      if (!row || row.stage === "gone" || row.generation !== request?.generation) return;
      await this.drain(row);
      await this.drop(row, op);
    });
  }

  async tidyTemplates(keep: readonly ToolsetPin[]) {
    const wanted = new Set(keep.map(t => { check(t); return canonical(t); }));
    let removed = 0;
    for (const stored of this.db.prepare("SELECT record FROM boxd_templates").all()) {
      const row = JSON.parse(String(stored.record)) as Attempt;
      if (row.policy !== this.policy || row.stage === "gone" || wanted.has(canonical(row.spec.toolset))) continue;
      await locks.take(key(row.spec.toolset), async () => {
        const current = this.row(row.spec.toolset);
        if (!current || current.stage === "gone" || current.generation !== row.generation) return;
        await this.drain(current);
        await this.drop(current);
        removed++;
      });
    }
    return removed;
  }
}

import { canonical } from "../contract.ts";
import { templateMachines } from "../provider.ts";
import type { BoxdPin } from "../providers/boxd.ts";
import type { BoxdTemplateGuard } from "../providers/boxd-templates.ts";
import type { MemoryServer } from "../providers/memory.ts";
import type { TinyFiles } from "./tiny-shell.ts";

type Wire = Record<string, any>;
type Flags = { clean: boolean; recover: boolean; allowed: boolean; qualified: boolean };
type Source = BoxdPin["snapshot"];

/** Synthetic transport for the real SDK's Snapshot RPCs. Fixture copies boot
 * files only. It cannot establish live memory hygiene, provenance or fencing. */
export class BoxdTemplateWire {
  private server: MemoryServer;
  private base: Wire;
  private flags: Flags;
  private pin: BoxdPin;
  private files = new Map<string, TinyFiles>();
  private saved = new Map<string, Wire>();
  private created = new Map<string, { machine: string; source: Source }>();
  private deleted = new Map<string, Source>();
  private claims = new Map<string, string>();
  private receipts = new Map<string, string>();
  private noSend = new Set<string>();

  constructor(server: MemoryServer, base: Wire, flags: Flags, pin: BoxdPin) {
    this.server = server;
    this.base = base;
    this.flags = flags;
    this.pin = pin;
  }

  readonly guard: BoxdTemplateGuard = {
    authorize: (pin, { spec, action, capture, generation, source, digest }) => {
      const { allowed, qualified, clean } = this.flags;
      if (!allowed || !qualified || canonical(pin) !== canonical(this.pin) ||
          spec.image !== pin.image || spec.toolset.id !== pin.toolset.id ||
          spec.toolset.version !== pin.toolset.version) return false;
      if (source && this.created.get(source.name)?.source.id !== source.id &&
          !(action === "restore" && canonical(source) === canonical(pin.snapshot))) return false;
      if (action === "delete" && source) this.claims.set("delete:" + source.id, digest);
      if (action !== "capture") return true;
      if (capture) this.claims.set("save:" + capture.name, digest);
      const vm = capture && this.server.machines.get(capture.machine);
      const workspace = vm?.workspace && this.server.disks.get(vm.workspace);
      return !!vm && clean && vm.state === "running" && !!workspace && !workspace.files.size &&
        vm.label.computer_id === templateMachines(spec.toolset)[0].computer_id && vm.label.generation === generation;
    },
    recover: async (_, { action, capture, source }) => {
      if (!this.flags.recover || !capture) return null;
      const key = action === "capture" ? "save:" + capture.name : "delete:" + source?.id;
      const digest = this.receipts.get(key);
      if (!digest) return null;
      if (this.noSend.delete(digest)) return { digest, result: "unsent" };
      if (action === "capture") {
        const saved = this.created.get(capture.name);
        if (saved?.machine === capture.machine) return { digest, result: saved.source };
      }
      if (action === "delete" && source) {
        const result = this.deleted.get(source.id);
        return result ? { digest, result } : null;
      }
      return null;
    },
  };

  private receipt(key: string) {
    const digest = this.claims.get(key);
    if (!digest) throw Error("Missing template grant");
    this.receipts.set(key, digest);
    return digest;
  }

  unsent(method: string, fields: Wire) {
    if (method === "CreateSnapshot") this.noSend.add(this.receipt("save:" + fields.name));
    if (method === "DeleteSnapshot") this.noSend.add(this.receipt("delete:" + fields.name));
  }

  lookup(id: string): Wire | undefined {
    return id === this.base.snapshotId ? this.base : this.saved.get(id);
  }

  async restore<T>(id: string, computer: string, run: () => Promise<T>): Promise<T> {
    if (id === this.base.snapshotId) return run();
    const files = this.files.get(id);
    if (!files || this.server.candidates.has(computer)) throw Error("Missing or concurrent snapshot");
    this.server.candidates.set(computer, structuredClone(files));
    try { return await run(); } finally { this.server.candidates.delete(computer); }
  }

  call(method: string, fields: Wire): Wire {
    if (method === "CreateSnapshot") {
      const { vm, name } = fields;
      const machine = this.server.machines.get(vm);
      if (!machine || machine.state !== "running" || this.created.has(name) || name === this.base.name)
        throw Error("Expected a single clean capture");
      const disk = this.server.disks.get(machine.boot_disk);
      if (disk?.kind !== "boot") throw Error("Missing builder disk");
      this.receipt("save:" + name);
      const id = this.server.id("snap");
      this.files.set(id, structuredClone(disk.files));
      this.created.set(name, { machine: vm, source: { id, name, version: 1 } });
      this.saved.set(id, { ...this.base, name, version: 1, snapshotId: id });
      return { name, snapshotId: id, status: "pending", version: 1, pausedAutomations: 0 };
    }
    if (fields.org !== this.pin.org) throw Error("Incorrect snapshot org");
    if (method === "ListSnapshots") return { snapshots: [this.base, ...this.saved.values()] };
    const item = this.lookup(fields.name);
    if (!item) throw Error("Snapshot ID must be pinned");
    if (method === "ListSnapshotVersions") return { versions: [{ current: true, ...item }] };
    if (method === "DeleteSnapshot" && item !== this.base) {
      this.receipt("delete:" + item.snapshotId);
      this.saved.delete(item.snapshotId);
      this.files.delete(item.snapshotId);
      this.deleted.set(item.snapshotId, { id: item.snapshotId, name: item.name, version: item.version });
      return {};
    }
    throw Error("Unexpected snapshot operation");
  }
}

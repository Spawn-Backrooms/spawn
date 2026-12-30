import { DatabaseSync } from "node:sqlite";
import type { Machines } from "@boxd-sh/sdk";
import { machineSpec, type Bench } from "../conformance.ts";
import { BoxdProvider, type BoxdPin, type BoxdGuard } from "../providers/boxd.ts";
import { BoxdTemplateWire } from "./boxd-templates.ts";
import { ProviderError } from "../provider.ts";
import { memoryBench } from "./memory-bench.ts";

type Wire = Record<string, any>;
type Method = { name: string; requestType: Codec; responseType: Codec };
type Codec = { fromPartial(v: Wire): Wire; encode(v: Wire): { finish(): Uint8Array }; decode(bytes: Uint8Array): Wire };
const roundtrip = (codec: Codec, fields: Wire) => codec.decode(codec.encode(codec.fromPartial(fields)).finish());

/** The real Node SDK namespaces and protobuf codecs. Replace only network I/O.
 * A memory guest supplies files, shell and boot proofs. This cannot establish
 * the guarantees of those components on a live provider. */
export async function boxdBench(path = ":memory:") {
  const { Machines, Snapshots, Orgs, Disks } = await import("@boxd-sh/sdk");
  const guest = memoryBench(), spec = machineSpec();
  const pin: BoxdPin = {
    org: "org_test", region: "fra", snapshot: { name: "clean", id: "snap_test", version: 7 },
    image: spec.image, toolset: { ...spec.toolset }, diskBytes: 100 * 1024 ** 3,
    workspaceBytes: spec.workspace_bytes, idleSeconds: 600, maxMachines: 4,
    qualificationDigest: "sha256:" + "a".repeat(64),
  };
  const size = { vcpu: 2, memoryBytes: 8 * 1024 ** 3, os: "linux" };
  const snapshot = { ...size, name: pin.snapshot.name, version: pin.snapshot.version, storage: "local",
    status: "ready", snapshotId: pin.snapshot.id, region: pin.region };
  const rows = new Map<string, Wire>(), receipts = new Map<string, string>(), deleted = new Set<string>();
  const calls: { method: string; input: Wire; region?: string }[] = [];
  const flags = {
    allowed: true, qualified: true, ready: true, clean: true, privateIngress: true,
    recover: true, vmCountOffset: 0, loseBefore: "", loseAfter: "", foreign: false, paused: 0, reuseDiskId: "",
  };
  const templates = new BoxdTemplateWire(guest.server, snapshot, flags, pin);
  const disks = new Map<string, Wire>();
  const orphanBoots: { computer_id: string; generation: number; id: string; name: string; made: number }[] = [];
  let interrupt = (_when: "before" | "after") => false;
  const target = (labels: Wire) => ({ computer_id: String(labels["spawn.computer"]), generation: Number(labels["spawn.generation"]) });
  const control = async (name: string, fields: Wire): Promise<Wire> => {
    if (name === "GetOrgMachineLimit") return { orgId: pin.org, maxVms: 10, vmCount: rows.size + flags.vmCountOffset };
    if (name === "ListVms") return { vms: [...rows.values()], elsewhere: flags.foreign ? [{ region: "nyc", count: 1 }] : [] };
    if (["ListSnapshots", "ListSnapshotVersions", "CreateSnapshot", "DeleteSnapshot"].includes(name)) {
      if ((name === "CreateSnapshot" || name === "DeleteSnapshot") && interrupt("before")) {
        templates.unsent(name, fields);
        throw Error("snapshot unsent");
      }
      return templates.call(name, fields);
    }
    const server = guest.server;
    if (name === "ListDisks") return { disks: [...disks.values()] };
    if (name === "CreateDisk") {
      const diskId = flags.reuseDiskId || server.id("dsk");
      const disk = { name: fields.name, diskId, sizeBytes: fields.sizeBytes, status: "ready", region: pin.region,
        attachments: [], createdAt: server.now() };
      disks.set(diskId, disk);
      server.disks.set(diskId, { kind: "workspace", label: null, made_ms: server.now(), files: new Map(), bytes: fields.sizeBytes });
      receipts.set("disk:" + fields.name, diskId);
      return disk;
    }
    if (fields.diskId) {
      const disk = disks.get(fields.diskId), memory = server.disks.get(fields.diskId);
      if (!disk || !memory) throw Error("no disk");
      if (name === "DestroyDisk") {
        if (disk.attachments.length) throw Error("attached");
        disks.delete(fields.diskId);
        server.disks.delete(fields.diskId);
        deleted.add(fields.diskId);
        return {};
      }
      const vm = server.machines.get(fields.vmId);
      if (!vm) throw Error("no machine");
      if (name === "AttachDisk" && !disk.attachments.length && !vm.workspace) {
        vm.workspace = fields.diskId;
        disk.attachments.push({ vmId: fields.vmId, mountPath: fields.mountPath, mountMode: fields.readOnly ? "ro" : "rw" });
        memory.label = vm.label;
        disk.owner = vm.label.computer_id;
      } else if (name === "DetachDisk" && vm.workspace === fields.diskId) {
        vm.workspace = null;
        memory.label = null;
        disk.attachments = [];
      } else throw Error("invalid attachment");
      receipts.set(name + ":" + fields.vmId + ":" + fields.diskId, fields.diskId);
      return {};
    }
    if (name === "CreateVmFromSnapshot") {
      const source = templates.lookup(fields.snapshot);
      if (!fields.spec || fields.isolated || Object.keys(fields.labels).length ||
          !source || fields.version !== source.version) throw Error("Invalid snapshot restore");
      const labels = fields.spec.labels;
      const vm = await templates.restore(fields.snapshot, target(labels).computer_id,
        () => guest.provider.ensure(machineSpec(target(labels)), labels["spawn.original"]));
      // The SDK machine boots without a tenant disk. Only AttachDisk can
      // mount data, including after a complete guest/boot replacement.
      const v = server.machines.get(vm.machine)!;
      if (v.workspace) server.disks.delete(v.workspace);
      v.workspace = null;
      const machine = { ...size, name: "fixture", vmId: vm.machine, billingOrgId: pin.org, region: pin.region,
        status: "running", diskBytes: pin.diskBytes, sshDisabled: fields.config.network.ssh === false,
        labels, isolated: fields.spec.isolated, egressAllow: fields.spec.egress,
        spec: fields.spec, createdSpec: fields.spec, autoHibernateTimeoutSecs: pin.idleSeconds,
        sourceInfo: { kind: "snapshot", name: source.name, version: fields.version, id: fields.snapshot } };
      rows.set(vm.machine, machine);
      if (!flags.paused) receipts.set(labels["spawn.original"], vm.machine);
      return { vmId: vm.machine, machine, pausedAutomations: flags.paused };
    }
    const row = rows.get(fields.vmId);
    if (!row) throw Error("Unknown fixture machine");
    if (name === "GetVm") return row;
    if (name === "ResizeVm") {
      row.vcpu = fields.vcpu;
      row.memoryBytes = row.vcpu * 4 * 1024 ** 3;
      receipts.set("resize:" + fields.vmId, fields.vmId);
      return { vcpu: row.vcpu, memoryBytes: row.memoryBytes, rebooted: true };
    }
    if (name === "SetAutoHibernateTimeout") row.autoHibernateTimeoutSecs = fields.timeoutSecs;
    else if (name === "DestroyVm") {
      const vm = server.machines.get(fields.vmId)!;
      if (vm.workspace) throw Error("workspace still attached");
      vm.boot();
      server.machines.delete(fields.vmId);
      server.disks.delete(vm.boot_disk);
      server.networks.delete(vm.network);
      rows.delete(fields.vmId);
      deleted.add(fields.vmId);
    } else {
      const methods: Record<string, "start" | "stop" | "sleep" | "wake"> = { StartVm: "start", StopVm: "stop", HibernateVm: "sleep", WakeVm: "wake" };
      const method = methods[name];
      if (!method) throw Error("Unexpected SDK operation");
      const changed = await guest.provider[method](target(row.labels), "fixture");
      row.status = changed.state === "asleep" ? "hibernated" : changed.state;
    }
    return {};
  };
  const transport = {
    async consoleOrigin() { return ""; },
    async unary(method: Method, request: Wire, opts?: { region?: string }) {
      const input = roundtrip(method.requestType, request);
      calls.push({ method: method.name, input, region: opts?.region });
      if (method.name === flags.loseBefore) throw Error("private provider data");
      const reply = await control(method.name, input);
      if (!/^(Get|List)/.test(method.name) && interrupt("after")) throw Error("lost receipt");
      if (method.name === flags.loseAfter) throw Error("private provider data");
      return roundtrip(method.responseType, reply);
    },
  } as unknown as ConstructorParameters<typeof Machines>[0];
  const client = { disks: new Disks(transport), machines: new Machines(transport), snapshots: new Snapshots(transport), orgs: new Orgs(transport) };
  const guard: BoxdGuard = {
    templates: templates.guard,
    now: guest.server.now,
    orphanBoots: async () => structuredClone(orphanBoots),
    qualified: () => flags.qualified,
    authorize: (_claim, allocation) => {
      // Interrupt before the durable send fence. A true unknown send, tested
      // separately via flags.loseBefore, must never be retried on this basis.
      if (_claim.step && interrupt("before")) throw new ProviderError("unreachable");
      if (!flags.allowed) return false;
      // Synthetic host evidence, separate from the SDK's machine quota. A
      // sleeping VM still holds a slot but needs physical memory to wake.
      if (!allocation) return true;
      const total = guest.server.memoryBytes;
      if (!Number.isSafeInteger(total) || total < 0) return false;
      const running = [...rows.values()].filter(vm => vm.status === "running" && vm.vmId !== _claim.machine)
        .reduce((n, vm) => n + vm.memoryBytes, 0);
      return running + (_claim.size === "large" ? 2 : 1) * size.memoryBytes > total ? "no_space" : true;
    },
    recover: async ({ op, step, resource, machine }) => {
      if (!flags.recover) return null;
      if (!resource) return null;
      if (step === "destroy" || step === "retire" || step === "orphan") return deleted.has(resource) ? resource : null;
      if (step === "disk" || step === "resize") return receipts.get(step + ":" + resource) ?? null;
      if (step === "attach" || step === "detach") {
        return receipts.get((step === "attach" ? "AttachDisk" : "DetachDisk") + ":" + machine + ":" + resource) ?? null;
      }
      return receipts.get(op) ?? null;
    },
    inspect: async (t, machine) => ({
      machine, workspaceId: guest.server.machines.get(machine)?.workspace ?? "", boot: (await guest.provider.observe(t.computer_id))?.boot ?? null, image: pin.image,
      workspaceBytes: pin.workspaceBytes, isolatedNetwork: true, privateIngress: flags.privateIngress,
      exclusiveWorkspace: true, noInheritedAuthority: flags.clean, ready: flags.ready,
    }),
    guest: () => guest.provider,
  };
  let db = new DatabaseSync(path);
  function open() { return new BoxdProvider(client, db, guard, pin); }
  const bench = {
    ...guest, provider: open(), flags, calls, rows, snapshot, pin, guard, templates, disks, orphanBoots,
    // Simulate a pre-physical-custody schema by retaining its opaque effect
    // rows, but discarding only the newer custody table in this test database.
    legacyOrphanJournal() {
      db.exec("DELETE FROM boxd_orphan_custody");
    },
    createCustody(computer: string, op: string) {
      const binding = db.prepare("SELECT machine FROM boxd_binding WHERE computer=?").get(computer);
      const operation = db.prepare("SELECT done FROM boxd_operation WHERE op=? AND computer=?").get(op, computer);
      const receipt = db.prepare("SELECT result FROM boxd_effect WHERE op=? AND step='create'").get(op);
      return { machine: binding?.machine, state: operation?.done, receipt: receipt?.result };
    },
    loseAnswer(nth: number, when: "before" | "after") {
      let count = 0, lost = false;
      interrupt = phase => {
        if (phase !== when || lost || ++count !== nth) return false;
        return lost = true;
      };
      return () => lost;
    },
    async spareBootDisk(computer: string) {
      const vm = [...guest.server.machines.values()].find(m => m.label.computer_id === computer)!;
      const id = guest.server.id("dsk"), made = guest.server.now(), name = "boot-" + id;
      const boot = guest.server.disks.get(vm.boot_disk)!;
      guest.server.disks.set(id, { ...boot, files: new Map(), made_ms: made });
      disks.set(id, { diskId: id, name, createdAt: made, region: pin.region, status: "ready", sizeBytes: boot.bytes, attachments: [] });
      orphanBoots.push({ ...target(rows.get(vm.name)!.labels), id, name, made });
    },
    again: async () => open(),
    restart: () => {
      db.close();
      db = new DatabaseSync(path);
      return open();
    },
    close: async () => { db.close(); await guest.close(); },
  } satisfies Bench & Record<string, unknown>;
  return bench;
}

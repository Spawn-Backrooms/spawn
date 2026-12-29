import { DatabaseSync } from "node:sqlite";
import type { Machines } from "@boxd-sh/sdk";
import { machineSpec, type Bench } from "../conformance.ts";
import { BoxdProvider, type BoxdPin, type BoxdGuard } from "../providers/boxd.ts";
import { memoryBench } from "./memory-bench.ts";

type Wire = Record<string, any>;
type Method = { name: string; requestType: Codec; responseType: Codec };
type Codec = { fromPartial(v: Wire): Wire; encode(v: Wire): { finish(): Uint8Array }; decode(bytes: Uint8Array): Wire };
const roundtrip = (codec: Codec, fields: Wire) => codec.decode(codec.encode(codec.fromPartial(fields)).finish());

/** The real Node SDK namespaces and protobuf codecs. Replace only network I/O.
 * A memory guest supplies files, shell and boot proofs. This cannot establish
 * the guarantees of those components on a live provider. */
export async function boxdBench(path = ":memory:") {
  const { Machines, Snapshots, Orgs } = await import("@boxd-sh/sdk");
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
    recover: true, vmCountOffset: 0, loseBefore: "", loseAfter: "", foreign: false, paused: 0,
  };
  const target = (labels: Wire) => ({ computer_id: String(labels["spawn.computer"]), generation: Number(labels["spawn.generation"]) });
  const control = async (name: string, fields: Wire): Promise<Wire> => {
    if (name === "GetOrgMachineLimit") return { orgId: pin.org, maxVms: 10, vmCount: rows.size + flags.vmCountOffset };
    if (name === "ListVms") return { vms: [...rows.values()], elsewhere: flags.foreign ? [{ region: "nyc", count: 1 }] : [] };
    if (name === "ListSnapshots") return { snapshots: [snapshot] };
    if (name === "ListSnapshotVersions") {
      if (fields.name !== pin.snapshot.id) throw Error("Snapshot ID must be pinned");
      return { versions: [snapshot] };
    }
    if (name === "CreateVmFromSnapshot") {
      if (!fields.spec || fields.isolated || Object.keys(fields.labels).length ||
          fields.snapshot !== snapshot.snapshotId) throw Error("Invalid snapshot restore");
      const labels = fields.spec.labels;
      const vm = await guest.provider.ensure(machineSpec(target(labels)), labels["spawn.original"]);
      const machine = { ...size, name: "fixture", vmId: vm.machine, billingOrgId: pin.org, region: pin.region,
        status: "running", diskBytes: pin.diskBytes, sshDisabled: fields.config.network.ssh === false,
        labels, isolated: fields.spec.isolated, egressAllow: fields.spec.egress,
        spec: fields.spec, createdSpec: fields.spec, autoHibernateTimeoutSecs: pin.idleSeconds,
        sourceInfo: { kind: "snapshot", name: snapshot.name, version: fields.version, id: snapshot.snapshotId } };
      rows.set(vm.machine, machine);
      receipts.set(labels["spawn.original"], vm.machine);
      return { vmId: vm.machine, machine, pausedAutomations: flags.paused };
    }
    const row = rows.get(fields.vmId);
    if (!row) throw Error("Unknown fixture machine");
    if (name === "GetVm") return row;
    if (name === "SetAutoHibernateTimeout") row.autoHibernateTimeoutSecs = fields.timeoutSecs;
    else if (name === "DestroyVm") {
      await guest.provider.remove(target(row.labels), "fixture");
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
      if (method.name === flags.loseAfter) throw Error("private provider data");
      return roundtrip(method.responseType, reply);
    },
  } as unknown as ConstructorParameters<typeof Machines>[0];
  const client = { machines: new Machines(transport), snapshots: new Snapshots(transport), orgs: new Orgs(transport) };
  const guard: BoxdGuard = {
    qualified: () => flags.qualified,
    authorize: (_claim, allocation) => {
      if (!flags.allowed) return false;
      // Synthetic host evidence, separate from the SDK's machine quota. A
      // sleeping VM still holds a slot but needs physical memory to wake.
      if (!allocation) return true;
      const total = guest.server.memoryBytes;
      if (!Number.isSafeInteger(total) || total < 0) return false;
      const running = [...rows.values()].filter(vm => vm.status === "running").length;
      return (running + 1) * size.memoryBytes > total ? "no_space" : true;
    },
    recover: async ({ op, action, machine }) => {
      if (!flags.recover) return null;
      if (action === "delete") return machine && deleted.has(machine) ? machine : null;
      return receipts.get(op) ?? null;
    },
    inspect: async (t, machine) => ({
      machine, boot: (await guest.provider.observe(t.computer_id))?.boot ?? null, image: pin.image,
      workspaceBytes: pin.workspaceBytes, isolatedNetwork: true, privateIngress: flags.privateIngress,
      exclusiveWorkspace: true, noInheritedAuthority: flags.clean, ready: flags.ready,
    }),
    guest: () => guest.provider,
  };
  let db = new DatabaseSync(path);
  function open() { return new BoxdProvider(client, db, guard, pin); }
  const bench = {
    ...guest, provider: open(), flags, calls, rows, snapshot, pin, guard,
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

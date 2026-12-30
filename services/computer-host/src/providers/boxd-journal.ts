import type { DatabaseSync } from "node:sqlite";
import { ProviderError } from "../provider.ts";

// This table lives on the trusted host, beside its existing operation journal.
// A row with done=0 is a fence even if the host died *before* the RPC. Never
// infer non-execution from an empty provider list. Keep deletion tombstones.
export type Binding = {
  computer: string;
  generation: number;
  pin: string;
  machine: string | null;
  original: string;
  last: string;
  removed: number;
};

export class BoxdJournal {
  private db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS boxd_binding(
        computer TEXT PRIMARY KEY, generation INTEGER NOT NULL, pin TEXT NOT NULL,
        machine TEXT UNIQUE, original TEXT NOT NULL UNIQUE, last TEXT NOT NULL,
        removed INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE TABLE IF NOT EXISTS boxd_operation(
        op TEXT PRIMARY KEY, computer TEXT NOT NULL, digest TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE TABLE IF NOT EXISTS boxd_residence(
        computer TEXT PRIMARY KEY, disk TEXT NOT NULL UNIQUE, data TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS boxd_transition(
        computer TEXT PRIMARY KEY, data TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS boxd_effect(
        op TEXT NOT NULL, step TEXT NOT NULL, digest TEXT NOT NULL, result TEXT,
        PRIMARY KEY(op,step)
      ) STRICT;
      CREATE UNIQUE INDEX IF NOT EXISTS boxd_open ON boxd_operation(computer) WHERE done<=0;
      CREATE TABLE IF NOT EXISTS boxd_orphan_custody(
        disk TEXT PRIMARY KEY, computer TEXT NOT NULL, generation INTEGER NOT NULL,
        op TEXT NOT NULL UNIQUE, digest TEXT NOT NULL
      ) STRICT;
    `);
  }

  binding(computer: string): Binding | undefined {
    return this.db.prepare("SELECT * FROM boxd_binding WHERE computer=?").get(computer) as Binding | undefined;
  }

  active(): Binding[] {
    return this.db.prepare("SELECT * FROM boxd_binding WHERE removed=0").all() as Binding[];
  }

  // A different client request can help finish an identical replacement,
  // but may never reuse a request identity already bound to another effect.
  allowRecoveryAlias(computer: string, alias: string, digest: string) {
    const seen = this.db.prepare("SELECT * FROM boxd_operation WHERE op=?").get(alias);
    if (seen) {
      if (seen.computer !== computer || seen.digest !== digest || seen.done !== 1) throw new ProviderError("refused");
    } else this.db.prepare("INSERT INTO boxd_operation VALUES(?,?,?,1)").run(alias,computer,digest);
  }

  sweepable(): Binding[] {
    return this.db.prepare(`SELECT b.* FROM boxd_binding b JOIN boxd_residence r ON b.computer=r.computer`).all() as Binding[];
  }
  check(computer: string, op?: string, digest?: string) {
    const row = this.db.prepare("SELECT * FROM boxd_operation WHERE op=?").get(op ?? "");
    if (row?.done === -1) throw new ProviderError("refused");
    if (row && (row.digest !== digest || row.computer !== computer)) throw new ProviderError("refused");
    const pending = this.db.prepare("SELECT op FROM boxd_operation WHERE computer=? AND done<=0").get(computer);
    if (pending && pending.op !== op) throw new ProviderError("unclear");
    return !row ? "new" : row.done === 1 ? "done" : "pending";
  }

  private atomic(fn: () => void) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      fn();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  claim(next: Binding, previous: Binding | undefined, digest: string, capacity?: { limit: number; ids: Set<string> }, plan?: Transition) {
    this.atomic(() => {
      const { computer, last: op } = next;
      if (this.binding(computer)?.last !== previous?.last || this.check(computer, op, digest) !== "new")
        throw new ProviderError("unclear");
      if (capacity) {
        // Include every unconfirmed send, even when the provider still lists
        // no machine. Two processes can have observed the same last free slot.
        const absent = this.active().filter(item => !item.machine || !capacity.ids.has(item.machine));
        if (capacity.ids.size + absent.length >= capacity.limit) throw new ProviderError("no_space");
      }
      if (plan) {
        this.assertWorkspaceAdmission(computer, next.generation, plan);
        this.db.prepare("INSERT INTO boxd_transition VALUES(?,?)").run(computer, JSON.stringify(plan));
      }
      this.db.prepare("INSERT INTO boxd_operation(op, computer, digest) VALUES(?,?,?)").run(op, computer, digest);
      this.db.prepare(`INSERT INTO boxd_binding VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(computer) DO UPDATE SET generation=excluded.generation, pin=excluded.pin,
        machine=excluded.machine, original=excluded.original, last=excluded.last, removed=excluded.removed`)
        .run(computer, next.generation, next.pin, next.machine, next.original, op, next.removed);
    });
  }

  // Persist the exact returned ID even if readiness or subsequent checks fail.
  bind(row: Binding, id: string) {
    const changed = this.db.prepare(`UPDATE boxd_binding SET machine=?
      WHERE computer=? AND last=? AND (machine IS NULL OR machine=?)`).run(id, row.computer, row.last, id);
    if (changed.changes !== 1) throw new ProviderError("unclear");
  }

  // A restore that reported inherited automations stays quarantined. An SDK
  // GetVm does not return the create-only pausedAutomations field.
  quarantineCreate(row: Binding, id: string | null) {
    this.atomic(() => {
      if (this.binding(row.computer)?.last !== row.last || this.pending(row.computer)?.op !== row.last)
        throw new ProviderError("unclear");
      const sent = this.db.prepare("SELECT digest,result FROM boxd_effect WHERE op=? AND step='create'").get(row.last);
      if (!sent || sent.result !== null) throw new ProviderError("unclear");
      if (id) {
        this.received(row, "create", String(sent.digest), id);
        // Preserve the positive response even if the provider returned an ID
        // already held by another computer; never transfer its ownership.
        const owner = this.db.prepare("SELECT computer FROM boxd_binding WHERE machine=?").get(id);
        if (!owner || owner.computer === row.computer) this.bind(row, id);
      }
      const changed = this.db.prepare("UPDATE boxd_operation SET done=-1 WHERE op=? AND computer=? AND done=0")
        .run(row.last, row.computer);
      if (changed.changes !== 1) throw new ProviderError("unclear");
    });
  }

  residence(computer: string): Residence | null {
    const row = this.db.prepare("SELECT data FROM boxd_residence WHERE computer=?").get(computer);
    return row ? JSON.parse(String(row.data)) : null;
  }
  protectedDisk(id: string) {
    return !!this.db.prepare("SELECT 1 FROM boxd_residence WHERE disk=?").get(id) ||
      !!this.db.prepare("SELECT 1 FROM boxd_effect WHERE step IN ('disk','attach') AND result=?").get(id);
  }
  orphanFenced(disk: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM boxd_orphan_custody WHERE disk=?").get(disk) ||
      !!this.db.prepare("SELECT 1 FROM boxd_effect WHERE step='orphan' AND result=?").get(disk);
  }

  hasOpaqueOrphanFence(): boolean {
    return !!this.db.prepare(`SELECT 1 FROM boxd_effect e LEFT JOIN boxd_orphan_custody c ON c.op=e.op
      WHERE e.step='orphan' AND e.result IS NULL AND c.op IS NULL LIMIT 1`).get();
  }

  // Older unresolved sends have no physical identity. An unbound workspace
  // might be that disk, so do not admit fresh workspace transitions until
  // those sends are reconciled. A retained, independently bound workspace
  // is not an adoption, and existing observation is unaffected.
  assertWorkspaceAdmission(computer: string, generation: number, plan: Transition) {
    if (plan.spec && !retainsWorkspace(plan, generation, this.residence(computer)) &&
        this.hasOpaqueOrphanFence()) throw new ProviderError("unclear");
  }

  // The physical disk, not the receipt's computer-derived operation ID, owns
  // the destructive send fence. Keep this tombstone even after confirmation.
  fenceOrphan(row: Binding, disk: string, op: string, digest: string) {
    let accepted = false;
    this.atomic(() => {
      const live = this.binding(row.computer);
      if (!live || live.last !== row.last || live.generation !== row.generation || live.removed ||
          this.pending(row.computer) || this.protectedDisk(disk) || this.orphanFenced(disk)) return;
      // Older unresolved fences have no recoverable physical identity in SQL.
      // Do not allocate a second destructive send until they are reconciled.
      if (this.hasOpaqueOrphanFence()) return;
      if (this.effect(op, "orphan", digest) !== undefined) return;
      const claim = this.db.prepare("INSERT OR IGNORE INTO boxd_orphan_custody VALUES(?,?,?,?,?)")
        .run(disk, row.computer, row.generation, op, digest);
      if (claim.changes !== 1) return;
      this.db.prepare("INSERT INTO boxd_effect VALUES(?, 'orphan', ?, NULL)").run(op, digest);
      accepted = true;
    });
    return accepted;
  }

  // Called only after a positive response or an independently recovered
  // original receipt, and confirmed absent/destroyed provider inventory.
  // An older opaque fence may acquire its exact physical identity here, never
  // through a fresh destructive send.
  completeOrphan(row: Pick<Binding, "computer" | "generation">, disk: string, op: string, digest: string): boolean {
    let completed = false;
    this.atomic(() => {
      const known = this.effect(op, "orphan", digest);
      if (known === undefined || (known !== null && known !== disk)) throw new ProviderError("unclear");
      const owner = this.db.prepare("SELECT * FROM boxd_orphan_custody WHERE disk=?").get(disk);
      if (owner) {
        if (owner.computer !== row.computer || owner.generation !== row.generation ||
            owner.op !== op || owner.digest !== digest) throw new ProviderError("refused");
      } else {
        if (known === disk) return;
        if (this.protectedDisk(disk) || this.orphanFenced(disk)) throw new ProviderError("refused");
        const claim = this.db.prepare("INSERT OR IGNORE INTO boxd_orphan_custody VALUES(?,?,?,?,?)")
          .run(disk, row.computer, row.generation, op, digest);
        if (claim.changes !== 1) throw new ProviderError("refused");
      }
      if (known === disk) return;
      this.received({ last: op }, "orphan", digest, disk);
      completed = true;
    });
    return completed;
  }
  pending(computer: string): Transition | null {
    const row = this.db.prepare("SELECT data FROM boxd_transition WHERE computer=?").get(computer);
    return row ? JSON.parse(String(row.data)) : null;
  }
  // Once a send is possible, only an exact original receipt permits progress.
  effect(op: string, step: string, digest: string): string | null | undefined {
    const row = this.db.prepare("SELECT digest,result FROM boxd_effect WHERE op=? AND step=?").get(op, step);
    if (row && row.digest !== digest) throw new ProviderError("refused");
    return row?.result as string | null | undefined;
  }
  sending(row: Binding, step: string, digest: string) {
    this.atomic(() => {
      const plan = this.pending(row.computer);
      if (this.binding(row.computer)?.last !== row.last || !plan || plan.op !== row.last ||
          this.effect(row.last, step, digest) !== undefined) throw new ProviderError("unclear");
      this.assertWorkspaceAdmission(row.computer, row.generation, plan);
      this.db.prepare("INSERT INTO boxd_effect VALUES(?,?,?,NULL)").run(row.last, step, digest);
    });
  }
  received(row: Pick<Binding, "last">, step: string, digest: string, result: string) {
    const r = this.db.prepare("UPDATE boxd_effect SET result=? WHERE op=? AND step=? AND digest=? AND (result IS NULL OR result=?)")
      .run(result, row.last, step, digest, result);
    if (!r.changes) throw new ProviderError("unclear");
  }

  confirm(row: Binding, remove: boolean, residence?: Residence | null) {
    this.atomic(() => {
      if (this.binding(row.computer)?.last !== row.last) throw new ProviderError("stale");
      if (residence !== undefined) {
        if (residence) this.db.prepare(`INSERT INTO boxd_residence VALUES(?,?,?) ON CONFLICT(computer)
          DO UPDATE SET disk=excluded.disk, data=excluded.data`).run(row.computer, residence.disk, JSON.stringify(residence));
        else this.db.prepare("DELETE FROM boxd_residence WHERE computer=?").run(row.computer);
        this.db.prepare("DELETE FROM boxd_transition WHERE computer=?").run(row.computer);
      }
      if (remove) this.db.prepare("UPDATE boxd_binding SET removed=1 WHERE computer=?").run(row.computer);
      this.db.prepare("UPDATE boxd_operation SET done=1 WHERE op=?").run(row.last);
    });
  }
}

// The disk and snapshot identities are independent of the current machine.
// A discarded computer retains this record. A deleted one retains only its
// generation fence. Older journal rows without provenance need reconciliation.
export type Residence = {
  disk: string; name: string; since: number;
  snapshot: import("./boxd.ts").BoxdPin["snapshot"];
  size: import("../provider.ts").MachineSpec["size"];
  toolset: import("../contract.ts").ToolsetPin;
};
export type Transition = {
  op: string; digest: string; action: "ensure" | "discard" | "delete";
  prior: Binding | null; spec: import("../provider.ts").MachineSpec | null;
  snapshot: Residence["snapshot"] | null;
};

// One predicate for admission, the persisted send fence and transition replay.
export function retainsWorkspace(plan: Transition, generation: number, home: Residence | null): boolean {
  return !!home && (plan.action === "discard" ||
    (plan.spec !== null && (plan.spec.workspace === "keep" || plan.prior?.generation === generation)));
}

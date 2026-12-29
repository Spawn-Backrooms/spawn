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
      CREATE UNIQUE INDEX IF NOT EXISTS boxd_open ON boxd_operation(computer) WHERE done<=0;
    `);
  }

  binding(computer: string): Binding | undefined {
    return this.db.prepare("SELECT * FROM boxd_binding WHERE computer=?").get(computer) as Binding | undefined;
  }

  active(): Binding[] {
    return this.db.prepare("SELECT * FROM boxd_binding WHERE removed=0").all() as Binding[];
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

  claim(next: Binding, previous: Binding | undefined, digest: string, capacity?: { limit: number; ids: Set<string> }) {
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
  quarantine(row: Binding) {
    this.db.prepare("UPDATE boxd_operation SET done=-1 WHERE op=? AND done=0").run(row.last);
  }

  confirm(row: Binding, remove: boolean) {
    this.atomic(() => {
      if (this.binding(row.computer)?.last !== row.last) throw new ProviderError("stale");
      if (remove) this.db.prepare("UPDATE boxd_binding SET removed=1 WHERE computer=?").run(row.computer);
      this.db.prepare("UPDATE boxd_operation SET done=1 WHERE op=?").run(row.last);
    });
  }
}

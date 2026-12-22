import { DatabaseSync } from 'node:sqlite';
import type { MonidSql } from '../../src/monid-budget-ledger.ts';

/** The same narrow surface a Durable Object's SqlStorage gives, on node:sqlite. */
export function sqlOn(db: DatabaseSync): MonidSql {
  let depth = 0;
  return {
    exec: (query, ...bindings) => db.prepare(query).all(...bindings) as Array<Record<string, unknown>>,
    transaction(run) {
      // Nested calls join the outer transaction, as transactionSync allows.
      const name = `t${depth++}`;
      db.exec(`SAVEPOINT ${name}`);
      try {
        const value = run();
        db.exec(`RELEASE ${name}`);
        return value;
      } catch (error) {
        db.exec(`ROLLBACK TO ${name}`);
        db.exec(`RELEASE ${name}`);
        throw error;
      } finally { depth--; }
    },
  };
}
export const memorySql = (): MonidSql => sqlOn(new DatabaseSync(':memory:'));

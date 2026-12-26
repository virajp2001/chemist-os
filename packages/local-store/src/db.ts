/**
 * The device database seen through one small interface, so the same store code runs on `node:sqlite` (tests and
 * tooling), on `@capacitor-community/sqlite` (the Android app) and later on sql.js (web dev build).
 *
 * Rules every caller relies on:
 * - All SQL takes `?` parameters; values are never spliced into SQL text.
 * - Calls on one `LocalDb` run one at a time, in call order. A `transaction` holds the database until it ends, and
 *   other calls made meanwhile wait, so they see the state before or after the transaction, never half of it.
 * - Inside `transaction(fn)`, use ONLY the `tx` handle passed to `fn`. Calling the outer database from inside `fn`
 *   waits for the transaction to end, which never happens (deadlock).
 * - `tx.transaction(fn)` nests with a SAVEPOINT: an error rolls back just the inner part, and is rethrown.
 * - Booleans are stored as INTEGER 0/1; there is no boolean parameter type on purpose.
 */

export type SqlValue = string | number | bigint | null | Uint8Array;
export type SqlRow = Record<string, SqlValue>;

export interface RunResult {
  /** Rows changed by an INSERT, UPDATE or DELETE. */
  changes: number;
}

export interface LocalDb {
  /** Run one statement that returns no rows (INSERT, UPDATE, DELETE, DDL). */
  execute(sql: string, params?: readonly SqlValue[]): Promise<RunResult>;
  /** Run one statement and return its rows. */
  query<T extends SqlRow = SqlRow>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  /** Run several statements without parameters (migrations only). */
  executeScript(sql: string): Promise<void>;
  /** Run `fn` in one transaction: commit when it resolves, roll back when it throws (and rethrow). */
  transaction<T>(fn: (tx: LocalDb) => Promise<T>): Promise<T>;
}

/**
 * What an adapter has to provide: raw access to one SQLite connection. `createLocalDb` adds the ordering, the
 * transaction handling and savepoints on top, so adapters stay small.
 */
export interface SqlDriver {
  run(sql: string, params: readonly SqlValue[]): Promise<RunResult>;
  all(sql: string, params: readonly SqlValue[]): Promise<SqlRow[]>;
  script(sql: string): Promise<void>;
  begin(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
}

export class TransactionClosedError extends Error {
  override readonly name = 'TransactionClosedError';
  constructor() {
    super('this transaction has already ended; use the database, not a saved tx handle');
  }
}

function makeHandle(driver: SqlDriver, depth: number, isOpen: () => boolean): LocalDb {
  function check(): void {
    if (!isOpen()) throw new TransactionClosedError();
  }
  return {
    async execute(sql, params = []) {
      check();
      return driver.run(sql, params);
    },
    async query<T extends SqlRow = SqlRow>(sql: string, params: readonly SqlValue[] = []) {
      check();
      return (await driver.all(sql, params)) as T[];
    },
    async executeScript(sql) {
      check();
      await driver.script(sql);
    },
    async transaction<T>(fn: (tx: LocalDb) => Promise<T>): Promise<T> {
      check();
      // The name is built from an internal counter, never from input.
      const name = `sp_${depth}`;
      await driver.run(`SAVEPOINT ${name}`, []);
      let open = true;
      const inner = makeHandle(driver, depth + 1, () => open && isOpen());
      try {
        const result = await fn(inner);
        open = false;
        await driver.run(`RELEASE ${name}`, []);
        return result;
      } catch (error) {
        open = false;
        await driver.run(`ROLLBACK TO ${name}`, []);
        await driver.run(`RELEASE ${name}`, []);
        throw error;
      }
    }
  };
}

/** Wrap a raw driver into a `LocalDb` that runs calls one at a time and handles transactions. */
export function createLocalDb(driver: SqlDriver): LocalDb {
  let tail: Promise<unknown> = Promise.resolve();

  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = tail.then(fn);
    // Keep the chain going after a failure; the caller still gets the rejection from `run`.
    tail = run.catch(() => undefined);
    return run;
  }

  const always = () => true;
  const direct = makeHandle(driver, 0, always);

  return {
    execute: (sql, params) => serial(() => direct.execute(sql, params)),
    query: <T extends SqlRow = SqlRow>(sql: string, params?: readonly SqlValue[]) =>
      serial(() => direct.query<T>(sql, params)),
    executeScript: (sql) => serial(() => direct.executeScript(sql)),
    transaction: <T>(fn: (tx: LocalDb) => Promise<T>) =>
      serial(async () => {
        await driver.begin();
        let open = true;
        const tx = makeHandle(driver, 1, () => open);
        try {
          const result = await fn(tx);
          open = false;
          await driver.commit();
          return result;
        } catch (error) {
          open = false;
          try {
            await driver.rollback();
          } catch {
            // The original error matters more; SQLite may already have rolled back on its own.
          }
          throw error;
        }
      })
  };
}

/** Read one row or undefined. */
export async function queryOne<T extends SqlRow = SqlRow>(
  db: LocalDb,
  sql: string,
  params?: readonly SqlValue[]
): Promise<T | undefined> {
  const rows = await db.query<T>(sql, params);
  return rows[0];
}

/** Convert a boolean to the INTEGER SQLite stores. */
export function bool(value: boolean): number {
  return value ? 1 : 0;
}

/** Read an INTEGER 0/1 column as a boolean. */
export function asBool(value: SqlValue | undefined): boolean {
  return value === 1 || value === 1n;
}

export function asText(value: SqlValue | undefined): string | null {
  return typeof value === 'string' ? value : null;
}

export function asInt(value: SqlValue | undefined): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  return 0;
}

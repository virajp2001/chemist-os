import { createLocalDb, type LocalDb, type SqlDriver, type SqlRow, type SqlValue } from './db.js';

/**
 * The subset of `@capacitor-community/sqlite`'s `SQLiteDBConnection` this package uses (manual transactions need
 * plugin 5.0.7 or later; names and return shapes as in its APIDBConnection docs). Typed structurally so this package never imports the plugin: the app opens the
 * connection and passes it in.
 *
 * Every call passes `transaction = false`: by default the plugin wraps each `run` / `execute` in its own
 * transaction, which would break the explicit transactions `LocalDb` manages.
 */
export interface CapacitorSqliteConnectionLike {
  execute(
    statements: string,
    transaction?: boolean,
    isSQL92?: boolean
  ): Promise<{ changes?: { changes?: number; lastId?: number } }>;
  query(statement: string, values?: unknown[], isSQL92?: boolean): Promise<{ values?: unknown[] }>;
  run(
    statement: string,
    values?: unknown[],
    transaction?: boolean,
    returnMode?: string,
    isSQL92?: boolean
  ): Promise<{ changes?: { changes?: number; lastId?: number; values?: unknown[] } }>;
  beginTransaction(): Promise<unknown>;
  commitTransaction(): Promise<unknown>;
  rollbackTransaction(): Promise<unknown>;
}

/** Values cross the Capacitor bridge as JSON: only strings, numbers and null survive it unchanged. */
function toBridge(params: readonly SqlValue[]): (string | number | null)[] {
  return params.map((value) => {
    if (value === null || typeof value === 'string') return value;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new TypeError('cannot bind a non-finite number');
      return value;
    }
    throw new TypeError('the Capacitor adapter binds only strings, numbers and null');
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toRow(value: Record<string, unknown>): SqlRow {
  const row: SqlRow = {};
  for (const [key, cell] of Object.entries(value)) {
    if (cell === null || typeof cell === 'string' || typeof cell === 'number' || typeof cell === 'bigint') {
      row[key] = cell;
    } else if (cell === undefined) {
      row[key] = null;
    } else if (cell instanceof Uint8Array) {
      row[key] = cell;
    } else if (Array.isArray(cell) && cell.every((n) => typeof n === 'number')) {
      // BLOBs come back as number arrays over the bridge.
      row[key] = Uint8Array.from(cell);
    } else {
      row[key] = null;
    }
  }
  return row;
}

/** Wrap an open `SQLiteDBConnection` from `@capacitor-community/sqlite`. */
export function fromCapacitorConnection(connection: CapacitorSqliteConnectionLike): LocalDb {
  const driver: SqlDriver = {
    async run(sql, params) {
      const result = await connection.run(sql, toBridge(params), false);
      return { changes: result.changes?.changes ?? 0 };
    },
    async all(sql, params) {
      const result = await connection.query(sql, toBridge(params));
      const rows: SqlRow[] = [];
      for (const value of result.values ?? []) {
        // On iOS the plugin may prepend a row holding only the column names.
        if (!isRecord(value) || 'ios_columns' in value) continue;
        rows.push(toRow(value));
      }
      return rows;
    },
    async script(sql) {
      await connection.execute(sql, false);
    },
    async begin() {
      await connection.beginTransaction();
    },
    async commit() {
      await connection.commitTransaction();
    },
    async rollback() {
      await connection.rollbackTransaction();
    }
  };
  return createLocalDb(driver);
}

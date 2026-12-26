/**
 * `node:sqlite` adapter, for tests and Node tooling only. Exported from `@chemist/local-store/node`, never from the
 * main entry, so the app bundle does not pull in a Node built-in.
 */
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { createLocalDb, type LocalDb, type SqlDriver, type SqlRow, type SqlValue } from './db.js';

/** Most prepared statements kept per connection; dynamic SQL cannot grow the cache without bound. */
const STATEMENT_CACHE_SIZE = 200;

export interface NodeLocalDb extends LocalDb {
  /** The underlying connection, for tests that need to look inside. */
  readonly raw: DatabaseSync;
  close(): void;
}

function toRow(value: unknown): SqlRow {
  return value as SqlRow;
}

/** Wrap an open `DatabaseSync`. */
export function fromNodeSqlite(database: DatabaseSync): NodeLocalDb {
  const cache = new Map<string, StatementSync>();

  function prepare(sql: string): StatementSync {
    const hit = cache.get(sql);
    if (hit) {
      // Re-insert to keep the most recently used statements at the end.
      cache.delete(sql);
      cache.set(sql, hit);
      return hit;
    }
    const statement = database.prepare(sql);
    cache.set(sql, statement);
    if (cache.size > STATEMENT_CACHE_SIZE) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    return statement;
  }

  function bind(params: readonly SqlValue[]): SQLInputValue[] {
    return params.map((value) => value);
  }

  const driver: SqlDriver = {
    async run(sql, params) {
      const result = prepare(sql).run(...bind(params));
      return { changes: Number(result.changes) };
    },
    async all(sql, params) {
      return prepare(sql)
        .all(...bind(params))
        .map(toRow);
    },
    async script(sql) {
      database.exec(sql);
    },
    async begin() {
      database.exec('BEGIN IMMEDIATE');
    },
    async commit() {
      database.exec('COMMIT');
    },
    async rollback() {
      if (database.isTransaction) database.exec('ROLLBACK');
    }
  };

  const db = createLocalDb(driver);
  return Object.assign(db, {
    raw: database,
    close() {
      cache.clear();
      database.close();
    }
  });
}

/** Open a database file (or `:memory:`, the default) with settings suited to one app process. */
export function openNodeDb(path = ':memory:'): NodeLocalDb {
  const database = new DatabaseSync(path);
  database.exec('PRAGMA journal_mode = WAL');
  database.exec('PRAGMA busy_timeout = 5000');
  return fromNodeSqlite(database);
}

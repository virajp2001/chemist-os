import type { OfflineCatalogItem, OfflineCatalogPage } from '@chemist/contracts';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import {
  fromCapacitorConnection,
  indiaDate,
  migrate,
  type CapacitorSqliteConnectionLike,
  type FetchCatalogPage,
  type LocalDb
} from '../src/index.js';
import { openNodeDb } from '../src/node.js';

export const SHOP = '0190a1b2-0000-7000-8000-00000000aaaa';
export const OTHER_SHOP = '0190a1b2-0000-7000-8000-00000000cccc';
export const DEVICE = '0190a1b2-0000-7000-8000-00000000bbbb';
export const T0 = 1_767_225_600_000;
/** Today in India: the default `classesAsOf` of the fake catalogue, so cached classes are fresh in every test run. */
export const TODAY = indiaDate(new Date());

/**
 * Stand-in for `@capacitor-community/sqlite`'s SQLiteDBConnection, backed by node:sqlite. Values and results go
 * through JSON like the real bridge, and `run` / `execute` refuse the plugin's own per-call transactions (the adapter
 * must always pass `transaction = false`).
 */
export class FakeCapacitorConnection implements CapacitorSqliteConnectionLike {
  readonly calls: string[] = [];
  constructor(
    readonly raw: DatabaseSync,
    private readonly iosColumns = false
  ) {}

  private bridge<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
  }

  async execute(statements: string, transaction = true): Promise<{ changes?: { changes?: number } }> {
    this.calls.push('execute');
    if (transaction) throw new Error('adapter must pass transaction = false');
    this.raw.exec(statements);
    return { changes: { changes: 0 } };
  }

  async query(statement: string, values: unknown[] = []): Promise<{ values?: unknown[] }> {
    this.calls.push('query');
    const rows = this.raw.prepare(statement).all(...(this.bridge(values) as SQLInputValue[]));
    const out: unknown[] = this.bridge(rows);
    if (this.iosColumns) out.unshift({ ios_columns: Object.keys(rows[0] ?? {}) });
    return { values: out };
  }

  async run(
    statement: string,
    values: unknown[] = [],
    transaction = true
  ): Promise<{ changes?: { changes?: number; lastId?: number } }> {
    this.calls.push('run');
    if (transaction) throw new Error('adapter must pass transaction = false');
    const result = this.raw.prepare(statement).run(...(this.bridge(values) as SQLInputValue[]));
    return { changes: { changes: Number(result.changes), lastId: Number(result.lastInsertRowid) } };
  }

  async beginTransaction(): Promise<unknown> {
    this.calls.push('begin');
    this.raw.exec('BEGIN');
    return {};
  }

  async commitTransaction(): Promise<unknown> {
    this.calls.push('commit');
    this.raw.exec('COMMIT');
    return {};
  }

  async rollbackTransaction(): Promise<unknown> {
    this.calls.push('rollback');
    if (this.raw.isTransaction) this.raw.exec('ROLLBACK');
    return {};
  }
}

export interface Adapter {
  name: string;
  open(): LocalDb;
}

export const ADAPTERS: Adapter[] = [
  { name: 'node:sqlite', open: () => openNodeDb() },
  {
    name: 'capacitor (structural)',
    open: () => fromCapacitorConnection(new FakeCapacitorConnection(new DatabaseSync(':memory:')))
  }
];

export async function openMigrated(adapter: Adapter = ADAPTERS[0]!): Promise<LocalDb> {
  const db = adapter.open();
  await migrate(db);
  return db;
}

let seq = 0;
/** Deterministic, ordered UUIDs: `n` decides the sort order. */
export function uuid(n: number, prefix = '0190a1b2'): string {
  return `${prefix}-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
}

export function pack(overrides: Partial<OfflineCatalogItem> & { brandName: string }): OfflineCatalogItem {
  seq += 1;
  return {
    id: uuid(seq, '0190f000'),
    manufacturer: 'Micro Labs',
    packType: 'strip of 15 tablets',
    unitsPerPack: 15,
    baseUnit: 'TAB',
    divisible: true,
    gtins: [],
    genericProductId: null,
    compositionKey: null,
    classes: ['H'],
    status: 'ACTIVE',
    ...overrides
  };
}

/** A fake `GET /catalog/offline` over a list of packs, ordered by id like the server. */
export function fakeCatalog(
  items: readonly OfflineCatalogItem[],
  catalogVersion = 'v1',
  classesAsOf = TODAY,
  classesValidUntil: string | null = null
): FetchCatalogPage & { calls: { deviceId: string; after?: string; limit: number }[] } {
  const sorted = [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const calls: { deviceId: string; after?: string; limit: number }[] = [];
  const fetch = async (query: { deviceId: string; after?: string; limit: number }): Promise<OfflineCatalogPage> => {
    calls.push({ ...query });
    const start = query.after === undefined ? 0 : sorted.findIndex((p) => p.id > query.after!);
    const from = start < 0 ? sorted.length : start;
    const page = sorted.slice(from, from + query.limit);
    const last = page[page.length - 1];
    const more = from + page.length < sorted.length;
    return { items: page, next: more && last ? last.id : null, catalogVersion, classesAsOf, classesValidUntil };
  };
  return Object.assign(fetch, { calls });
}

/**
 * Wrap a database so statements matching `shouldFail` throw, at any nesting depth (fault injection for atomicity
 * tests). `shouldFail` sees the SQL text.
 */
export function faultyDb(db: LocalDb, shouldFail: (sql: string) => boolean): LocalDb {
  const fail = (sql: string): void => {
    if (shouldFail(sql)) throw new Error(`injected failure: ${sql.trim().slice(0, 40)}`);
  };
  return {
    async execute(sql, params) {
      fail(sql);
      return db.execute(sql, params);
    },
    async query(sql, params) {
      fail(sql);
      return db.query(sql, params);
    },
    async executeScript(sql) {
      fail(sql);
      return db.executeScript(sql);
    },
    transaction(fn) {
      return db.transaction((tx) => fn(faultyDb(tx, shouldFail)));
    }
  } as LocalDb;
}

export async function schemaOf(db: LocalDb): Promise<{ type: string; name: string; sql: string }[]> {
  return db.query<{ type: string; name: string; sql: string }>(
    "SELECT type, name, coalesce(sql, '') AS sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name"
  );
}

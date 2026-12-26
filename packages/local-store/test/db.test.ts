import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { TransactionClosedError, fromCapacitorConnection, type LocalDb } from '../src/index.js';
import { ADAPTERS, FakeCapacitorConnection } from './helpers.js';

async function setupTable(db: LocalDb): Promise<void> {
  await db.executeScript('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT NOT NULL)');
}

async function values(db: LocalDb): Promise<string[]> {
  return (await db.query<{ v: string }>('SELECT v FROM t ORDER BY id')).map((r) => r.v);
}

describe.each(ADAPTERS)('LocalDb on $name', (adapter) => {
  it('runs parameterised statements and returns rows and change counts', async () => {
    const db = adapter.open();
    await setupTable(db);
    expect(await db.execute('INSERT INTO t (v) VALUES (?), (?)', ['a', "b'); DROP TABLE t; --"])).toEqual({
      changes: 2
    });
    expect(await values(db)).toEqual(['a', "b'); DROP TABLE t; --"]);
    expect(await db.query('SELECT count(*) AS n FROM t WHERE v = ?', ['a'])).toEqual([{ n: 1 }]);
  });

  it('commits a transaction and rolls back a failed one, rethrowing its error', async () => {
    const db = adapter.open();
    await setupTable(db);
    await db.transaction(async (tx) => {
      await tx.execute('INSERT INTO t (v) VALUES (?)', ['kept']);
    });
    await expect(
      db.transaction(async (tx) => {
        await tx.execute('INSERT INTO t (v) VALUES (?)', ['lost']);
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    await expect(
      db.transaction(async (tx) => {
        await tx.execute('INSERT INTO t (v) VALUES (?)', ['lost too']);
        await tx.execute('INSERT INTO t (v) VALUES (NULL)'); // NOT NULL violation
      })
    ).rejects.toThrow();
    expect(await values(db)).toEqual(['kept']);
  });

  it('nests with savepoints: an inner failure rolls back only the inner part', async () => {
    const db = adapter.open();
    await setupTable(db);
    await db.transaction(async (tx) => {
      await tx.execute('INSERT INTO t (v) VALUES (?)', ['outer']);
      await expect(
        tx.transaction(async (inner) => {
          await inner.execute('INSERT INTO t (v) VALUES (?)', ['inner']);
          throw new Error('inner failed');
        })
      ).rejects.toThrow('inner failed');
      await tx.transaction(async (inner) => {
        await inner.execute('INSERT INTO t (v) VALUES (?)', ['inner ok']);
      });
    });
    expect(await values(db)).toEqual(['outer', 'inner ok']);
  });

  it('makes calls issued during a transaction wait for it: they never see half of it', async () => {
    const db = adapter.open();
    await setupTable(db);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const tx = db.transaction(async (t) => {
      await t.execute('INSERT INTO t (v) VALUES (?)', ['first']);
      await gate;
      await t.execute('INSERT INTO t (v) VALUES (?)', ['second']);
    });
    const read = db.query('SELECT count(*) AS n FROM t');
    release();
    await tx;
    expect(await read).toEqual([{ n: 2 }]);
  });

  it('refuses a tx handle used after its transaction ended', async () => {
    const db = adapter.open();
    await setupTable(db);
    let leaked: LocalDb | undefined;
    await db.transaction(async (tx) => {
      leaked = tx;
    });
    await expect(leaked!.query('SELECT 1')).rejects.toBeInstanceOf(TransactionClosedError);
  });

  it('keeps working after a failed call', async () => {
    const db = adapter.open();
    await setupTable(db);
    await expect(db.execute('INSERT INTO nope VALUES (1)')).rejects.toThrow();
    await db.execute('INSERT INTO t (v) VALUES (?)', ['ok']);
    expect(await values(db)).toEqual(['ok']);
  });
});

describe('capacitor adapter specifics', () => {
  it('never lets the plugin open its own per-call transactions and uses its manual transaction API', async () => {
    const conn = new FakeCapacitorConnection(new DatabaseSync(':memory:'));
    const db = fromCapacitorConnection(conn);
    await setupTable(db);
    await db.transaction(async (tx) => {
      await tx.execute('INSERT INTO t (v) VALUES (?)', ['x']);
    });
    expect(conn.calls).toEqual(['execute', 'begin', 'run', 'commit']);
  });

  it('drops the iOS column-name row from query results', async () => {
    const db = fromCapacitorConnection(new FakeCapacitorConnection(new DatabaseSync(':memory:'), true));
    await setupTable(db);
    await db.execute('INSERT INTO t (v) VALUES (?)', ['a']);
    expect(await db.query('SELECT id, v FROM t')).toEqual([{ id: 1, v: 'a' }]);
  });

  it('refuses values the bridge cannot carry', async () => {
    const db = fromCapacitorConnection(new FakeCapacitorConnection(new DatabaseSync(':memory:')));
    await expect(db.query('SELECT ?', [1n])).rejects.toBeInstanceOf(TypeError);
    await expect(db.query('SELECT ?', [Number.NaN])).rejects.toBeInstanceOf(TypeError);
  });
});

describe('package entry points', () => {
  it('keeps node:sqlite out of the main entry (the app bundle)', () => {
    const dir = new URL('../src/', import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts') && f !== 'node.ts');
    expect(files).toContain('index.ts');
    for (const file of files) {
      const source = readFileSync(new URL(file, dir), 'utf8');
      expect(source, file).not.toMatch(/from 'node:/);
      expect(source, file).not.toMatch(/from '\.\/node\.js'/);
    }
  });
});

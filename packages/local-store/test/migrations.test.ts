import { describe, expect, it } from 'vitest';
import {
  LATEST_SCHEMA_VERSION,
  LocalStoreError,
  MIGRATIONS,
  getCatalogInfo,
  getSchemaVersion,
  migrate,
  refreshCatalog,
  searchCatalog,
  type Migration
} from '../src/index.js';
import { ADAPTERS, DEVICE, SHOP, fakeCatalog, faultyDb, pack, schemaOf, uuid } from './helpers.js';

describe.each(ADAPTERS)('migrations on $name', (adapter) => {
  it('builds the latest schema from an empty database', async () => {
    const db = adapter.open();
    expect(await getSchemaVersion(db)).toBe(0);
    const result = await migrate(db);
    expect(result).toEqual({ from: 0, to: LATEST_SCHEMA_VERSION, applied: MIGRATIONS.map((m) => m.version) });
    const names = (await schemaOf(db)).map((o) => o.name);
    for (const table of ['meta', 'outbox', 'sync_cursor', 'feed_tombstone', 'shop', 'membership', 'pharmacist']) {
      expect(names).toContain(table);
    }
    for (const table of ['drug_licence', 'shop_sku', 'sku_alias', 'catalog_pack', 'catalog_pack_staging']) {
      expect(names).toContain(table);
    }
  });

  it('is idempotent: a second run applies nothing and changes nothing', async () => {
    const db = adapter.open();
    await migrate(db);
    const before = await schemaOf(db);
    expect(await migrate(db)).toEqual({ from: LATEST_SCHEMA_VERSION, to: LATEST_SCHEMA_VERSION, applied: [] });
    expect(await schemaOf(db)).toEqual(before);
  });

  it('upgrades from every earlier version to the same schema as a fresh install', async () => {
    const fresh = adapter.open();
    await migrate(fresh);
    const expected = await schemaOf(fresh);
    for (let start = 0; start < LATEST_SCHEMA_VERSION; start += 1) {
      const db = adapter.open();
      await migrate(db, { target: start });
      expect(await getSchemaVersion(db)).toBe(start);
      const result = await migrate(db);
      expect(result.from).toBe(start);
      expect(result.applied).toEqual(MIGRATIONS.filter((m) => m.version > start).map((m) => m.version));
      expect(await schemaOf(db), `from version ${start}`).toEqual(expected);
    }
  });

  it('version 4 copies existing data into the per-shop tables', async () => {
    const db = adapter.open();
    await migrate(db, { target: 3 });
    await db.executeScript(`
      INSERT INTO sync_cursor (shop_id, cursor) VALUES ('${SHOP}', 'c9');
      INSERT INTO shop (id, name, _version) VALUES ('${SHOP}', 'Sharma Medical', '1');
      INSERT INTO membership (id, shop_id, role, active, _version) VALUES ('${uuid(1)}', '${SHOP}', 'OWNER', 1, '2');
      INSERT INTO membership (id, shop_id, role, _version) VALUES ('${uuid(2)}', NULL, 'STAFF', '3');
      INSERT INTO shop_sku (id, shop_id, local_name, units_per_pack, base_unit, active, created_at, updated_at,
        _version, _local_state) VALUES ('${uuid(3)}', '${SHOP}', 'Gripe Water', 150, 'ML', 1, 'x', 'x', NULL, 'PENDING');
      INSERT INTO sku_alias (local_id, server_id, created_at) VALUES ('${uuid(4)}', '${uuid(3)}', 'x');
      INSERT INTO feed_tombstone (entity, id, version) VALUES ('pharmacist', '${uuid(5)}', '4');
    `);
    await migrate(db);
    expect(await db.query('SELECT shop_id, id, role FROM membership')).toEqual([
      { shop_id: SHOP, id: uuid(1), role: 'OWNER' }
    ]);
    expect(await db.query('SELECT shop_id, id, _local_state FROM shop_sku')).toEqual([
      { shop_id: SHOP, id: uuid(3), _local_state: 'PENDING' }
    ]);
    expect(await db.query('SELECT shop_id, local_id, server_id FROM sku_alias')).toEqual([
      { shop_id: SHOP, local_id: uuid(4), server_id: uuid(3) }
    ]);
    expect(await db.query('SELECT shop_id, entity, id, version FROM feed_tombstone')).toEqual([
      { shop_id: SHOP, entity: 'pharmacist', id: uuid(5), version: '4' }
    ]);
    expect(await db.query('SELECT id, name FROM shop')).toEqual([{ id: SHOP, name: 'Sharma Medical' }]);
  });

  it('refuses a database from a newer app', async () => {
    const db = adapter.open();
    await db.executeScript(`PRAGMA user_version = ${LATEST_SCHEMA_VERSION + 1}`);
    const error = await migrate(db).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LocalStoreError);
    expect(error).toMatchObject({ code: 'SCHEMA_TOO_NEW' });
  });

  it('rolls a failing migration back whole, version included', async () => {
    const db = adapter.open();
    const broken: Migration[] = [
      ...MIGRATIONS,
      {
        version: LATEST_SCHEMA_VERSION + 1,
        name: 'broken',
        async up(tx) {
          await tx.executeScript('CREATE TABLE half_done (x INTEGER)');
          throw new Error('migration failed');
        }
      }
    ];
    await expect(migrate(db, { migrations: broken })).rejects.toThrow('migration failed');
    expect(await getSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION);
    expect((await schemaOf(db)).map((o) => o.name)).not.toContain('half_done');
  });
});

describe('full-text index detection', () => {
  it('uses FTS5 trigram when node:sqlite has it', async () => {
    const db = ADAPTERS[0]!.open();
    await migrate(db);
    expect((await getCatalogInfo(db)).fullText).toBe(true);
  });

  it('falls back to scans when the SQLite build has no FTS5, and search still works', async () => {
    const db = faultyDb(ADAPTERS[0]!.open(), (sql) => sql.includes('CREATE VIRTUAL TABLE'));
    await migrate(db);
    expect(await getSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION);
    expect((await getCatalogInfo(db)).fullText).toBe(false);
    await refreshCatalog(db, fakeCatalog([pack({ brandName: 'Dolo 650' }), pack({ brandName: 'Crocin 650' })]), {
      deviceId: DEVICE
    });
    expect((await searchCatalog(db, 'olo 65')).map((h) => h.brandName)).toEqual(['Dolo 650']);
  });
});

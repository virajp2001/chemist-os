import { asInt, queryOne, type LocalDb } from './db.js';
import { LocalStoreError } from './errors.js';

/**
 * Versioned, forward-only schema migrations. The schema version lives in `PRAGMA user_version`; each migration runs
 * in its own transaction together with the version bump, so a crash leaves the database at a whole version.
 * Never edit a released migration: add a new one.
 */
export interface Migration {
  version: number;
  name: string;
  up(tx: LocalDb): Promise<void>;
}

/** Columns shared by the live catalogue table and its staging copy. */
const CATALOG_COLUMNS = `
  id TEXT NOT NULL UNIQUE,
  brand_name TEXT NOT NULL,
  manufacturer TEXT NOT NULL,
  pack_type TEXT NOT NULL,
  units_per_pack INTEGER NOT NULL CHECK (units_per_pack > 0),
  base_unit TEXT NOT NULL,
  divisible INTEGER NOT NULL CHECK (divisible IN (0, 1)),
  gtins TEXT NOT NULL,
  generic_product_id TEXT,
  composition_key TEXT,
  classes TEXT NOT NULL,
  status TEXT NOT NULL,
  norm_name TEXT NOT NULL,
  norm_comp TEXT NOT NULL`;

/**
 * Version 4: every per-shop table is keyed by (shop_id, id), so two shops on one device can never overwrite each
 * other's rows, even with the same id (ids of shop items come from devices). `shop` stays keyed by id: its id IS the
 * shop id. Existing data is copied into the new tables. Rows whose shop is unknown are dropped: feed mirrors with
 * no shop_id (never written by this app), and tombstones / aliases when the shop cannot be told (a tombstone only
 * matters while an older change for the row could still arrive; dropping one is safe because a re-pull delivers the
 * DELETE after the UPSERT it ended).
 */
const SHOP_SCOPED_V4 = `
  CREATE TABLE feed_tombstone_v4 (
    shop_id TEXT NOT NULL,
    entity TEXT NOT NULL,
    id TEXT NOT NULL,
    version TEXT NOT NULL,
    PRIMARY KEY (shop_id, entity, id)
  ) WITHOUT ROWID;
  INSERT INTO feed_tombstone_v4 (shop_id, entity, id, version)
    SELECT (SELECT shop_id FROM sync_cursor), entity, id, version FROM feed_tombstone
    WHERE (SELECT count(*) FROM sync_cursor) = 1;
  DROP TABLE feed_tombstone;
  ALTER TABLE feed_tombstone_v4 RENAME TO feed_tombstone;

  CREATE TABLE membership_v4 (
    shop_id TEXT NOT NULL,
    id TEXT NOT NULL,
    person_id TEXT,
    role TEXT,
    active INTEGER,
    created_at TEXT,
    _version TEXT NOT NULL,
    PRIMARY KEY (shop_id, id)
  );
  INSERT INTO membership_v4 (shop_id, id, person_id, role, active, created_at, _version)
    SELECT shop_id, id, person_id, role, active, created_at, _version FROM membership WHERE shop_id IS NOT NULL;
  DROP TABLE membership;
  ALTER TABLE membership_v4 RENAME TO membership;

  CREATE TABLE pharmacist_v4 (
    shop_id TEXT NOT NULL,
    id TEXT NOT NULL,
    full_name TEXT,
    council_state TEXT,
    registration_no TEXT,
    membership_id TEXT,
    active INTEGER,
    verification_status TEXT,
    verified_at TEXT,
    created_at TEXT,
    _version TEXT NOT NULL,
    PRIMARY KEY (shop_id, id)
  );
  INSERT INTO pharmacist_v4 (shop_id, id, full_name, council_state, registration_no, membership_id, active,
      verification_status, verified_at, created_at, _version)
    SELECT shop_id, id, full_name, council_state, registration_no, membership_id, active, verification_status,
      verified_at, created_at, _version FROM pharmacist WHERE shop_id IS NOT NULL;
  DROP TABLE pharmacist;
  ALTER TABLE pharmacist_v4 RENAME TO pharmacist;

  CREATE TABLE drug_licence_v4 (
    shop_id TEXT NOT NULL,
    id TEXT NOT NULL,
    form TEXT,
    licence_no TEXT,
    issuing_state TEXT,
    valid_from TEXT,
    valid_to TEXT,
    verification_status TEXT,
    verified_at TEXT,
    verified_via TEXT,
    created_at TEXT,
    _version TEXT NOT NULL,
    PRIMARY KEY (shop_id, id)
  );
  INSERT INTO drug_licence_v4 (shop_id, id, form, licence_no, issuing_state, valid_from, valid_to,
      verification_status, verified_at, verified_via, created_at, _version)
    SELECT shop_id, id, form, licence_no, issuing_state, valid_from, valid_to, verification_status, verified_at,
      verified_via, created_at, _version FROM drug_licence WHERE shop_id IS NOT NULL;
  DROP TABLE drug_licence;
  ALTER TABLE drug_licence_v4 RENAME TO drug_licence;

  CREATE TABLE shop_sku_v4 (
    shop_id TEXT NOT NULL,
    id TEXT NOT NULL,
    brand_product_id TEXT,
    local_name TEXT,
    local_manufacturer TEXT,
    local_pack_label TEXT,
    units_per_pack INTEGER NOT NULL CHECK (units_per_pack > 0),
    base_unit TEXT NOT NULL,
    rack TEXT,
    reorder_level_base INTEGER NOT NULL DEFAULT 0 CHECK (reorder_level_base >= 0),
    active INTEGER NOT NULL CHECK (active IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    _version TEXT,
    _local_state TEXT NOT NULL DEFAULT 'SYNCED' CHECK (_local_state IN ('PENDING', 'SYNCED', 'REJECTED')),
    _norm_name TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (shop_id, id)
  );
  INSERT INTO shop_sku_v4 SELECT shop_id, id, brand_product_id, local_name, local_manufacturer, local_pack_label,
      units_per_pack, base_unit, rack, reorder_level_base, active, created_at, updated_at, _version, _local_state,
      _norm_name FROM shop_sku;
  DROP TABLE shop_sku;
  ALTER TABLE shop_sku_v4 RENAME TO shop_sku;
  CREATE INDEX shop_sku_shop ON shop_sku (shop_id, active);
  CREATE INDEX shop_sku_brand ON shop_sku (shop_id, brand_product_id);

  CREATE TABLE sku_alias_v4 (
    shop_id TEXT NOT NULL,
    local_id TEXT NOT NULL,
    server_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (shop_id, local_id)
  ) WITHOUT ROWID;
  INSERT OR IGNORE INTO sku_alias_v4 (shop_id, local_id, server_id, created_at)
    SELECT k.shop_id, a.local_id, a.server_id, a.created_at FROM sku_alias a JOIN shop_sku k ON k.id = a.server_id;
  DROP TABLE sku_alias;
  ALTER TABLE sku_alias_v4 RENAME TO sku_alias;
`;

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'core: meta, outbox, cursors, feed mirrors',
    async up(tx) {
      await tx.executeScript(`
        CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

        CREATE TABLE outbox (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          op_id TEXT NOT NULL UNIQUE,
          type TEXT NOT NULL,
          hlc TEXT NOT NULL,
          payload TEXT NOT NULL,
          rejected INTEGER NOT NULL DEFAULT 0 CHECK (rejected IN (0, 1)),
          reject_code TEXT,
          reject_message TEXT
        );
        CREATE INDEX outbox_pending ON outbox (rejected, seq);

        CREATE TABLE sync_cursor (shop_id TEXT PRIMARY KEY, cursor TEXT NOT NULL) WITHOUT ROWID;

        CREATE TABLE feed_tombstone (
          entity TEXT NOT NULL,
          id TEXT NOT NULL,
          version TEXT NOT NULL,
          PRIMARY KEY (entity, id)
        ) WITHOUT ROWID;

        CREATE TABLE shop (
          id TEXT PRIMARY KEY,
          name TEXT,
          status TEXT,
          tier TEXT,
          address_line TEXT,
          pincode TEXT,
          state_code TEXT,
          district_lgd_code INTEGER,
          location_accuracy_m INTEGER,
          timezone TEXT,
          gst_status TEXT,
          gstin TEXT,
          verified_at TEXT,
          created_at TEXT,
          _version TEXT NOT NULL
        );

        CREATE TABLE membership (
          id TEXT PRIMARY KEY,
          shop_id TEXT,
          person_id TEXT,
          role TEXT,
          active INTEGER,
          created_at TEXT,
          _version TEXT NOT NULL
        );
        CREATE INDEX membership_shop ON membership (shop_id);

        CREATE TABLE pharmacist (
          id TEXT PRIMARY KEY,
          shop_id TEXT,
          full_name TEXT,
          council_state TEXT,
          registration_no TEXT,
          membership_id TEXT,
          active INTEGER,
          verification_status TEXT,
          verified_at TEXT,
          created_at TEXT,
          _version TEXT NOT NULL
        );
        CREATE INDEX pharmacist_shop ON pharmacist (shop_id);

        CREATE TABLE drug_licence (
          id TEXT PRIMARY KEY,
          shop_id TEXT,
          form TEXT,
          licence_no TEXT,
          issuing_state TEXT,
          valid_from TEXT,
          valid_to TEXT,
          verification_status TEXT,
          verified_at TEXT,
          verified_via TEXT,
          created_at TEXT,
          _version TEXT NOT NULL
        );
        CREATE INDEX drug_licence_shop ON drug_licence (shop_id);

        -- _version is NULL while the row exists only on this device (written optimistically, not yet in the feed).
        CREATE TABLE shop_sku (
          id TEXT PRIMARY KEY,
          shop_id TEXT NOT NULL,
          brand_product_id TEXT,
          local_name TEXT,
          local_manufacturer TEXT,
          local_pack_label TEXT,
          units_per_pack INTEGER NOT NULL CHECK (units_per_pack > 0),
          base_unit TEXT NOT NULL,
          rack TEXT,
          reorder_level_base INTEGER NOT NULL DEFAULT 0 CHECK (reorder_level_base >= 0),
          active INTEGER NOT NULL CHECK (active IN (0, 1)),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          _version TEXT,
          _local_state TEXT NOT NULL DEFAULT 'SYNCED' CHECK (_local_state IN ('PENDING', 'SYNCED', 'REJECTED')),
          _norm_name TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX shop_sku_shop ON shop_sku (shop_id, active);
        CREATE INDEX shop_sku_brand ON shop_sku (shop_id, brand_product_id);

        -- A device-made SKU id that the server merged into another SKU: later references must use server_id.
        CREATE TABLE sku_alias (
          local_id TEXT PRIMARY KEY,
          server_id TEXT NOT NULL,
          created_at TEXT NOT NULL
        ) WITHOUT ROWID;
      `);
    }
  },
  {
    version: 2,
    name: 'offline catalogue cache',
    async up(tx) {
      await tx.executeScript(`
        CREATE TABLE catalog_pack (rid INTEGER PRIMARY KEY, ${CATALOG_COLUMNS});
        CREATE INDEX catalog_pack_norm_name ON catalog_pack (norm_name);
        CREATE TABLE catalog_pack_staging (${CATALOG_COLUMNS});
      `);
    }
  },
  {
    version: 3,
    name: 'catalogue full-text index (when the SQLite build has FTS5 with the trigram tokenizer)',
    async up(tx) {
      let available = true;
      try {
        await tx.transaction(async (probe) => {
          // Contentless: the index holds only rowids of catalog_pack; search reads the columns from the table.
          await probe.executeScript(
            "CREATE VIRTUAL TABLE catalog_pack_fts USING fts5(norm_name, norm_comp, content = '', tokenize = 'trigram')"
          );
        });
      } catch {
        // FTS5 or the trigram tokenizer (SQLite 3.34+) is missing: search falls back to plain scans.
        available = false;
      }
      await tx.execute(
        "INSERT INTO meta (key, value) VALUES ('catalog.fts', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        [available ? '1' : '0']
      );
    }
  },
  {
    version: 4,
    name: 'per-shop keys: (shop_id, id) for feed mirrors, shop items, tombstones and aliases',
    async up(tx) {
      await tx.executeScript(SHOP_SCOPED_V4);
    }
  }
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS.reduce((max, m) => Math.max(max, m.version), 0);

export async function getSchemaVersion(db: LocalDb): Promise<number> {
  const row = await queryOne(db, 'PRAGMA user_version');
  return asInt(row?.user_version);
}

export interface MigrateOptions {
  /** Stop at this version (tests use it to build every earlier schema). Default: the latest. */
  target?: number;
  /** Override the migration list (tests). */
  migrations?: readonly Migration[];
}

export interface MigrateResult {
  from: number;
  to: number;
  applied: number[];
}

/**
 * Bring the schema up to date. Safe to call on every app start: a database that is already current is left alone.
 * Throws `SCHEMA_TOO_NEW` when the database was written by a newer app (a downgrade): the app must not touch it.
 */
export async function migrate(db: LocalDb, options: MigrateOptions = {}): Promise<MigrateResult> {
  const migrations = [...(options.migrations ?? MIGRATIONS)].sort((a, b) => a.version - b.version);
  const latest = migrations.reduce((max, m) => Math.max(max, m.version), 0);
  const target = options.target ?? latest;
  const from = await getSchemaVersion(db);
  if (from > latest) {
    throw new LocalStoreError('SCHEMA_TOO_NEW', `database schema ${from} is newer than this app supports (${latest})`);
  }
  const applied: number[] = [];
  for (const migration of migrations) {
    if (migration.version <= from || migration.version > target) continue;
    if (!Number.isInteger(migration.version) || migration.version < 1) {
      throw new RangeError('migration versions must be positive integers');
    }
    await db.transaction(async (tx) => {
      // Re-check inside the transaction, in case two callers raced to migrate the same database.
      const current = await getSchemaVersion(tx);
      if (current >= migration.version) return;
      await migration.up(tx);
      // PRAGMA takes no parameters; the value is an integer from the list above, never input.
      await tx.executeScript(`PRAGMA user_version = ${migration.version}`);
      applied.push(migration.version);
    });
  }
  return { from, to: await getSchemaVersion(db), applied };
}

import { asText, queryOne, type LocalDb } from './db.js';

/** Small key/value settings table (catalogue version, last HLC, ...). */
export async function getMeta(db: LocalDb, key: string): Promise<string | undefined> {
  const row = await queryOne(db, 'SELECT value FROM meta WHERE key = ?', [key]);
  return asText(row?.value) ?? undefined;
}

export async function setMeta(db: LocalDb, key: string, value: string): Promise<void> {
  await db.execute(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    [key, value]
  );
}

export async function deleteMeta(db: LocalDb, ...keys: string[]): Promise<void> {
  for (const key of keys) await db.execute('DELETE FROM meta WHERE key = ?', [key]);
}

export const META_KEYS = {
  catalogVersion: 'catalog.version',
  catalogClassesAsOf: 'catalog.classes_as_of',
  catalogClassesValidUntil: 'catalog.classes_valid_until',
  catalogRefreshedAt: 'catalog.refreshed_at',
  catalogFts: 'catalog.fts',
  catalogStagingVersion: 'catalog.staging_version',
  catalogStagingAfter: 'catalog.staging_after',
  catalogStagingPages: 'catalog.staging_pages',
  lastHlc: 'sync.last_hlc'
} as const;

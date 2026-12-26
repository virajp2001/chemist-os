import {
  OFFLINE_CATALOG_LIMITS,
  offlineCatalogPageSchema,
  type OfflineCatalogItem,
  type OfflineCatalogPage
} from '@chemist/contracts';
import { asBool, asInt, asText, bool, queryOne, type LocalDb, type SqlRow, type SqlValue } from './db.js';
import { LocalStoreError } from './errors.js';
import { META_KEYS, deleteMeta, getMeta, setMeta } from './meta.js';
import { normalizeSearchText, prefixUpperBound, searchTokens } from './normalize.js';

/**
 * Offline catalogue cache: the ACTIVE master brand packs from `GET /catalog/offline`, kept on the device for search
 * and for the details of shop SKUs.
 *
 * Refresh downloads into a staging table page by page (each page in its own short transaction, so the app stays
 * responsive and search keeps using the live table), then swaps staging into the live table in ONE transaction.
 * Search therefore sees the old catalogue or the new one, never a mix. The download restarts from the first page
 * when the server's `catalogVersion` changes in the middle, and an interrupted download resumes from the last
 * stored page next time if the version is still the same. The version does not change at midnight by itself (only
 * when packs or classes change, including a dated classification starting), so an unchanged catalogue is never
 * downloaded again; a check that finds it unchanged still records the server's `classesAsOf` / `classesValidUntil`.
 *
 * Freshness: the cached classes are stale from `classesValidUntil` on (a dated change is due) or when they were
 * last confirmed more than `CLASSES_MAX_AGE_DAYS` ago. Items that need a prescription are then blocked
 * (`STALE_CLASSES`) until a refresh.
 */

/** Cached classes older than this (by `classesAsOf`) are stale. */
export const CLASSES_MAX_AGE_DAYS = 7;

export type FetchCatalogPage = (query: {
  deviceId: string;
  after?: string;
  limit: number;
}) => Promise<OfflineCatalogPage>;

export interface RefreshCatalogOptions {
  /** This device's id (the one the login is bound to); the server only serves registered sync devices. */
  deviceId: string;
  /** Items per page. Default `OFFLINE_CATALOG_LIMITS.defaultLimit`. */
  pageSize?: number;
  /** Restarts allowed when the catalogue changes mid-download before giving up. Default 3. */
  maxRestarts?: number;
  /** Most pages fetched in one call (guards against a server that never ends). Default 1000. */
  maxPages?: number;
  /** Download even when the server version equals the cached one. */
  force?: boolean;
}

export interface RefreshCatalogResult {
  status: 'updated' | 'unchanged';
  catalogVersion: string;
  classesAsOf: string;
  /** Packs in the live cache after the call. */
  packs: number;
  /** Pages fetched by this call. */
  pages: number;
  restarts: number;
  /** True when this call continued a download an earlier call had started. */
  resumed: boolean;
}

export interface CatalogInfo {
  catalogVersion: string | undefined;
  classesAsOf: string | undefined;
  classesValidUntil: string | undefined;
  refreshedAt: string | undefined;
  packs: number;
  /** True when this SQLite build has FTS5 with the trigram tokenizer and search uses it. */
  fullText: boolean;
}

const COLUMNS = [
  'id',
  'brand_name',
  'manufacturer',
  'pack_type',
  'units_per_pack',
  'base_unit',
  'divisible',
  'gtins',
  'generic_product_id',
  'composition_key',
  'classes',
  'status',
  'norm_name',
  'norm_comp'
] as const;
const COLUMN_LIST = COLUMNS.join(', ');
/** Rows per multi-row INSERT: 64 x 14 = 896 parameters, under SQLite's oldest default limit of 999. */
const INSERT_CHUNK = 64;

function itemValues(item: OfflineCatalogItem): SqlValue[] {
  return [
    item.id,
    item.brandName,
    item.manufacturer,
    item.packType,
    item.unitsPerPack,
    item.baseUnit,
    bool(item.divisible),
    JSON.stringify(item.gtins),
    item.genericProductId,
    item.compositionKey,
    JSON.stringify(item.classes),
    item.status,
    normalizeSearchText(item.brandName),
    normalizeSearchText(item.compositionKey ?? '')
  ];
}

async function insertStaging(tx: LocalDb, items: readonly OfflineCatalogItem[]): Promise<void> {
  const rowPlaceholder = `(${COLUMNS.map(() => '?').join(', ')})`;
  const updates = COLUMNS.filter((c) => c !== 'id')
    .map((c) => `${c} = excluded.${c}`)
    .join(', ');
  for (let start = 0; start < items.length; start += INSERT_CHUNK) {
    const chunk = items.slice(start, start + INSERT_CHUNK);
    await tx.execute(
      `INSERT INTO catalog_pack_staging (${COLUMN_LIST}) VALUES ${chunk.map(() => rowPlaceholder).join(', ')}
       ON CONFLICT (id) DO UPDATE SET ${updates}`,
      chunk.flatMap(itemValues)
    );
  }
}

async function resetStaging(db: LocalDb): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute('DELETE FROM catalog_pack_staging');
    await deleteMeta(tx, META_KEYS.catalogStagingVersion, META_KEYS.catalogStagingAfter, META_KEYS.catalogStagingPages);
  });
}

async function hasFullText(db: LocalDb): Promise<boolean> {
  return (await getMeta(db, META_KEYS.catalogFts)) === '1';
}

/** Staging identity: the catalogue version only (it already moves when classes change on a date). */
function stagingKey(page: Pick<OfflineCatalogPage, 'catalogVersion'>): string {
  return page.catalogVersion;
}

/** Remember when the server last confirmed the classes (and until when they hold). */
async function recordClassesDates(tx: LocalDb, page: OfflineCatalogPage): Promise<void> {
  await setMeta(tx, META_KEYS.catalogClassesAsOf, page.classesAsOf);
  if (page.classesValidUntil === null) await deleteMeta(tx, META_KEYS.catalogClassesValidUntil);
  else await setMeta(tx, META_KEYS.catalogClassesValidUntil, page.classesValidUntil);
}

/** Today's date in India (IST is UTC+05:30 all year), as the server's business date. */
export function indiaDate(now: Date): string {
  return new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

export interface ClassesFreshness {
  stale: boolean;
  classesAsOf: string | undefined;
  classesValidUntil: string | undefined;
}

/**
 * Whether the cached classes can still be trusted on `now`: stale when never downloaded, from the day
 * `classesValidUntil` on (a dated classification change is due that day), or when `classesAsOf` is more than
 * `CLASSES_MAX_AGE_DAYS` days old.
 */
export async function getClassesFreshness(db: LocalDb, now: Date = new Date()): Promise<ClassesFreshness> {
  const classesAsOf = await getMeta(db, META_KEYS.catalogClassesAsOf);
  const classesValidUntil = await getMeta(db, META_KEYS.catalogClassesValidUntil);
  const today = indiaDate(now);
  let stale = classesAsOf === undefined;
  if (classesValidUntil !== undefined && today >= classesValidUntil) stale = true;
  if (classesAsOf !== undefined) {
    const ageDays = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${classesAsOf}T00:00:00Z`)) / 86_400_000;
    if (!(ageDays <= CLASSES_MAX_AGE_DAYS)) stale = true;
  }
  return { stale, classesAsOf, classesValidUntil };
}

async function swapIn(tx: LocalDb, page: OfflineCatalogPage): Promise<void> {
  await tx.execute('DELETE FROM catalog_pack');
  await tx.execute(`INSERT INTO catalog_pack (${COLUMN_LIST}) SELECT ${COLUMN_LIST} FROM catalog_pack_staging`);
  if (await hasFullText(tx)) {
    await tx.execute("INSERT INTO catalog_pack_fts (catalog_pack_fts) VALUES ('delete-all')");
    await tx.execute(
      'INSERT INTO catalog_pack_fts (rowid, norm_name, norm_comp) SELECT rid, norm_name, norm_comp FROM catalog_pack'
    );
  }
  await tx.execute('DELETE FROM catalog_pack_staging');
  await deleteMeta(tx, META_KEYS.catalogStagingVersion, META_KEYS.catalogStagingAfter, META_KEYS.catalogStagingPages);
  await setMeta(tx, META_KEYS.catalogVersion, page.catalogVersion);
  await recordClassesDates(tx, page);
  await setMeta(tx, META_KEYS.catalogRefreshedAt, new Date().toISOString());
}

async function countPacks(db: LocalDb): Promise<number> {
  return asInt((await queryOne(db, 'SELECT count(*) AS n FROM catalog_pack'))?.n);
}

function invalid(message: string): LocalStoreError {
  return new LocalStoreError('CATALOG_INVALID_PAGE', message);
}

/**
 * Download the offline catalogue and swap it in atomically. Returns `unchanged` without touching the packs when the
 * server's version equals the cached one (unless `force`); the classes dates are still recorded. Throws `CATALOG_INVALID_PAGE` for a page
 * that breaks the contract and `CATALOG_UNSTABLE` when the catalogue changed more than `maxRestarts` times; the live
 * cache is untouched in both cases. Errors from `fetchPage` (offline) propagate, and the download resumes next call.
 */
export async function refreshCatalog(
  db: LocalDb,
  fetchPage: FetchCatalogPage,
  options: RefreshCatalogOptions
): Promise<RefreshCatalogResult> {
  const { deviceId } = options;
  const pageSize = Math.min(
    Math.max(Math.trunc(options.pageSize ?? OFFLINE_CATALOG_LIMITS.defaultLimit), 1),
    OFFLINE_CATALOG_LIMITS.maxLimit
  );
  const maxRestarts = Math.max(options.maxRestarts ?? 3, 0);
  const maxPages = Math.max(options.maxPages ?? 1000, 1);

  const liveKey = stagingKey({ catalogVersion: (await getMeta(db, META_KEYS.catalogVersion)) ?? '' });
  const hasLive = (await getMeta(db, META_KEYS.catalogVersion)) !== undefined;

  let expected = await getMeta(db, META_KEYS.catalogStagingVersion);
  let after = await getMeta(db, META_KEYS.catalogStagingAfter);
  let stagedPages = Number(await getMeta(db, META_KEYS.catalogStagingPages)) || 0;
  const resumed = expected !== undefined && after !== undefined;
  if (!resumed) {
    await resetStaging(db);
    expected = undefined;
    after = undefined;
    stagedPages = 0;
  }

  let pages = 0;
  let restarts = 0;
  for (;;) {
    if (pages >= maxPages) throw invalid(`catalogue did not finish within ${maxPages} pages`);
    const raw = await fetchPage(
      after !== undefined ? { deviceId, after, limit: pageSize } : { deviceId, limit: pageSize }
    );
    const parsed = offlineCatalogPageSchema.safeParse(raw);
    if (!parsed.success) throw invalid('catalogue page does not match the contract');
    const page = parsed.data;
    pages += 1;
    const key = stagingKey(page);

    if (expected === undefined) {
      if (!options.force && hasLive && key === liveKey) {
        await db.transaction((tx) => recordClassesDates(tx, page));
        return {
          status: 'unchanged',
          catalogVersion: page.catalogVersion,
          classesAsOf: page.classesAsOf,
          packs: await countPacks(db),
          pages,
          restarts,
          resumed
        };
      }
      expected = key;
    } else if (key !== expected) {
      restarts += 1;
      await resetStaging(db);
      if (restarts > maxRestarts) {
        throw new LocalStoreError('CATALOG_UNSTABLE', 'catalogue kept changing during the download');
      }
      expected = undefined;
      after = undefined;
      stagedPages = 0;
      continue;
    }

    if (page.next !== null) {
      // Pages are ordered by id: the next position must move forward, or the loop would never end.
      if (page.items.length === 0 || (after !== undefined && page.next <= after)) {
        throw invalid('catalogue page did not advance');
      }
    }
    if (page.items.some((item) => after !== undefined && item.id <= after)) {
      throw invalid('catalogue page went backwards');
    }

    const stagingVersion = expected;
    stagedPages += 1;
    const pageCount = stagedPages;
    const done = page.next === null;
    await db.transaction(async (tx) => {
      await insertStaging(tx, page.items);
      if (done) {
        await swapIn(tx, page);
        return;
      }
      await setMeta(tx, META_KEYS.catalogStagingVersion, stagingVersion);
      await setMeta(tx, META_KEYS.catalogStagingAfter, page.next ?? '');
      await setMeta(tx, META_KEYS.catalogStagingPages, String(pageCount));
    });
    if (done) {
      return {
        status: 'updated',
        catalogVersion: page.catalogVersion,
        classesAsOf: page.classesAsOf,
        packs: await countPacks(db),
        pages,
        restarts,
        resumed
      };
    }
    after = page.next ?? undefined;
  }
}

export async function getCatalogInfo(db: LocalDb): Promise<CatalogInfo> {
  return {
    catalogVersion: await getMeta(db, META_KEYS.catalogVersion),
    classesAsOf: await getMeta(db, META_KEYS.catalogClassesAsOf),
    classesValidUntil: await getMeta(db, META_KEYS.catalogClassesValidUntil),
    refreshedAt: await getMeta(db, META_KEYS.catalogRefreshedAt),
    packs: await countPacks(db),
    fullText: await hasFullText(db)
  };
}

// ── Search ───────────────────────────────────────────────────────────────

export type CatalogMatch = 'gtin' | 'prefix' | 'name' | 'composition' | 'words';

export interface CatalogHit extends OfflineCatalogItem {
  /** Why this pack matched; results are ordered by this, in the order of the union above. */
  match: CatalogMatch;
}

export interface SearchCatalogOptions {
  /** Default 20, at most 200. */
  limit?: number;
  /** `auto` uses the full-text index when the SQLite build has it. `scan` forces plain scans (tests, benchmarks). */
  engine?: 'auto' | 'fts' | 'scan';
}

function parseStringArray(value: SqlValue | undefined): string[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function rowToCatalogItem(row: SqlRow): OfflineCatalogItem {
  const classes = parseStringArray(row.classes);
  return {
    id: asText(row.id) ?? '',
    brandName: asText(row.brand_name) ?? '',
    manufacturer: asText(row.manufacturer) ?? '',
    packType: asText(row.pack_type) ?? '',
    unitsPerPack: asInt(row.units_per_pack),
    baseUnit: (asText(row.base_unit) ?? 'UNIT') as OfflineCatalogItem['baseUnit'],
    divisible: asBool(row.divisible),
    gtins: parseStringArray(row.gtins),
    genericProductId: asText(row.generic_product_id),
    compositionKey: asText(row.composition_key),
    // Stored classes were validated against the contract on the way in; an unreadable value fails closed.
    classes: (classes.length > 0 ? classes : ['UNCLASSIFIED']) as OfflineCatalogItem['classes'],
    status: asText(row.status) ?? ''
  };
}

export async function getCatalogPack(db: LocalDb, id: string): Promise<OfflineCatalogItem | undefined> {
  const row = await queryOne(db, `SELECT ${COLUMN_LIST} FROM catalog_pack WHERE id = ?`, [id]);
  return row ? rowToCatalogItem(row) : undefined;
}

/**
 * Search the cached catalogue. The query is normalised like the stored keys (case, spaces and punctuation folded,
 * so "dolo650" finds "Dolo 650"). Results, in order:
 * 1. `gtin`: the query is a barcode (8 to 14 digits) of the pack;
 * 2. `prefix`: the brand name starts with the query (index range scan);
 * 3. `name`: the brand name contains it (earlier position, then shorter name first);
 * 4. `composition`: the composition contains it ("paracetamol 650" finds every brand of that strength);
 * 5. `words`: every word of a multi-word query is in the name or composition ("para 650").
 */
export async function searchCatalog(db: LocalDb, q: string, options: SearchCatalogOptions = {}): Promise<CatalogHit[]> {
  const needle = normalizeSearchText(q);
  if (needle.length === 0) return [];
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 20), 1), 200);
  const engine = options.engine ?? 'auto';
  const fullText = engine !== 'scan' && needle.length >= 3 && (await hasFullText(db));

  const hits: CatalogHit[] = [];
  const seen = new Set<string>();
  const take = (rows: SqlRow[], match: CatalogMatch): void => {
    for (const row of rows) {
      if (hits.length >= limit) return;
      const item = rowToCatalogItem(row);
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      hits.push({ ...item, match });
    }
  };
  /** Ask for enough rows that, after dropping ones already found, the page can still fill up. */
  const want = (): number => limit - hits.length + seen.size;

  if (/^\d{8,14}$/.test(needle)) {
    take(
      await db.query(`SELECT ${COLUMN_LIST} FROM catalog_pack WHERE instr(gtins, ?) > 0 ORDER BY brand_name LIMIT ?`, [
        JSON.stringify(needle),
        want()
      ]),
      'gtin'
    );
  }

  if (hits.length < limit) {
    take(
      await db.query(
        `SELECT ${COLUMN_LIST} FROM catalog_pack WHERE norm_name >= ? AND norm_name < ?
         ORDER BY norm_name, brand_name, id LIMIT ?`,
        [needle, prefixUpperBound(needle), want()]
      ),
      'prefix'
    );
  }

  for (const [column, match] of [
    ['norm_name', 'name'],
    ['norm_comp', 'composition']
  ] as const) {
    if (hits.length >= limit) break;
    const order = `ORDER BY instr(${column}, ?), length(${column}), brand_name, id LIMIT ?`;
    const rows = fullText
      ? await db.query(
          `SELECT ${COLUMN_LIST} FROM catalog_pack WHERE rid IN
             (SELECT rowid FROM catalog_pack_fts WHERE catalog_pack_fts MATCH ?) ${order}`,
          // The needle holds only letters and digits, so it cannot break out of the quoted FTS5 phrase.
          [`${column} : "${needle}"`, needle, want()]
        )
      : await db.query(`SELECT ${COLUMN_LIST} FROM catalog_pack WHERE instr(${column}, ?) > 0 ${order}`, [
          needle,
          needle,
          want()
        ]);
    take(rows, match);
  }

  const words = searchTokens(q);
  if (hits.length < limit && words.length >= 2) {
    const where = words.map(() => '(instr(norm_name, ?) > 0 OR instr(norm_comp, ?) > 0)').join(' AND ');
    take(
      await db.query(`SELECT ${COLUMN_LIST} FROM catalog_pack WHERE ${where} ORDER BY brand_name, id LIMIT ?`, [
        ...words.flatMap((w) => [w, w]),
        want()
      ]),
      'words'
    );
  }
  return hits;
}

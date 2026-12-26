import type { OfflineCatalogItem, OfflineCatalogPage } from '@chemist/contracts';
import { describe, expect, it } from 'vitest';
import {
  LocalStoreError,
  getCatalogInfo,
  getClassesFreshness,
  getCatalogPack,
  normalizeSearchText,
  refreshCatalog,
  searchCatalog,
  type FetchCatalogPage,
  type LocalDb
} from '../src/index.js';
import { ADAPTERS, DEVICE, TODAY, fakeCatalog, faultyDb, openMigrated, pack } from './helpers.js';

const OLD = [
  pack({ brandName: 'Old Dolo 650' }),
  pack({ brandName: 'Old Crocin' }),
  pack({ brandName: 'Old Calpol' }),
  pack({ brandName: 'Old Pacimol' })
];
const NEW = [
  pack({ brandName: 'New Dolo 650' }),
  pack({ brandName: 'New Crocin' }),
  pack({ brandName: 'New Calpol' }),
  pack({ brandName: 'New Pacimol' }),
  pack({ brandName: 'New Sumo' })
];

async function names(db: LocalDb, q: string): Promise<string[]> {
  return (await searchCatalog(db, q, { limit: 50 })).map((h) => h.brandName);
}

/** Every name in a result set comes from one catalogue generation. */
function generation(result: string[]): 'old' | 'new' | 'empty' | 'mixed' {
  if (result.length === 0) return 'empty';
  if (result.every((n) => n.startsWith('Old'))) return 'old';
  if (result.every((n) => n.startsWith('New'))) return 'new';
  return 'mixed';
}

describe('normalizeSearchText', () => {
  it('folds case, spaces, punctuation and accents', () => {
    expect(normalizeSearchText('Dolo-650 Tab.')).toBe('dolo650tab');
    expect(normalizeSearchText('  DOLO   650 ')).toBe('dolo650');
    expect(normalizeSearchText('Café® 5%')).toBe('cafe5');
    expect(normalizeSearchText('AMOXICILLIN:250mg+CLAVULANIC_ACID:125mg|tablet|IR')).toBe(
      'amoxicillin250mgclavulanicacid125mgtabletir'
    );
    expect(normalizeSearchText('—!!—')).toBe('');
  });
});

describe.each(ADAPTERS)('catalogue refresh on $name', (adapter) => {
  it('downloads every page, swaps it in and reports the version', async () => {
    const db = await openMigrated(adapter);
    const fetch = fakeCatalog(NEW, 'v2');
    const result = await refreshCatalog(db, fetch, { deviceId: DEVICE, pageSize: 2 });
    expect(result).toMatchObject({ status: 'updated', catalogVersion: 'v2', packs: 5, pages: 3, restarts: 0 });
    expect(fetch.calls.map((c) => c.after === undefined)).toEqual([true, false, false]);
    const info = await getCatalogInfo(db);
    expect(info).toMatchObject({ catalogVersion: 'v2', classesAsOf: TODAY, packs: 5 });
    expect(await db.query('SELECT count(*) AS n FROM catalog_pack_staging')).toEqual([{ n: 0 }]);
    const stored = await getCatalogPack(db, NEW[0]!.id);
    expect(stored).toEqual(NEW[0]);
  });

  it('skips the download when the version is unchanged (even on a new day), unless forced', async () => {
    const db = await openMigrated(adapter);
    await refreshCatalog(db, fakeCatalog(OLD, 'v1'), { deviceId: DEVICE, pageSize: 2 });
    const again = fakeCatalog(OLD, 'v1');
    expect(await refreshCatalog(db, again, { deviceId: DEVICE, pageSize: 2 })).toMatchObject({
      status: 'unchanged',
      pages: 1
    });
    expect(again.calls.every((c) => c.deviceId === DEVICE)).toBe(true);
    expect(await refreshCatalog(db, again, { deviceId: DEVICE, pageSize: 2, force: true })).toMatchObject({
      status: 'updated'
    });
    // The version does not turn over at midnight: a new day with the same version downloads nothing, but the
    // server's confirmation of the classes is recorded (it keeps them fresh).
    const nextDay = fakeCatalog(OLD, 'v1', '2026-12-27', '2027-01-05');
    expect(await refreshCatalog(db, nextDay, { deviceId: DEVICE, pageSize: 2 })).toMatchObject({
      status: 'unchanged',
      pages: 1
    });
    expect(await getCatalogInfo(db)).toMatchObject({ classesAsOf: '2026-12-27', classesValidUntil: '2027-01-05' });
  });

  it('keeps one download per version: a new classes date alone does not restart it', async () => {
    const db = await openMigrated(adapter);
    let calls = 0;
    const base = fakeCatalog(NEW, 'v2');
    // The day turns over in the middle of the download, the version does not.
    const midnight: FetchCatalogPage = async (query) => {
      calls += 1;
      const page = await base(query);
      return calls > 1 ? { ...page, classesAsOf: '2026-12-27' } : page;
    };
    expect(await refreshCatalog(db, midnight, { deviceId: DEVICE, pageSize: 2 })).toMatchObject({
      status: 'updated',
      restarts: 0,
      pages: 3
    });
    expect((await getCatalogInfo(db)).classesAsOf).toBe('2026-12-27');
  });

  it('judges the freshness of the cached classes', async () => {
    const db = await openMigrated(adapter);
    const at = (iso: string) => new Date(`${iso}T06:00:00Z`);
    expect((await getClassesFreshness(db, at('2026-12-26'))).stale).toBe(true); // never downloaded
    await refreshCatalog(db, fakeCatalog(OLD, 'v1', '2026-12-26', '2026-12-30'), { deviceId: DEVICE });
    expect((await getClassesFreshness(db, at('2026-12-29'))).stale).toBe(false);
    // On the day a dated classification change is due, the cached classes may already be wrong.
    expect((await getClassesFreshness(db, at('2026-12-30'))).stale).toBe(true);
    await refreshCatalog(db, fakeCatalog(OLD, 'v1', '2026-12-26', null), { deviceId: DEVICE });
    expect((await getClassesFreshness(db, at('2027-01-02'))).stale).toBe(false); // 7 days old
    expect((await getClassesFreshness(db, at('2027-01-03'))).stale).toBe(true); // 8 days old
    // IST date: 20:00 UTC on the 2nd is already the 3rd in India.
    expect((await getClassesFreshness(db, new Date('2027-01-02T20:00:00Z'))).stale).toBe(true);
  });

  it('restarts from the first page when the catalogue version changes mid-download', async () => {
    const db = await openMigrated(adapter);
    const v1 = fakeCatalog(OLD, 'v1');
    const v2 = fakeCatalog(NEW, 'v2');
    let calls = 0;
    const flipping: FetchCatalogPage = (query) => (++calls <= 1 ? v1(query) : v2(query));
    const result = await refreshCatalog(db, flipping, { deviceId: DEVICE, pageSize: 2 });
    expect(result).toMatchObject({ status: 'updated', catalogVersion: 'v2', restarts: 1, packs: 5 });
    expect(generation(await names(db, 'o'))).toBe('new');
    expect((await names(db, 'new')).length).toBe(5);
  });

  it('gives up with CATALOG_UNSTABLE when the version never settles, keeping the old cache', async () => {
    const db = await openMigrated(adapter);
    await refreshCatalog(db, fakeCatalog(OLD, 'v1'), { deviceId: DEVICE, pageSize: 2 });
    let n = 0;
    const neverStable: FetchCatalogPage = (query) => fakeCatalog(NEW, `v${++n + 10}`)(query);
    const error = await refreshCatalog(db, neverStable, { deviceId: DEVICE, pageSize: 2, maxRestarts: 2 }).catch(
      (e: unknown) => e
    );
    expect(error).toBeInstanceOf(LocalStoreError);
    expect(error).toMatchObject({ code: 'CATALOG_UNSTABLE' });
    expect(generation(await names(db, 'o'))).toBe('old');
    expect(await db.query('SELECT count(*) AS n FROM catalog_pack_staging')).toEqual([{ n: 0 }]);
  });

  it('search during a refresh sees the old catalogue, then the new one, never a mix', async () => {
    const db = await openMigrated(adapter);
    await refreshCatalog(db, fakeCatalog(OLD, 'v1'), { deviceId: DEVICE, pageSize: 2 });
    const inner = fakeCatalog(NEW, 'v2');
    const seen: string[] = [];
    const watching: FetchCatalogPage = async (query) => {
      seen.push(generation(await names(db, 'o')));
      return inner(query);
    };
    await refreshCatalog(db, watching, { deviceId: DEVICE, pageSize: 2 });
    expect(seen).toEqual(['old', 'old', 'old']);
    expect(generation(await names(db, 'o'))).toBe('new');
  });

  it('searches fired while the swap runs see one whole generation', async () => {
    const db = await openMigrated(adapter);
    await refreshCatalog(db, fakeCatalog(OLD, 'v1'), { deviceId: DEVICE, pageSize: 2 });
    const inner = fakeCatalog(NEW, 'v2');
    const racing: Promise<string[]>[] = [];
    const fetch: FetchCatalogPage = async (query) => {
      const page = await inner(query);
      if (page.next === null) {
        // Fire searches without awaiting: they queue around the final page + swap transaction.
        for (let i = 0; i < 10; i += 1) {
          racing.push(new Promise((resolve) => setTimeout(() => resolve(names(db, 'o')), i)));
        }
      }
      return page;
    };
    await refreshCatalog(db, fetch, { deviceId: DEVICE, pageSize: 2 });
    const generations = new Set((await Promise.all(racing)).map(generation));
    expect([...generations].every((g) => g === 'old' || g === 'new')).toBe(true);
  });

  it('a failure during the swap leaves the old catalogue intact', async () => {
    const db = await openMigrated(adapter);
    await refreshCatalog(db, fakeCatalog(OLD, 'v1'), { deviceId: DEVICE, pageSize: 2 });
    const faulty = faultyDb(db, (sql) => sql.includes('INSERT INTO catalog_pack_fts (rowid'));
    await expect(refreshCatalog(faulty, fakeCatalog(NEW, 'v2'), { deviceId: DEVICE, pageSize: 2 })).rejects.toThrow(
      'injected'
    );
    expect(generation(await names(db, 'o'))).toBe('old');
    expect((await getCatalogInfo(db)).catalogVersion).toBe('v1');
  });

  it('resumes an interrupted download from the last stored page when the version is unchanged', async () => {
    const db = await openMigrated(adapter);
    const inner = fakeCatalog(NEW, 'v2');
    let calls = 0;
    const flaky: FetchCatalogPage = async (query) => {
      if (++calls === 3) throw new TypeError('Failed to fetch');
      return inner(query);
    };
    await expect(refreshCatalog(db, flaky, { deviceId: DEVICE, pageSize: 2 })).rejects.toThrow('Failed to fetch');
    expect((await getCatalogInfo(db)).packs).toBe(0);
    inner.calls.length = 0;
    const result = await refreshCatalog(db, inner, { deviceId: DEVICE, pageSize: 2 });
    expect(result).toMatchObject({ status: 'updated', resumed: true, pages: 1, packs: 5 });
    expect(inner.calls[0]!.after).toBe(NEW.map((p) => p.id).sort()[3]);
  });

  it('refuses pages that break the contract or do not advance', async () => {
    const db = await openMigrated(adapter);
    const bad = (async () => ({ items: [{ id: 'x' }], next: null, catalogVersion: 'v', classesAsOf: 'd' })) as unknown;
    await expect(refreshCatalog(db, bad as FetchCatalogPage, { deviceId: DEVICE })).rejects.toMatchObject({
      code: 'CATALOG_INVALID_PAGE'
    });
    const stuck: FetchCatalogPage = async (): Promise<OfflineCatalogPage> => ({
      items: [OLD[0]!],
      next: OLD[0]!.id,
      catalogVersion: 'v',
      classesAsOf: '2026-12-26',
      classesValidUntil: null
    });
    await expect(refreshCatalog(db, stuck, { deviceId: DEVICE })).rejects.toMatchObject({
      code: 'CATALOG_INVALID_PAGE'
    });
    expect((await getCatalogInfo(db)).packs).toBe(0);
  });
});

describe.each(ADAPTERS)('catalogue search on $name', (adapter) => {
  const CATALOG: OfflineCatalogItem[] = [
    pack({ brandName: 'Dolo 650', compositionKey: 'PARACETAMOL:650mg|tablet|IR', gtins: ['8901234567890'] }),
    pack({ brandName: 'Dolopar', compositionKey: 'PARACETAMOL:325mg+TRAMADOL:37.5mg|tablet|IR' }),
    pack({ brandName: 'Calpol 650', compositionKey: 'PARACETAMOL:650mg|tablet|IR' }),
    pack({ brandName: 'Kidolo Syrup', compositionKey: 'PARACETAMOL:25mg_per_ml|syrup|IR' }),
    pack({ brandName: 'Augmentin 625 Duo', compositionKey: 'AMOXICILLIN:500mg+CLAVULANIC_ACID:125mg|tablet|IR' }),
    pack({ brandName: 'Crocin Advance', compositionKey: 'PARACETAMOL:500mg|tablet|IR', classes: ['UNCLASSIFIED'] })
  ];

  async function setup(): Promise<LocalDb> {
    const db = await openMigrated(adapter);
    await refreshCatalog(db, fakeCatalog(CATALOG), { deviceId: DEVICE });
    return db;
  }

  for (const engine of ['auto', 'scan'] as const) {
    it(`ranks prefix, then name contains, then composition, then words (${engine})`, async () => {
      const db = await setup();
      const hits = await searchCatalog(db, 'dolo', { engine });
      expect(hits.map((h) => [h.brandName, h.match])).toEqual([
        ['Dolo 650', 'prefix'],
        ['Dolopar', 'prefix'],
        ['Kidolo Syrup', 'name']
      ]);
      expect((await searchCatalog(db, 'paracetamol 650', { engine })).map((h) => [h.brandName, h.match])).toEqual([
        ['Calpol 650', 'composition'],
        ['Dolo 650', 'composition']
      ]);
      expect((await searchCatalog(db, 'amox clav', { engine })).map((h) => [h.brandName, h.match])).toEqual([
        ['Augmentin 625 Duo', 'words']
      ]);
    });

    it(`normalises the query: "dolo650", "DOLO-650" and " dolo 650 " find "Dolo 650" (${engine})`, async () => {
      const db = await setup();
      for (const q of ['dolo650', 'DOLO-650', ' dolo 650 ', 'Dolo.650']) {
        expect((await searchCatalog(db, q, { engine }))[0]?.brandName, q).toBe('Dolo 650');
      }
      expect((await searchCatalog(db, 'olo65', { engine })).map((h) => h.brandName)).toEqual(['Dolo 650']);
    });
  }

  it('finds a pack by barcode first', async () => {
    const db = await setup();
    const hits = await searchCatalog(db, '8901234567890');
    expect(hits[0]).toMatchObject({ brandName: 'Dolo 650', match: 'gtin' });
  });

  it('returns nothing for an empty or punctuation-only query, and honours the limit', async () => {
    const db = await setup();
    expect(await searchCatalog(db, '  -- ')).toEqual([]);
    expect(await searchCatalog(db, 'zzzz')).toEqual([]);
    expect(await searchCatalog(db, 'o', { limit: 2 })).toHaveLength(2);
  });

  it('returns classes as cached, so unclassified packs stay visible but fail closed', async () => {
    const db = await setup();
    const [hit] = await searchCatalog(db, 'crocin');
    expect(hit?.classes).toEqual(['UNCLASSIFIED']);
  });

  it('treats query text as data, never as SQL or FTS syntax', async () => {
    const db = await setup();
    for (const q of ['" OR 1=1 --', "'; DROP TABLE catalog_pack; --", 'dolo*', 'NEAR(dolo)', 'norm_comp : x']) {
      await searchCatalog(db, q);
    }
    expect((await getCatalogInfo(db)).packs).toBe(CATALOG.length);
  });
});

// ── Benchmark ──────────────────────────────────────────────────────────────

const SYLLABLES = ['do', 'lo', 'pa', 'ra', 'cal', 'ci', 'mox', 'zi', 'tri', 'neu', 'ro', 'vi', 'ta', 'pan', 'ex'];
const SUBSTANCES = ['PARACETAMOL', 'AMOXICILLIN', 'AZITHROMYCIN', 'CETIRIZINE', 'PANTOPRAZOLE', 'METFORMIN'];
const STRENGTHS = ['5mg', '10mg', '250mg', '500mg', '650mg'];

function benchmarkCatalog(count: number): OfflineCatalogItem[] {
  let state = 42;
  const rand = (n: number): number => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state % n;
  };
  const items: OfflineCatalogItem[] = [pack({ brandName: 'Dolo 650', compositionKey: 'PARACETAMOL:650mg|tablet|IR' })];
  for (let i = 1; i < count; i += 1) {
    const name = Array.from({ length: 2 + rand(3) }, () => SYLLABLES[rand(SYLLABLES.length)]).join('');
    const substance = SUBSTANCES[rand(SUBSTANCES.length)]!;
    const strength = STRENGTHS[rand(STRENGTHS.length)]!;
    items.push(
      pack({
        brandName: `${name[0]!.toUpperCase()}${name.slice(1)} ${strength.replace('mg', '')} ${i}`,
        compositionKey: `${substance}:${strength}|tablet|IR`,
        gtins: [String(8_900_000_000_000 + i)]
      })
    );
  }
  return items;
}

describe('search benchmark: 20,000 packs', () => {
  it('answers every query within 300 ms, with and without the full-text index', { timeout: 120_000 }, async () => {
    const db = await openMigrated();
    const items = benchmarkCatalog(20_000);
    const started = performance.now();
    const result = await refreshCatalog(db, fakeCatalog(items), { deviceId: DEVICE, pageSize: 2000 });
    const refreshMs = performance.now() - started;
    expect(result.packs).toBe(20_000);

    const queries = ['dolo650', 'do', 'pa', 'paracetamol 650', 'mox', 'ro vi', 'zzzzzz', '8900000000777', 'a'];
    const worst: Record<string, number> = {};
    for (const engine of ['auto', 'scan'] as const) {
      let max = 0;
      for (const q of queries) {
        for (let run = 0; run < 3; run += 1) {
          const t = performance.now();
          const hits = await searchCatalog(db, q, { engine, limit: 50 });
          max = Math.max(max, performance.now() - t);
          if (q === 'dolo650') expect(hits[0]?.brandName).toBe('Dolo 650');
        }
      }
      worst[engine] = Math.round(max * 10) / 10;
      expect(max, `${engine} worst ms`).toBeLessThanOrEqual(300);
    }
    console.warn(
      `[benchmark] 20k packs: refresh ${Math.round(refreshMs)} ms; worst search fts ${worst.auto} ms, scan ${worst.scan} ms`
    );
  });
});

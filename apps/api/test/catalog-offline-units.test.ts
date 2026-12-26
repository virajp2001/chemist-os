import { describe, expect, it } from 'vitest';
import { type Db } from '../src/db/client.js';
import { type Cache } from '../src/infra/redis.js';
import { createCatalogService } from '../src/modules/catalog/catalog.service.js';

const silent = { warn: () => undefined } as unknown as Parameters<typeof createCatalogService>[0]['log'];

/** A fake database that records where each query ran: on the pool, or inside the transaction (and with which options). */
function fakeDb() {
  const log: string[] = [];
  const sqlOf = (strings: TemplateStringsArray) => strings.join('?').replace(/\s+/g, ' ').trim();
  const versionRow = [{ brands: '1', valid_until: '2099-01-01' }];
  const client = (where: 'pool' | 'tx') => ({
    $executeRaw: async (strings: TemplateStringsArray) => {
      log.push(`${where}: ${sqlOf(strings)}`);
      return 0;
    },
    $queryRaw: async (strings: TemplateStringsArray) => {
      log.push(`${where}: version query`);
      expect(sqlOf(strings)).toContain('classes_since');
      return versionRow;
    },
    brandProduct: {
      findMany: async () => {
        log.push(`${where}: page`);
        return [];
      }
    },
    scheduleAssignment: {
      findMany: async () => {
        log.push(`${where}: assignments`);
        return [];
      }
    }
  });
  const db = {
    ...client('pool'),
    $transaction: async (fn: (tx: unknown) => Promise<unknown>, options: Record<string, unknown>) => {
      log.push(`begin ${String(options.isolationLevel)}`);
      const result = await fn(client('tx'));
      log.push('commit');
      return result;
    }
  };
  return { db: db as unknown as Db, log };
}

function fakeRedis(store = new Map<string, string>()): Cache {
  return {
    get: async (key: string) => store.get(key) ?? null,
    set: async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    },
    incr: async (key: string) => {
      const next = Number(store.get(key) ?? 0) + 1;
      store.set(key, String(next));
      return next;
    }
  } as unknown as Cache;
}

describe('offline catalogue page', () => {
  it('reads the version and the page in one REPEATABLE READ, READ ONLY transaction', async () => {
    const { db, log } = fakeDb();
    const catalog = createCatalogService({
      db,
      redis: fakeRedis(),
      log: silent,
      now: () => new Date('2026-12-26T06:00:00Z')
    });
    const page = await catalog.offlinePage({ deviceId: '0190a1b2-0000-7000-8000-000000000001', limit: 10 });
    expect(log).toEqual([
      'begin RepeatableRead',
      'tx: SET TRANSACTION READ ONLY',
      'tx: version query',
      'tx: page',
      'tx: assignments',
      'commit'
    ]);
    expect(page).toMatchObject({ classesAsOf: '2026-12-26', classesValidUntil: '2099-01-01', next: null });
    expect(page.catalogVersion).toMatch(/^v2-/);
  });

  it('takes a cached version for the current generation and day, and recomputes after invalidation', async () => {
    const { db, log } = fakeDb();
    const store = new Map<string, string>();
    const catalog = createCatalogService({
      db,
      redis: fakeRedis(store),
      log: silent,
      now: () => new Date('2026-12-26T06:00:00Z')
    });
    const query = { deviceId: '0190a1b2-0000-7000-8000-000000000001', limit: 10 };
    const first = await catalog.offlinePage(query);
    log.length = 0;
    expect((await catalog.offlinePage(query)).catalogVersion).toBe(first.catalogVersion);
    expect(log).not.toContain('tx: version query');
    await catalog.invalidateOfflineVersion();
    log.length = 0;
    await catalog.offlinePage(query);
    expect(log).toContain('tx: version query');
  });
});

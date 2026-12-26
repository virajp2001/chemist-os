import { createHash } from 'node:crypto';
import { type FastifyBaseLogger } from 'fastify';
import {
  type Assignment,
  CatalogDataConflictError,
  evaluateAllChannels,
  projectRegulatory,
  resolveClasses,
  resolveGstRate
} from '@chemist/catalog-core';
import { type z } from 'zod';
import {
  type BrandDetail,
  type BrandSummary,
  type ChannelPolicyRow,
  type KillSwitchRow,
  OFFLINE_CATALOG_LIMITS,
  type OfflineCatalogItem,
  type OfflineCatalogPage,
  type offlineCatalogQuerySchema,
  type PolicyRuleKey,
  type RegulatorySnapshot
} from '@chemist/contracts';
import { businessDate } from '@chemist/domain';
import { type Db, type Tx } from '../../db/client.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { type Cache } from '../../infra/redis.js';
import { hasSqlState } from '../../shared/db-errors.js';
import { AppError, badRequest, notFound } from '../../shared/errors.js';
import { ErrorCode } from '@chemist/contracts';

export const CATALOG_RULES = {
  /** Kill switches must bite fast: the cached snapshot lives this long at most. */
  snapshotCacheSeconds: 30,
  /** Bumped on every rule change or kill switch; the snapshot is cached under the current generation only. */
  snapshotGenerationKey: 'reg:snapshot:gen',
  snapshotCachePrefix: 'reg:snapshot:v2:',
  /** Search is open to every signed-in user, so it gets a hard time budget. */
  searchTimeoutMs: 1500,
  /** Searches per person per minute (on top of the per-IP limit). */
  searchPerMinute: 60,
  /**
   * The offline catalogue version is cached this long under the current generation. Catalogue imports, schedule
   * approvals and curation link approvals bump the generation, so a change is seen at once, not after the TTL.
   */
  offlineVersionCacheSeconds: 60,
  offlineVersionGenerationKey: 'catalog:offline:gen',
  offlineVersionCachePrefix: 'catalog:offline:version:v1:',
  /** Time budget for one offline page (version + up to 1000 packs and their classes, one snapshot). */
  offlinePageTimeoutMs: 15_000
} as const;

/** What the offline catalogue version is made of; cached per generation and day. */
interface OfflineVersion {
  version: string;
  /** Next day a classification starts or ends after today, or null. */
  validUntil: string | null;
}

/** Floor for substances flagged as narcotic or psychotropic in the catalog itself (fail closed). */
const NDPS_FLOOR_FROM = '2000-01-01';

export interface CatalogServiceDeps {
  db: Db;
  redis: Cache;
  log: FastifyBaseLogger;
  now?: () => Date;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const isoOrNull = (d: Date | null) => (d ? iso(d) : null);
/** LIKE pattern for "contains", with the user's %, _ and \ taken literally. */
const containsPattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const brandInclude = {
  generic: { include: { ingredients: { include: { substance: true } } } }
} as const;

type BrandRow = Prisma.BrandProductGetPayload<{ include: typeof brandInclude }>;
type OfflineCatalogQuery = z.infer<typeof offlineCatalogQuerySchema>;

export function createCatalogService(deps: CatalogServiceDeps) {
  const { db, redis, log } = deps;
  const now = deps.now ?? (() => new Date());
  const today = () => businessDate(now());

  /** Approved assignments touching each brand: its own, its generic's, and its ingredients' substances'. */
  async function assignmentsFor(brands: BrandRow[], client: Db | Tx = db): Promise<Map<string, Assignment[]>> {
    const brandIds = brands.map((b) => b.id);
    const genericIds = brands.flatMap((b) => (b.generic ? [b.generic.id] : []));
    const substanceIds = brands.flatMap((b) => b.generic?.ingredients.map((i) => i.substanceId) ?? []);
    const rows = await client.scheduleAssignment.findMany({
      where: {
        state: 'APPROVED',
        OR: [
          { targetType: 'BRAND', targetId: { in: brandIds } },
          ...(genericIds.length ? [{ targetType: 'GENERIC' as const, targetId: { in: genericIds } }] : []),
          ...(substanceIds.length ? [{ targetType: 'SUBSTANCE' as const, targetId: { in: substanceIds } }] : [])
        ]
      },
      select: { targetType: true, targetId: true, class: true, effectiveFrom: true, effectiveTo: true }
    });
    // A substance the catalog marks as NDPS is NDPS whatever the assignments say.
    const ndpsFloor = new Map<string, Assignment>();
    for (const b of brands) {
      for (const i of b.generic?.ingredients ?? []) {
        if (i.substance.ndpsClass !== 'NONE') {
          ndpsFloor.set(i.substanceId, {
            targetType: 'SUBSTANCE',
            targetId: i.substanceId,
            class: 'NDPS',
            effectiveFrom: NDPS_FLOOR_FROM,
            effectiveTo: null
          });
        }
      }
    }
    // Index by target so a full offline page (thousands of packs) stays linear.
    const byTarget = new Map<string, typeof rows>();
    for (const r of rows) {
      const list = byTarget.get(r.targetId);
      if (list) list.push(r);
      else byTarget.set(r.targetId, [r]);
    }
    const toAssignment = (r: (typeof rows)[number]): Assignment => ({
      targetType: r.targetType,
      targetId: r.targetId,
      class: r.class,
      effectiveFrom: iso(r.effectiveFrom),
      effectiveTo: isoOrNull(r.effectiveTo)
    });
    const result = new Map<string, Assignment[]>();
    for (const b of brands) {
      const ingredientIds = new Set(b.generic?.ingredients.map((i) => i.substanceId) ?? []);
      const own = [
        ...(byTarget.get(b.id) ?? []).filter((r) => r.targetType === 'BRAND'),
        ...(b.generic ? (byTarget.get(b.generic.id) ?? []).filter((r) => r.targetType === 'GENERIC') : []),
        ...[...ingredientIds].flatMap((id) => (byTarget.get(id) ?? []).filter((r) => r.targetType === 'SUBSTANCE'))
      ];
      result.set(
        b.id,
        own.map(toAssignment).concat(b.generic?.ingredients.flatMap((i) => ndpsFloor.get(i.substanceId) ?? []) ?? [])
      );
    }
    return result;
  }

  function summarise(b: BrandRow, assignments: Assignment[], on: string) {
    const substanceIds = b.generic?.ingredients.map((i) => i.substanceId) ?? [];
    const { classes, partial } = resolveClasses(assignments, on, { substanceIds });
    const summary: BrandSummary = {
      id: b.id,
      brandName: b.brandName,
      manufacturer: b.manufacturer,
      packType: b.packType,
      unitsPerPack: b.unitsPerPack,
      baseUnit: b.baseUnit,
      generic: b.generic
        ? {
            id: b.generic.id,
            compositionKey: b.generic.compositionKey,
            doseForm: b.generic.doseForm,
            releaseType: b.generic.releaseType
          }
        : null,
      regulatory: projectRegulatory(classes, { partial })
    };
    return { summary, classes };
  }

  async function loadSnapshot(): Promise<RegulatorySnapshot> {
    const on = today();
    const [policies, switches] = await Promise.all([
      db.channelPolicy.findMany({
        where: { state: 'APPROVED', OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date(`${on}T00:00:00Z`) } }] },
        orderBy: [{ ruleKey: 'asc' }, { channel: 'asc' }, { effectiveFrom: 'asc' }]
      }),
      db.killSwitch.findMany({ where: { releasedAt: null }, orderBy: { engagedAt: 'asc' } })
    ]);
    return {
      policies: policies.map((p): ChannelPolicyRow => ({
        id: p.id,
        ruleKey: p.ruleKey as PolicyRuleKey,
        channel: p.channel,
        action: p.action,
        stateCode: p.stateCode,
        effectiveFrom: iso(p.effectiveFrom),
        effectiveTo: isoOrNull(p.effectiveTo),
        flagKey: p.flagKey
      })),
      killSwitches: switches.map((k): KillSwitchRow => ({
        id: k.id,
        flagKey: k.flagKey,
        stateCode: k.stateCode,
        reason: k.reason,
        engagedAt: k.engagedAt.toISOString()
      })),
      generatedAt: now().toISOString()
    };
  }

  async function snapshot(): Promise<{ body: RegulatorySnapshot; etag: string }> {
    // Read the generation BEFORE the database: a reader racing a change then writes under the old generation,
    // which nobody reads any more, instead of overwriting the fresh cache with a stale copy.
    let cacheKey: string | null = null;
    try {
      const gen = (await redis.get(CATALOG_RULES.snapshotGenerationKey)) ?? '0';
      cacheKey = `${CATALOG_RULES.snapshotCachePrefix}${gen}`;
      const hit = await redis.get(cacheKey);
      if (hit) return JSON.parse(hit) as { body: RegulatorySnapshot; etag: string };
    } catch (err) {
      log.warn({ err }, 'cache unavailable; reading regulatory snapshot from database');
    }
    const body = await loadSnapshot();
    const etag = `"${createHash('sha256')
      .update(JSON.stringify({ p: body.policies, k: body.killSwitches }))
      .digest('base64url')
      .slice(0, 27)}"`;
    const value = { body, etag };
    if (cacheKey) {
      await redis.set(cacheKey, JSON.stringify(value), 'EX', CATALOG_RULES.snapshotCacheSeconds).catch(() => undefined);
    }
    return value;
  }

  /** Per-person counter per window, on top of the per-IP limit. Cache down: the per-IP limit still applies. */
  async function perPersonLimit(key: string, max: number, message: string, windowSeconds = 60) {
    const used = await redis
      .multi()
      .incr(key)
      .expire(key, windowSeconds, 'NX')
      .exec()
      .then((r) => Number(r?.[0]?.[1] ?? 0))
      .catch(() => 0);
    if (used > max) throw new AppError(429, ErrorCode.RATE_LIMITED, message);
  }

  /** Classes in force on `on`, fail closed: no classification, or a combination with an unclassified salt, is UNCLASSIFIED. */
  function offlineClasses(b: BrandRow, assignments: Assignment[], on: string): OfflineCatalogItem['classes'] {
    const substanceIds = b.generic?.ingredients.map((i) => i.substanceId) ?? [];
    const { classes, partial } = resolveClasses(assignments, on, { substanceIds });
    return classes.length === 0 || partial ? ['UNCLASSIFIED'] : classes;
  }

  /**
   * Fingerprint of everything the offline catalogue is built from. One aggregate query: count and latest change of
   * brand packs, generics, ingredients (count) and substances; count, latest decision and count of ended rows of
   * approved schedule assignments; and the latest classification date boundary on or before `on` (the
   * `effective_from` or exclusive `effective_to` of an approved assignment). Classes only change on such a boundary,
   * so the version stays the same across midnight unless a dated classification starts or ends that day; any import,
   * link change, approval or supersede moves one of the other values. Also returns the next boundary after `on`.
   */
  async function computeOfflineVersion(client: Db | Tx, on: string): Promise<OfflineVersion> {
    const [row] = await client.$queryRaw<Record<string, string | null>[]>`
      WITH bounds AS (
        SELECT effective_from AS d FROM catalog.schedule_assignment WHERE state = 'APPROVED'
        UNION ALL
        SELECT effective_to FROM catalog.schedule_assignment WHERE state = 'APPROVED' AND effective_to IS NOT NULL
      )
      SELECT
        (SELECT count(*)::text FROM catalog.brand_product) AS brands,
        (SELECT max(updated_at)::text FROM catalog.brand_product) AS brands_at,
        (SELECT count(*)::text FROM catalog.generic_product) AS generics,
        (SELECT max(updated_at)::text FROM catalog.generic_product) AS generics_at,
        (SELECT count(*)::text FROM catalog.generic_ingredient) AS ingredients,
        (SELECT count(*)::text FROM catalog.substance) AS substances,
        (SELECT max(updated_at)::text FROM catalog.substance) AS substances_at,
        (SELECT count(*)::text FROM catalog.schedule_assignment WHERE state = 'APPROVED') AS assignments,
        (SELECT max(decided_at)::text FROM catalog.schedule_assignment WHERE state = 'APPROVED') AS assignments_at,
        (SELECT count(effective_to)::text FROM catalog.schedule_assignment WHERE state = 'APPROVED') AS assignments_ended,
        (SELECT max(d)::text FROM bounds WHERE d <= ${on}::date) AS classes_since,
        (SELECT min(d)::text FROM bounds WHERE d > ${on}::date) AS valid_until`;
    const { valid_until: validUntil = null, ...parts } = row ?? {};
    const digest = createHash('sha256').update(JSON.stringify(parts)).digest('base64url').slice(0, 22);
    return { version: `v2-${digest}`, validUntil: validUntil ?? null };
  }

  /** Cache key for today's version under the current generation, or null when the cache is down. */
  async function offlineVersionKey(on: string): Promise<{ key: string | null; hit: OfflineVersion | null }> {
    try {
      // Generation first, before the database (same pattern as the regulatory snapshot): a reader racing a change
      // writes under the old generation, which nobody reads any more.
      const gen = (await redis.get(CATALOG_RULES.offlineVersionGenerationKey)) ?? '0';
      const key = `${CATALOG_RULES.offlineVersionCachePrefix}${gen}:${on}`;
      const hit = await redis.get(key);
      return { key, hit: hit ? (JSON.parse(hit) as OfflineVersion) : null };
    } catch (err) {
      log.warn({ err }, 'cache unavailable; computing the offline catalogue version');
      return { key: null, hit: null };
    }
  }

  return {
    snapshot,

    /**
     * Today's classes for brand packs (fail closed), for checks such as "only classified packs can be linked". Pass
     * the transaction that acts on the answer, so the check and the change see the same data.
     */
    async classify(brandIds: string[], client: Db | Tx = db): Promise<Map<string, OfflineCatalogItem['classes']>> {
      const rows = await client.brandProduct.findMany({ where: { id: { in: brandIds } }, include: brandInclude });
      const assignments = await assignmentsFor(rows, client);
      const on = today();
      return new Map(rows.map((b) => [b.id, offlineClasses(b, assignments.get(b.id) ?? [], on)]));
    },

    /**
     * Per-person page limits for the offline catalogue (per minute and per IST day). Runs before any database work
     * for the request, so a flood costs only cache round trips.
     */
    async offlineRateLimit(personId: string): Promise<void> {
      await perPersonLimit(
        `rl:catalog-offline:${personId}`,
        OFFLINE_CATALOG_LIMITS.pagesPerMinute,
        'Too many catalogue pages; wait a minute and try again'
      );
      await perPersonLimit(
        `rl:catalog-offline-day:${personId}:${today()}`,
        OFFLINE_CATALOG_LIMITS.pagesPerDay,
        'Daily catalogue download limit reached; try again tomorrow',
        26 * 60 * 60
      );
    },

    /**
     * One page of active brand packs for the device's offline catalogue, in id order. The version (when not cached)
     * and the page are read in one REPEATABLE READ, READ ONLY transaction, so a page never mixes data from before
     * and after a change under one version. A cached version can lag a change only between its commit and the
     * generation bump (or for the cache TTL if the bump failed); the device then picks the change up on its next
     * refresh, because the version moves.
     */
    async offlinePage(query: OfflineCatalogQuery): Promise<OfflineCatalogPage> {
      const on = today();
      const cached = await offlineVersionKey(on);
      const { version, rows, assignments } = await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SET TRANSACTION READ ONLY`;
          const v = cached.hit ?? (await computeOfflineVersion(tx, on));
          const found = await tx.brandProduct.findMany({
            where: { status: 'ACTIVE', ...(query.after ? { id: { gt: query.after } } : {}) },
            orderBy: { id: 'asc' },
            take: query.limit + 1,
            include: brandInclude
          });
          const pageRows = found.length > query.limit ? found.slice(0, query.limit) : found;
          return { version: v, rows: found, assignments: await assignmentsFor(pageRows, tx) };
        },
        { isolationLevel: 'RepeatableRead', timeout: CATALOG_RULES.offlinePageTimeoutMs }
      );
      if (!cached.hit && cached.key) {
        await redis
          .set(cached.key, JSON.stringify(version), 'EX', CATALOG_RULES.offlineVersionCacheSeconds)
          .catch(() => undefined);
      }
      const hasMore = rows.length > query.limit;
      const page = hasMore ? rows.slice(0, query.limit) : rows;
      return {
        items: page.map((b) => ({
          id: b.id,
          brandName: b.brandName,
          manufacturer: b.manufacturer,
          packType: b.packType,
          unitsPerPack: b.unitsPerPack,
          baseUnit: b.baseUnit,
          divisible: b.divisible,
          gtins: b.gtins,
          genericProductId: b.genericProductId,
          compositionKey: b.generic?.compositionKey ?? null,
          classes: offlineClasses(b, assignments.get(b.id) ?? [], on),
          status: b.status
        })),
        next: hasMore ? (page.at(-1)?.id ?? null) : null,
        catalogVersion: version.version,
        classesAsOf: on,
        classesValidUntil: version.validUntil
      };
    },

    /** Start a new offline catalogue version generation (after imports, schedule approvals and curation links). */
    async invalidateOfflineVersion() {
      await redis.incr(CATALOG_RULES.offlineVersionGenerationKey).catch((err: unknown) => {
        log.warn({ err }, 'could not bump the offline catalogue generation; the cached version expires within its TTL');
      });
    },

    /** Start a new cache generation so a rule change or kill switch takes effect on the next read. */
    async invalidateSnapshot() {
      await redis.incr(CATALOG_RULES.snapshotGenerationKey).catch((err: unknown) => {
        log.error({ err }, 'could not bump the regulatory snapshot generation; the cache expires within 30 s');
      });
    },

    async search(personId: string, q: string, limit: number): Promise<BrandSummary[]> {
      await perPersonLimit(
        `rl:catalog-search:${personId}`,
        CATALOG_RULES.searchPerMinute,
        'Too many searches; wait a minute and try again'
      );
      const pattern = containsPattern(q);
      // Two index-backed branches (trigram GIN on brand_name and on inn_name), each capped, merged by score.
      let hits: { id: string }[];
      try {
        hits = await db.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('statement_timeout', ${String(CATALOG_RULES.searchTimeoutMs)}, true)`;
          return tx.$queryRaw<{ id: string }[]>`
            WITH hits AS (
              (SELECT b.id, b.brand_name, similarity(b.brand_name, ${q}) AS score
               FROM catalog.brand_product b
               WHERE b.status = 'ACTIVE' AND (b.brand_name ILIKE ${pattern} ESCAPE '\\' OR b.brand_name % ${q})
               ORDER BY score DESC LIMIT ${limit})
              UNION ALL
              (SELECT b.id, b.brand_name, sm.score
               FROM (SELECT s.id, similarity(s.inn_name, ${q}) AS score
                     FROM catalog.substance s
                     WHERE s.inn_name ILIKE ${pattern} ESCAPE '\\' OR s.inn_name % ${q}
                     ORDER BY score DESC LIMIT ${limit}) sm
               JOIN catalog.generic_ingredient gi ON gi.substance_id = sm.id
               JOIN catalog.brand_product b ON b.generic_product_id = gi.generic_product_id AND b.status = 'ACTIVE'
               ORDER BY sm.score DESC, b.brand_name LIMIT ${limit})
            )
            SELECT id::text AS id FROM hits GROUP BY id, brand_name ORDER BY max(score) DESC, brand_name LIMIT ${limit}`;
        });
      } catch (err) {
        if (hasSqlState(err, '57014')) {
          throw new AppError(503, ErrorCode.SERVICE_UNAVAILABLE, 'Search took too long; type a few more letters');
        }
        throw err;
      }
      if (hits.length === 0) return [];
      const rows = await db.brandProduct.findMany({
        where: { id: { in: hits.map((h) => h.id) } },
        include: brandInclude
      });
      const byId = new Map(rows.map((r) => [r.id, r]));
      const ordered = hits.map((h) => byId.get(h.id)).filter((r): r is BrandRow => r !== undefined);
      const assignments = await assignmentsFor(ordered);
      const on = today();
      return ordered.map((b) => summarise(b, assignments.get(b.id) ?? [], on).summary);
    },

    async brand(id: string, stateCode: string | undefined): Promise<BrandDetail> {
      const b = await db.brandProduct.findUnique({ where: { id }, include: brandInclude });
      if (!b) throw notFound('Medicine not found');
      if (stateCode && !(await db.state.findUnique({ where: { code: stateCode } }))) {
        throw badRequest(`state: unknown state code "${stateCode}"`);
      }
      const on = today();
      const assignments = await assignmentsFor([b]);
      const { summary, classes } = summarise(b, assignments.get(b.id) ?? [], on);

      const hsnPrefixes = b.hsn
        ? [b.hsn.slice(0, 4), b.hsn.slice(0, 6), b.hsn].filter((h, i, a) => a.indexOf(h) === i)
        : [];
      const rates = await db.taxRate.findMany({
        where: {
          OR: [
            { brandProductId: b.id },
            ...(hsnPrefixes.length ? [{ brandProductId: null, hsn: { in: hsnPrefixes } }] : [])
          ]
        }
      });
      let gstRateBp: number | null;
      try {
        gstRateBp = resolveGstRate({
          brandId: b.id,
          hsn: b.hsn,
          on,
          rates: rates.map((r) => ({
            brandProductId: r.brandProductId,
            hsn: r.hsn,
            gstRateBp: r.gstRateBp,
            effectiveFrom: iso(r.effectiveFrom),
            effectiveTo: isoOrNull(r.effectiveTo)
          }))
        });
      } catch (err) {
        if (!(err instanceof CatalogDataConflictError)) throw err;
        log.error({ err, brandId: b.id }, 'conflicting GST rates on record; brand cannot be billed until fixed');
        gstRateBp = null;
      }

      const { body } = await snapshot();
      const channels = evaluateAllChannels({
        classes,
        unclassified: summary.regulatory.unclassified,
        stateCode: stateCode ?? null,
        on,
        policies: body.policies,
        killSwitches: body.killSwitches
      });

      return {
        ...summary,
        hsn: b.hsn,
        divisible: b.divisible,
        storage: b.storage,
        ingredients:
          b.generic?.ingredients
            .map((i) => ({
              substanceCode: i.substance.code,
              innName: i.substance.innName,
              strength: `${i.strengthValue} ${i.strengthUnit}`
            }))
            .sort((x, y) => (x.substanceCode < y.substanceCode ? -1 : 1)) ?? [],
        gstRateBp,
        channels
      };
    }
  };
}

export type CatalogService = ReturnType<typeof createCatalogService>;

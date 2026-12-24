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
import {
  type BrandDetail,
  type BrandSummary,
  type ChannelPolicyRow,
  type KillSwitchRow,
  type PolicyRuleKey,
  type RegulatorySnapshot
} from '@chemist/contracts';
import { businessDate } from '@chemist/domain';
import { type Db } from '../../db/client.js';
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
  searchPerMinute: 60
} as const;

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

export function createCatalogService(deps: CatalogServiceDeps) {
  const { db, redis, log } = deps;
  const now = deps.now ?? (() => new Date());
  const today = () => businessDate(now());

  /** Approved assignments touching each brand: its own, its generic's, and its ingredients' substances'. */
  async function assignmentsFor(brands: BrandRow[]): Promise<Map<string, Assignment[]>> {
    const brandIds = brands.map((b) => b.id);
    const genericIds = brands.flatMap((b) => (b.generic ? [b.generic.id] : []));
    const substanceIds = brands.flatMap((b) => b.generic?.ingredients.map((i) => i.substanceId) ?? []);
    const rows = await db.scheduleAssignment.findMany({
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
    const result = new Map<string, Assignment[]>();
    for (const b of brands) {
      const targets = new Set([
        b.id,
        ...(b.generic ? [b.generic.id] : []),
        ...(b.generic?.ingredients.map((i) => i.substanceId) ?? [])
      ]);
      result.set(
        b.id,
        rows
          .filter((r) => targets.has(r.targetId))
          .filter(
            (r) =>
              (r.targetType === 'BRAND' && r.targetId === b.id) ||
              (r.targetType === 'GENERIC' && r.targetId === b.generic?.id) ||
              (r.targetType === 'SUBSTANCE' && b.generic?.ingredients.some((i) => i.substanceId === r.targetId))
          )
          .map((r): Assignment => ({
            targetType: r.targetType,
            targetId: r.targetId,
            class: r.class,
            effectiveFrom: iso(r.effectiveFrom),
            effectiveTo: isoOrNull(r.effectiveTo)
          }))
          .concat(b.generic?.ingredients.flatMap((i) => ndpsFloor.get(i.substanceId) ?? []) ?? [])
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

  return {
    snapshot,

    /** Start a new cache generation so a rule change or kill switch takes effect on the next read. */
    async invalidateSnapshot() {
      await redis.incr(CATALOG_RULES.snapshotGenerationKey).catch((err: unknown) => {
        log.error({ err }, 'could not bump the regulatory snapshot generation; the cache expires within 30 s');
      });
    },

    async search(personId: string, q: string, limit: number): Promise<BrandSummary[]> {
      const rateKey = `rl:catalog-search:${personId}`;
      const used = await redis
        .multi()
        .incr(rateKey)
        .expire(rateKey, 60, 'NX')
        .exec()
        .then((r) => Number(r?.[0]?.[1] ?? 0))
        .catch(() => 0); // cache down: the per-IP limit and the statement timeout still apply
      if (used > CATALOG_RULES.searchPerMinute) {
        throw new AppError(429, ErrorCode.RATE_LIMITED, 'Too many searches; wait a minute and try again');
      }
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

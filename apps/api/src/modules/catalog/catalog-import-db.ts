/**
 * Writes a planned catalog import to the database. Runs as the schema owner (MIGRATE_DATABASE_URL): the API role
 * can only read the catalog. Rows are upserted by `code`; an existing row keeps its id.
 */
import type pg from 'pg';
import type { CatalogImport } from '@chemist/contracts';
import { newId } from '@chemist/domain';
import {
  CatalogImportError,
  externalReferences,
  planCatalogImport,
  type CatalogImportPlan,
  type KnownCatalogCodes
} from './catalog-import.js';

export interface UpsertCounts {
  inserted: number;
  updated: number;
  unchanged: number;
}

export interface CatalogImportCounts {
  substances: UpsertCounts;
  generics: UpsertCounts;
  brands: UpsertCounts;
  /** Ingredient rows written (the set is replaced for every generic in the file). */
  ingredients: number;
  /** Existing rows whose legal classification may change (only non-empty with `allowReclassify`). */
  reclassified: Reclassification[];
}

/**
 * A change that alters which schedule assignments apply to an existing item: a brand linked to a different generic
 * (or to/from none), or a generic whose composition changes while it keeps its id and its generic-level assignments.
 */
export type Reclassification =
  | { kind: 'BRAND_GENERIC'; code: string; from: string | null; to: string | null }
  | { kind: 'GENERIC_COMPOSITION'; code: string; from: string; to: string };

export interface WriteCatalogOptions {
  /** Allow re-linking brands and changing compositions of existing generics (CLI: --allow-reclassify). */
  allowReclassify?: boolean;
}

/** One line per change, for the operator log. */
export function describeReclassification(r: Reclassification): string {
  return r.kind === 'BRAND_GENERIC'
    ? `brand ${r.code}: generic link ${r.from ?? '(none)'} -> ${r.to ?? '(none)'}`
    : `generic ${r.code}: composition ${r.from} -> ${r.to}`;
}

export interface CatalogImportResult {
  plan: CatalogImportPlan;
  counts: CatalogImportCounts;
  /** True when the transaction was rolled back on purpose (dry run). */
  dryRun: boolean;
}

/** Rows per statement; each chunk is sent as one JSON parameter. */
const CHUNK = 2000;

function chunks<T>(rows: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += CHUNK) out.push(rows.slice(i, i + CHUNK));
  return out;
}

async function upsert(client: pg.ClientBase, sql: string, rows: readonly object[]): Promise<UpsertCounts> {
  const counts: UpsertCounts = { inserted: 0, updated: 0, unchanged: 0 };
  for (const chunk of chunks(rows)) {
    const res = await client.query<{ inserted: boolean }>(sql, [JSON.stringify(chunk)]);
    const inserted = res.rows.filter((r) => r.inserted).length;
    counts.inserted += inserted;
    counts.updated += res.rows.length - inserted;
    counts.unchanged += chunk.length - res.rows.length;
  }
  return counts;
}

async function idsByCode(client: pg.ClientBase, table: string, codes: string[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const chunk of chunks(codes)) {
    const res = await client.query<{ id: string; code: string }>(
      `SELECT id, code FROM catalog.${table} WHERE code = ANY($1::text[])`,
      [chunk]
    );
    for (const r of res.rows) ids.set(r.code, r.id);
  }
  return ids;
}

/** Which of the codes the file references but does not define already exist in the database. */
export async function findKnownCodes(client: pg.ClientBase, data: CatalogImport): Promise<KnownCatalogCodes> {
  const refs = externalReferences(data);
  const substances = await idsByCode(client, 'substance', refs.substanceCodes);
  const generics = await idsByCode(client, 'generic_product', refs.genericCodes);
  return { substanceCodes: [...substances.keys()], genericCodes: [...generics.keys()] };
}

/** A composition key in the plan that already belongs to a generic with a different code. */
async function compositionCollisions(client: pg.ClientBase, plan: CatalogImportPlan): Promise<string[]> {
  const codeByKey = new Map(plan.generics.map((g) => [g.compositionKey, g.code]));
  const problems: string[] = [];
  for (const chunk of chunks([...codeByKey.keys()])) {
    const res = await client.query<{ code: string; composition_key: string }>(
      'SELECT code, composition_key FROM catalog.generic_product WHERE composition_key = ANY($1::text[])',
      [chunk]
    );
    for (const r of res.rows) {
      const code = codeByKey.get(r.composition_key);
      if (code !== undefined && code !== r.code) {
        problems.push(
          `generic ${code}: composition ${r.composition_key} already belongs to existing generic ${r.code}`
        );
      }
    }
  }
  return problems;
}

/** A GTIN in the plan that a brand not in the file already carries (brands in the file get their GTINs replaced). */
async function gtinCollisions(client: pg.ClientBase, plan: CatalogImportPlan): Promise<string[]> {
  const ownerInFile = new Map(plan.brands.flatMap((b) => b.gtins.map((g) => [g, b.code] as const)));
  if (ownerInFile.size === 0) return [];
  const inFile = new Set(plan.brands.map((b) => b.code));
  // One scan for the whole file: gtins has no index, and a GTIN lookup per chunk would rescan the table.
  const res = await client.query<{ code: string; gtin: string }>(
    `SELECT b.code, g AS gtin FROM catalog.brand_product b CROSS JOIN LATERAL unnest(b.gtins) AS g
     WHERE b.gtins && $1::text[]`,
    [[...ownerInFile.keys()]]
  );
  const problems: string[] = [];
  for (const r of res.rows) {
    const owner = ownerInFile.get(r.gtin);
    if (owner !== undefined && owner !== r.code && !inFile.has(r.code)) {
      problems.push(`brand ${owner}: GTIN ${r.gtin} already belongs to existing brand ${r.code}`);
    }
  }
  return problems;
}

/**
 * Existing brands whose generic link would change and existing generics whose composition would change, refused
 * unless allowed, and refused regardless while an APPROVED schedule assignment targets the item: those must be
 * reclassified through the ops maker-checker API first. For a brand that means its own id or its old or new generic.
 */
async function reclassifications(
  client: pg.ClientBase,
  plan: CatalogImportPlan,
  allow: boolean
): Promise<{ changes: Reclassification[]; problems: string[] }> {
  const changes: Reclassification[] = [];
  /** Assignment targets ("GENERIC:<id>") that block each change. */
  const targetsOf = new Map<Reclassification, string[]>();

  const existingGenerics = new Map<string, { id: string; key: string }>();
  for (const chunk of chunks(plan.generics.map((g) => g.code))) {
    const res = await client.query<{ id: string; code: string; composition_key: string }>(
      'SELECT id, code, composition_key FROM catalog.generic_product WHERE code = ANY($1::text[])',
      [chunk]
    );
    for (const r of res.rows) existingGenerics.set(r.code, { id: r.id, key: r.composition_key });
  }
  const genericIdByCode = new Map([...existingGenerics].map(([code, g]) => [code, g.id]));
  // Plan order, so the report is deterministic.
  for (const g of plan.generics) {
    const existing = existingGenerics.get(g.code);
    if (existing !== undefined && existing.key !== g.compositionKey) {
      const change: Reclassification = {
        kind: 'GENERIC_COMPOSITION',
        code: g.code,
        from: existing.key,
        to: g.compositionKey
      };
      changes.push(change);
      targetsOf.set(change, [`GENERIC:${existing.id}`]);
    }
  }

  const existingBrands = new Map<string, { id: string; genericId: string | null; genericCode: string | null }>();
  for (const chunk of chunks(plan.brands.map((b) => b.code))) {
    const res = await client.query<{
      id: string;
      code: string;
      generic_id: string | null;
      generic_code: string | null;
    }>(
      `SELECT b.id, b.code, g.id AS generic_id, g.code AS generic_code FROM catalog.brand_product b
       LEFT JOIN catalog.generic_product g ON g.id = b.generic_product_id WHERE b.code = ANY($1::text[])`,
      [chunk]
    );
    for (const r of res.rows) {
      existingBrands.set(r.code, { id: r.id, genericId: r.generic_id, genericCode: r.generic_code });
    }
  }
  const brandChanges: { change: Reclassification; brandId: string; fromId: string | null }[] = [];
  for (const b of plan.brands) {
    const existing = existingBrands.get(b.code);
    if (existing !== undefined && existing.genericCode !== b.genericCode) {
      brandChanges.push({
        change: { kind: 'BRAND_GENERIC', code: b.code, from: existing.genericCode, to: b.genericCode },
        brandId: existing.id,
        fromId: existing.genericId
      });
    }
  }
  const newTargets = [...new Set(brandChanges.flatMap((c) => (c.change.to === null ? [] : [c.change.to])))].filter(
    (code) => !genericIdByCode.has(code)
  );
  for (const [code, id] of await idsByCode(client, 'generic_product', newTargets)) genericIdByCode.set(code, id);
  for (const { change, brandId, fromId } of brandChanges) {
    const toId = change.to === null ? undefined : genericIdByCode.get(change.to);
    changes.push(change);
    targetsOf.set(change, [
      `BRAND:${brandId}`,
      ...(fromId === null ? [] : [`GENERIC:${fromId}`]),
      ...(toId === undefined ? [] : [`GENERIC:${toId}`])
    ]);
  }
  if (changes.length === 0) return { changes, problems: [] };

  // Hold off new assignment proposals and decisions until this import commits, so the check below stays true.
  await client.query('LOCK TABLE catalog.schedule_assignment IN SHARE MODE');
  const ids = [...new Set([...targetsOf.values()].flat().map((t) => t.slice(t.indexOf(':') + 1)))];
  const approved = new Set<string>();
  for (const chunk of chunks(ids)) {
    const res = await client.query<{ target: string }>(
      `SELECT DISTINCT target_type::text || ':' || target_id AS target FROM catalog.schedule_assignment
       WHERE state = 'APPROVED' AND target_id = ANY($1::uuid[])`,
      [chunk]
    );
    for (const r of res.rows) approved.add(r.target);
  }

  const problems: string[] = [];
  for (const change of changes) {
    if ((targetsOf.get(change) ?? []).some((t) => approved.has(t))) {
      const what = change.kind === 'BRAND_GENERIC' ? 'the brand or its old or new generic' : 'the generic';
      problems.push(
        `${describeReclassification(change)}: ${what} has approved schedule assignments; ` +
          'reclassify it through the ops maker-checker API first'
      );
    } else if (!allow) {
      problems.push(
        `${describeReclassification(change)}: changes legal classification; rerun with --allow-reclassify after review`
      );
    }
  }
  return { changes, problems };
}

const SUBSTANCE_UPSERT = `
INSERT INTO catalog.substance AS t (id, code, inn_name, synonyms, ndps_class, source, updated_at)
SELECT r.id, r.code, r.inn_name, r.synonyms, r.ndps_class, r.source, now()
FROM jsonb_to_recordset($1::jsonb) AS r(id uuid, code text, inn_name text, synonyms text[],
  ndps_class catalog.ndps_class, source catalog.catalog_source)
ON CONFLICT (code) DO UPDATE SET inn_name = EXCLUDED.inn_name, synonyms = EXCLUDED.synonyms,
  ndps_class = EXCLUDED.ndps_class, source = EXCLUDED.source, updated_at = now()
WHERE (t.inn_name, t.synonyms, t.ndps_class, t.source)
  IS DISTINCT FROM (EXCLUDED.inn_name, EXCLUDED.synonyms, EXCLUDED.ndps_class, EXCLUDED.source)
RETURNING (xmax = 0) AS inserted`;

const GENERIC_UPSERT = `
INSERT INTO catalog.generic_product AS t (id, code, dose_form, release_type, route, nti, composition_key, source, updated_at)
SELECT r.id, r.code, r.dose_form, r.release_type, r.route, r.nti, r.composition_key, r.source, now()
FROM jsonb_to_recordset($1::jsonb) AS r(id uuid, code text, dose_form text, release_type catalog.release_type,
  route text, nti boolean, composition_key text, source catalog.catalog_source)
ON CONFLICT (code) DO UPDATE SET dose_form = EXCLUDED.dose_form, release_type = EXCLUDED.release_type,
  route = EXCLUDED.route, nti = EXCLUDED.nti, composition_key = EXCLUDED.composition_key, source = EXCLUDED.source,
  updated_at = now()
WHERE (t.dose_form, t.release_type, t.route, t.nti, t.composition_key, t.source)
  IS DISTINCT FROM (EXCLUDED.dose_form, EXCLUDED.release_type, EXCLUDED.route, EXCLUDED.nti, EXCLUDED.composition_key,
    EXCLUDED.source)
RETURNING (xmax = 0) AS inserted`;

const BRAND_UPSERT = `
INSERT INTO catalog.brand_product AS t (id, code, generic_product_id, brand_name, manufacturer, product_class,
  pack_type, units_per_pack, base_unit, divisible, hsn, gtins, storage, source, updated_at)
SELECT r.id, r.code, r.generic_product_id, r.brand_name, r.manufacturer, r.product_class, r.pack_type,
  r.units_per_pack, r.base_unit, r.divisible, r.hsn, r.gtins, r.storage, r.source, now()
FROM jsonb_to_recordset($1::jsonb) AS r(id uuid, code text, generic_product_id uuid, brand_name text,
  manufacturer text, product_class catalog.product_class, pack_type catalog.pack_type, units_per_pack integer,
  base_unit catalog.base_unit, divisible boolean, hsn text, gtins text[], storage catalog.storage_condition,
  source catalog.catalog_source)
ON CONFLICT (code) DO UPDATE SET generic_product_id = EXCLUDED.generic_product_id, brand_name = EXCLUDED.brand_name,
  manufacturer = EXCLUDED.manufacturer, product_class = EXCLUDED.product_class, pack_type = EXCLUDED.pack_type,
  units_per_pack = EXCLUDED.units_per_pack, base_unit = EXCLUDED.base_unit, divisible = EXCLUDED.divisible,
  hsn = EXCLUDED.hsn, gtins = EXCLUDED.gtins, storage = EXCLUDED.storage, source = EXCLUDED.source, updated_at = now()
WHERE (t.generic_product_id, t.brand_name, t.manufacturer, t.product_class, t.pack_type, t.units_per_pack,
    t.base_unit, t.divisible, t.hsn, t.gtins, t.storage, t.source)
  IS DISTINCT FROM (EXCLUDED.generic_product_id, EXCLUDED.brand_name, EXCLUDED.manufacturer, EXCLUDED.product_class,
    EXCLUDED.pack_type, EXCLUDED.units_per_pack, EXCLUDED.base_unit, EXCLUDED.divisible, EXCLUDED.hsn, EXCLUDED.gtins,
    EXCLUDED.storage, EXCLUDED.source)
RETURNING (xmax = 0) AS inserted`;

const INGREDIENT_INSERT = `
INSERT INTO catalog.generic_ingredient (generic_product_id, substance_id, strength_value, strength_unit)
SELECT r.generic_product_id, r.substance_id, r.strength_value, r.strength_unit
FROM jsonb_to_recordset($1::jsonb) AS r(generic_product_id uuid, substance_id uuid, strength_value text,
  strength_unit text)`;

function resolve(ids: Map<string, string>, kind: string, code: string): string {
  const id = ids.get(code);
  // planCatalogImport checked every reference, so this only happens if a row vanished mid-transaction.
  if (id === undefined) throw new Error(`catalog import: ${kind} ${code} not found in the database`);
  return id;
}

/**
 * Write a plan inside the caller's open transaction: upsert substances, generics and brands by code, replace the
 * ingredient set of every generic in the plan. Every reference in the plan must exist in the file or the database.
 *
 * @throws CatalogImportError, before writing anything, for a composition or GTIN that belongs to another item, or a
 * change of legal classification (see {@link Reclassification}) that is not allowed.
 */
export async function writeCatalogPlan(
  client: pg.ClientBase,
  plan: CatalogImportPlan,
  opts: WriteCatalogOptions = {}
): Promise<CatalogImportCounts> {
  const reclass = await reclassifications(client, plan, opts.allowReclassify ?? false);
  const problems = [
    ...(await compositionCollisions(client, plan)),
    ...(await gtinCollisions(client, plan)),
    ...reclass.problems
  ];
  if (problems.length > 0)
    throw new CatalogImportError(problems, 'catalog import: refused, conflicts with the database');

  const substances = await upsert(
    client,
    SUBSTANCE_UPSERT,
    plan.substances.map((s) => ({
      id: newId(),
      code: s.code,
      inn_name: s.innName,
      synonyms: s.synonyms,
      ndps_class: s.ndpsClass,
      source: s.source
    }))
  );

  const generics = await upsert(
    client,
    GENERIC_UPSERT,
    plan.generics.map((g) => ({
      id: newId(),
      code: g.code,
      dose_form: g.doseForm,
      release_type: g.releaseType,
      route: g.route,
      nti: g.nti,
      composition_key: g.compositionKey,
      source: g.source
    }))
  );

  const substanceIds = await idsByCode(client, 'substance', [
    ...new Set(plan.generics.flatMap((g) => g.ingredients.map((i) => i.substanceCode)))
  ]);
  const genericIds = await idsByCode(client, 'generic_product', [
    ...new Set([
      ...plan.generics.map((g) => g.code),
      ...plan.brands.flatMap((b) => (b.genericCode === null ? [] : [b.genericCode]))
    ])
  ]);

  const replaced = plan.generics.map((g) => resolve(genericIds, 'generic', g.code));
  for (const chunk of chunks(replaced)) {
    await client.query('DELETE FROM catalog.generic_ingredient WHERE generic_product_id = ANY($1::uuid[])', [chunk]);
  }
  const ingredientRows = plan.generics.flatMap((g) =>
    g.ingredients.map((i) => ({
      generic_product_id: resolve(genericIds, 'generic', g.code),
      substance_id: resolve(substanceIds, 'substance', i.substanceCode),
      strength_value: i.strengthValue,
      strength_unit: i.strengthUnit
    }))
  );
  for (const chunk of chunks(ingredientRows)) await client.query(INGREDIENT_INSERT, [JSON.stringify(chunk)]);

  const brands = await upsert(
    client,
    BRAND_UPSERT,
    plan.brands.map((b) => ({
      id: newId(),
      code: b.code,
      generic_product_id: b.genericCode === null ? null : resolve(genericIds, 'generic', b.genericCode),
      brand_name: b.brandName,
      manufacturer: b.manufacturer,
      product_class: b.productClass,
      pack_type: b.packType,
      units_per_pack: b.unitsPerPack,
      base_unit: b.baseUnit,
      divisible: b.divisible,
      hsn: b.hsn,
      gtins: b.gtins,
      storage: b.storage,
      source: b.source
    }))
  );

  return { substances, generics, brands, ingredients: ingredientRows.length, reclassified: reclass.changes };
}

/**
 * The whole import in one transaction: look up codes the file references from earlier imports, plan (cross-checks),
 * write. A dry run does all of it, including database constraint checks, then rolls back.
 *
 * @throws CatalogImportError for an invalid file or a conflict with the database (see {@link writeCatalogPlan}); the
 * transaction is rolled back on any error.
 */
export async function runCatalogImport(
  client: pg.ClientBase,
  data: CatalogImport,
  opts: WriteCatalogOptions & { dryRun?: boolean } = {}
): Promise<CatalogImportResult> {
  const dryRun = opts.dryRun ?? false;
  await client.query('BEGIN');
  try {
    const plan = planCatalogImport(data, await findKnownCodes(client, data));
    const counts = await writeCatalogPlan(client, plan, opts);
    await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
    return { plan, counts, dryRun };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  }
}

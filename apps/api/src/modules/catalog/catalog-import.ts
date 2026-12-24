/**
 * Global medicine catalog import: validate a file in the canonical import format and plan the rows to write.
 * Pure functions, no database access (the writer is catalog-import-db.ts, the CLI is scripts/import-catalog.ts).
 */
import { catalogImportSchema, type CatalogImport } from '@chemist/contracts';
import {
  compositionKey,
  normalizeDoseForm,
  normalizeStrength,
  type CanonicalStrengthUnit,
  type ReleaseType
} from '@chemist/catalog-core';

type Source = CatalogImport['source'];
type SubstanceIn = CatalogImport['substances'][number];
type BrandIn = CatalogImport['brands'][number];

export interface PlannedSubstance {
  code: string;
  innName: string;
  synonyms: string[];
  ndpsClass: SubstanceIn['ndpsClass'];
  source: Source;
}

export interface PlannedIngredient {
  substanceCode: string;
  /** Canonical decimal string (catalog-core normalizeStrength). */
  strengthValue: string;
  strengthUnit: CanonicalStrengthUnit;
}

export interface PlannedGeneric {
  code: string;
  /** Normalised dose form (catalog-core normalizeDoseForm), the same text the composition key uses. */
  doseForm: string;
  releaseType: ReleaseType;
  route: string;
  nti: boolean;
  compositionKey: string;
  /** Sorted by substance code. */
  ingredients: PlannedIngredient[];
  source: Source;
}

export interface PlannedBrand {
  code: string;
  /** Generic product code, or null for an item with no generic (device, cosmetic, …). */
  genericCode: string | null;
  brandName: string;
  manufacturer: string;
  productClass: BrandIn['productClass'];
  packType: BrandIn['packType'];
  unitsPerPack: number;
  baseUnit: BrandIn['baseUnit'];
  divisible: boolean;
  hsn: string | null;
  gtins: string[];
  storage: BrandIn['storage'];
  source: Source;
}

export interface CatalogImportPlan {
  source: Source;
  substances: PlannedSubstance[];
  generics: PlannedGeneric[];
  brands: PlannedBrand[];
}

/** Codes that already exist in the database, so a file may reference rows from an earlier import. */
export interface KnownCatalogCodes {
  substanceCodes?: Iterable<string>;
  genericCodes?: Iterable<string>;
}

/** Thrown when a catalog file is invalid; `problems` lists every problem found, one line each. */
export class CatalogImportError extends Error {
  constructor(
    readonly problems: string[],
    heading = 'catalog import: invalid file'
  ) {
    const shown = problems.slice(0, MAX_PROBLEMS_SHOWN);
    const more = problems.length > shown.length ? `\n  … and ${problems.length - shown.length} more` : '';
    super(
      `${heading} (${problems.length} problem${problems.length === 1 ? '' : 's'}):\n  ${shown.join('\n  ')}${more}`
    );
    this.name = 'CatalogImportError';
  }
}

const MAX_ZOD_ISSUES_SHOWN = 10;
const MAX_PROBLEMS_SHOWN = 50;

/** Validate a parsed JSON value against the import contract (strict: unknown keys are refused). */
export function parseCatalogImport(json: unknown): CatalogImport {
  const result = catalogImportSchema.safeParse(json);
  if (result.success) return result.data;
  const issues = result.error.issues.map((issue) => {
    const path = issue.path.map(String).join('.');
    return `${path === '' ? '(root)' : path}: ${issue.message}`;
  });
  const shown = issues.slice(0, MAX_ZOD_ISSUES_SHOWN);
  throw new CatalogImportError(
    issues.length > shown.length ? [...shown, `… and ${issues.length - shown.length} more schema issues`] : shown,
    'catalog import: file does not match the import format'
  );
}

/** Codes the file references but does not define (to be looked up in the database). */
export function externalReferences(data: CatalogImport): { substanceCodes: string[]; genericCodes: string[] } {
  const substances = new Set(data.substances.map((s) => s.code));
  const generics = new Set(data.generics.map((g) => g.code));
  const substanceCodes = new Set<string>();
  const genericCodes = new Set<string>();
  for (const g of data.generics) {
    for (const i of g.ingredients) if (!substances.has(i.substance)) substanceCodes.add(i.substance);
  }
  for (const b of data.brands) if (b.generic !== null && !generics.has(b.generic)) genericCodes.add(b.generic);
  return { substanceCodes: [...substanceCodes].sort(), genericCodes: [...genericCodes].sort() };
}

function duplicates(codes: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const c of codes) (seen.has(c) ? dup : seen).add(c);
  return [...dup].sort();
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Cross-check a validated file and compute the rows to write: composition keys, canonical strengths, normalised dose
 * forms. References may point at codes defined in the file or listed in `known` (already in the database).
 *
 * @throws CatalogImportError listing every problem: duplicate codes, unknown substance or generic references, a
 * substance listed twice in one generic, a bad strength or dose form, two generics with the same composition, or a
 * GTIN listed on more than one brand.
 */
export function planCatalogImport(data: CatalogImport, known: KnownCatalogCodes = {}): CatalogImportPlan {
  const problems: string[] = [];
  for (const [label, rows] of [
    ['substance', data.substances],
    ['generic', data.generics],
    ['brand', data.brands]
  ] as const) {
    for (const code of duplicates(rows.map((r) => r.code))) problems.push(`duplicate ${label} code ${code}`);
  }

  const substanceCodes = new Set([...data.substances.map((s) => s.code), ...(known.substanceCodes ?? [])]);
  const genericCodes = new Set([...data.generics.map((g) => g.code), ...(known.genericCodes ?? [])]);

  const substances: PlannedSubstance[] = data.substances.map((s) => ({
    code: s.code,
    innName: s.innName,
    synonyms: s.synonyms,
    ndpsClass: s.ndpsClass,
    source: data.source
  }));

  const generics: PlannedGeneric[] = [];
  const byKey = new Map<string, string>();
  for (const g of data.generics) {
    const before = problems.length;
    const seen = new Set<string>();
    for (const i of g.ingredients) {
      if (seen.has(i.substance)) problems.push(`generic ${g.code}: substance ${i.substance} listed more than once`);
      seen.add(i.substance);
      if (!substanceCodes.has(i.substance)) problems.push(`generic ${g.code}: unknown substance code ${i.substance}`);
    }
    let doseForm = '';
    try {
      doseForm = normalizeDoseForm(g.doseForm);
    } catch (err) {
      problems.push(`generic ${g.code}: ${message(err)}`);
    }
    const ingredients: PlannedIngredient[] = [];
    for (const i of g.ingredients) {
      try {
        const s = normalizeStrength(i.strength, i.unit);
        ingredients.push({ substanceCode: i.substance, strengthValue: s.value, strengthUnit: s.unit });
      } catch (err) {
        problems.push(`generic ${g.code}: substance ${i.substance}: ${message(err)}`);
      }
    }
    if (problems.length > before) continue;

    const key = compositionKey({
      ingredients: g.ingredients.map((i) => ({ substanceCode: i.substance, strength: i.strength, unit: i.unit })),
      doseForm: g.doseForm,
      releaseType: g.releaseType
    });
    const other = byKey.get(key);
    if (other !== undefined && other !== g.code) {
      problems.push(`generics ${other} and ${g.code} have the same composition ${key}`);
    }
    byKey.set(key, g.code);
    ingredients.sort((a, b) => (a.substanceCode < b.substanceCode ? -1 : a.substanceCode > b.substanceCode ? 1 : 0));
    generics.push({
      code: g.code,
      doseForm,
      releaseType: g.releaseType,
      route: g.route,
      nti: g.nti,
      compositionKey: key,
      ingredients,
      source: data.source
    });
  }

  const brands: PlannedBrand[] = [];
  const gtinOwner = new Map<string, string>();
  for (const b of data.brands) {
    for (const gtin of b.gtins) {
      const owner = gtinOwner.get(gtin);
      if (owner === b.code) problems.push(`brand ${b.code}: GTIN ${gtin} listed more than once`);
      else if (owner !== undefined) problems.push(`GTIN ${gtin} is listed on brands ${owner} and ${b.code}`);
      else gtinOwner.set(gtin, b.code);
    }
    if (b.generic !== null && !genericCodes.has(b.generic)) {
      problems.push(`brand ${b.code}: unknown generic code ${b.generic}`);
      continue;
    }
    brands.push({
      code: b.code,
      genericCode: b.generic,
      brandName: b.brandName,
      manufacturer: b.manufacturer,
      productClass: b.productClass,
      packType: b.packType,
      unitsPerPack: b.unitsPerPack,
      baseUnit: b.baseUnit,
      divisible: b.divisible,
      hsn: b.hsn,
      gtins: b.gtins,
      storage: b.storage,
      source: data.source
    });
  }

  if (problems.length > 0) throw new CatalogImportError(problems);
  return { source: data.source, substances, generics, brands };
}

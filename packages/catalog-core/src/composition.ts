import type { releaseTypeSchema } from '@chemist/contracts';
import { normalizeStrength, type StrengthUnit } from './strength.js';

/** Release types (from the shared contract). */
export type ReleaseType = (typeof releaseTypeSchema)['options'][number];

/**
 * Version of the composition key format below. The key is stored in a UNIQUE column, so its format, the strength
 * conversions and the dose-form synonym table are frozen: any change needs a new version and a data migration.
 */
export const COMPOSITION_KEY_VERSION = 1;

/** Same rule as the contract's `code`: upper-case letters, digits, `.`, `_`, `-`, at most 40. */
export const SUBSTANCE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{0,39}$/;

const RELEASE_TYPES: ReadonlySet<string> = new Set<ReleaseType>(['IR', 'SR', 'ER', 'MR', 'DR']);

/** Most ingredients a generic may have (matches the import contract). */
export const MAX_INGREDIENTS = 12;

/** Most characters a normalised dose form may have (matches the import contract). */
export const MAX_DOSE_FORM_LENGTH = 60;

/**
 * Dose-form synonyms, matched against the whole normalised text. Frozen for COMPOSITION_KEY_VERSION 1:
 * adding an entry changes keys of existing generics.
 */
const DOSE_FORM_SYNONYMS: Readonly<Record<string, string>> = {
  tab: 'tablet',
  tabs: 'tablet',
  tablets: 'tablet',
  cap: 'capsule',
  caps: 'capsule',
  capsules: 'capsule',
  syp: 'syrup',
  syrups: 'syrup',
  inj: 'injection',
  injections: 'injection',
  susp: 'suspension',
  suspensions: 'suspension',
  oint: 'ointment',
  ointments: 'ointment',
  creams: 'cream',
  soln: 'solution',
  solutions: 'solution'
};

/** Characters the key uses as separators; they may not appear inside a dose form. */
const KEY_SEPARATORS = /[|+:]/;

/**
 * Normalises a dose form: trim, lower-case, collapse whitespace, drop a trailing full stop ("Tab." → "tab"), then map
 * whole-text synonyms ("tab", "tablets" → "tablet"). Unknown forms are kept as normalised text.
 *
 * @throws TypeError when empty, longer than 60 characters, or containing a key separator (`|`, `+`, `:`).
 */
export function normalizeDoseForm(doseForm: string): string {
  if (typeof doseForm !== 'string') throw new TypeError('doseForm must be a string');
  const text = doseForm.trim().toLowerCase().replace(/\s+/g, ' ').replace(/\.+$/, '').trimEnd();
  if (text.length === 0) throw new TypeError('doseForm must not be empty');
  if (text.length > MAX_DOSE_FORM_LENGTH) throw new TypeError(`doseForm longer than ${MAX_DOSE_FORM_LENGTH}`);
  if (KEY_SEPARATORS.test(text)) throw new TypeError('doseForm must not contain |, + or :');
  return Object.hasOwn(DOSE_FORM_SYNONYMS, text) ? (DOSE_FORM_SYNONYMS[text] ?? text) : text;
}

export interface CompositionIngredient {
  substanceCode: string;
  strength: number;
  unit: StrengthUnit;
}

export interface CompositionInput {
  ingredients: readonly CompositionIngredient[];
  doseForm: string;
  releaseType: ReleaseType;
}

/**
 * Deterministic composition key (ADR-016: substitutes match only on identical composition).
 *
 * Format (version 1):
 * `<CODE>:<value><unit>[+<CODE>:<value><unit>...]|<doseForm>|<releaseType>`
 * - ingredients sorted by substance code (plain code-unit order, locale independent);
 * - value/unit from {@link normalizeStrength} (e.g. `500mg`, `0.5mg`, `25mg_per_ml`);
 * - dose form from {@link normalizeDoseForm}.
 *
 * Example: `AMOXICILLIN:250mg+CLAVULANIC_ACID:125mg|tablet|IR`.
 *
 * @throws TypeError for no or too many ingredients, a bad substance code, a duplicate substance, a bad dose form or
 * an unknown release type; RangeError for a bad strength.
 */
export function compositionKey(input: CompositionInput): string {
  const { ingredients } = input;
  if (!Array.isArray(ingredients) || ingredients.length === 0) {
    throw new TypeError('composition needs at least one ingredient');
  }
  if (ingredients.length > MAX_INGREDIENTS) {
    throw new TypeError(`composition has more than ${MAX_INGREDIENTS} ingredients`);
  }
  if (!RELEASE_TYPES.has(input.releaseType)) {
    throw new TypeError(`unknown release type: ${String(input.releaseType)}`);
  }
  const seen = new Set<string>();
  const parts = ingredients.map((ingredient) => {
    const code = ingredient.substanceCode;
    if (typeof code !== 'string' || !SUBSTANCE_CODE_PATTERN.test(code)) {
      throw new TypeError('substanceCode must be upper-case letters, digits, . _ - (max 40)');
    }
    if (seen.has(code)) throw new TypeError(`duplicate substance in composition: ${code}`);
    seen.add(code);
    const strength = normalizeStrength(ingredient.strength, ingredient.unit);
    return { code, text: `${code}:${strength.value}${strength.unit}` };
  });
  parts.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
  return `${parts.map((p) => p.text).join('+')}|${normalizeDoseForm(input.doseForm)}|${input.releaseType}`;
}

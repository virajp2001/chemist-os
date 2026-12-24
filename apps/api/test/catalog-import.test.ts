import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CatalogImport } from '@chemist/contracts';
import {
  CatalogImportError,
  externalReferences,
  parseCatalogImport,
  planCatalogImport
} from '../src/modules/catalog/catalog-import.js';

const raw = (): Record<string, unknown> =>
  JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'catalog-sample.json'), 'utf8')) as Record<
    string,
    unknown
  >;
const sample = (): CatalogImport => parseCatalogImport(raw());

/** Runs the planner and returns the problems it reports (fails the test if it does not throw). */
function problemsOf(data: CatalogImport, known = {}): string[] {
  try {
    planCatalogImport(data, known);
  } catch (err) {
    expect(err).toBeInstanceOf(CatalogImportError);
    return (err as CatalogImportError).problems;
  }
  throw new Error('expected planCatalogImport to throw');
}

describe('parseCatalogImport', () => {
  it('accepts the sample file and applies the contract defaults', () => {
    const data = sample();
    expect(data.source).toBe('TEST');
    expect(data.substances).toHaveLength(4);
    expect(data.substances[1]).toEqual({
      code: 'FX-AMOXICILLIN',
      innName: 'Amoxicillin',
      synonyms: [],
      ndpsClass: 'NONE'
    });
    expect(data.generics[0]).toMatchObject({ releaseType: 'IR', nti: false });
    expect(data.brands[1]).toMatchObject({ productClass: 'DRUG', divisible: false, gtins: [], storage: 'ROOM' });
  });

  it('lists schema problems with their paths', () => {
    const bad = raw();
    (bad.substances as Record<string, unknown>[])[0]!.code = 'lower-case';
    (bad.brands as Record<string, unknown>[])[2]!.hsn = '30';
    bad.extra = true;
    const run = () => parseCatalogImport(bad);
    expect(run).toThrow(CatalogImportError);
    expect(run).toThrow(/substances\.0\.code: code: upper-case/);
    expect(run).toThrow(/brands\.2\.hsn: hsn: 4, 6 or 8 digits/);
    expect(run).toThrow(/\(root\)|extra/);
  });

  it('shows at most 10 schema issues and says how many more there are', () => {
    const bad = raw();
    bad.substances = Array.from({ length: 15 }, () => ({ code: 'x' }));
    try {
      parseCatalogImport(bad);
      expect.unreachable();
    } catch (err) {
      const { problems } = err as CatalogImportError;
      expect(problems).toHaveLength(11);
      expect(problems[10]).toMatch(/and \d+ more schema issues/);
    }
  });

  it('refuses something that is not a catalog at all', () => {
    expect(() => parseCatalogImport(null)).toThrow(/\(root\)/);
    expect(() => parseCatalogImport([])).toThrow(CatalogImportError);
  });
});

describe('planCatalogImport', () => {
  it('plans the sample: composition keys, canonical strengths, normalised dose forms', () => {
    const plan = planCatalogImport(sample());
    expect(plan.source).toBe('TEST');
    expect(plan.substances.map((s) => s.code)).toEqual([
      'FX-PARACETAMOL',
      'FX-AMOXICILLIN',
      'FX-CLAVULANIC_ACID',
      'FX-ZORBENOL'
    ]);
    expect(plan.substances.every((s) => s.source === 'TEST')).toBe(true);
    expect(plan.generics.map((g) => [g.code, g.doseForm, g.compositionKey])).toEqual([
      ['FX-G-PCM-500-TAB', 'tablet', 'FX-PARACETAMOL:500mg|tablet|IR'],
      ['FX-G-PCM-125-SYP', 'syrup', 'FX-PARACETAMOL:25mg_per_ml|syrup|IR'],
      ['FX-G-AMOX-CLAV-TAB', 'tablet', 'FX-AMOXICILLIN:500mg+FX-CLAVULANIC_ACID:125mg|tablet|IR'],
      ['FX-G-ZORB-SR-CAP', 'capsule', 'FX-ZORBENOL:0.75mg|capsule|SR']
    ]);
    // 0.5 g is stored as 500 mg; ingredients are sorted by substance code.
    expect(plan.generics[2]!.ingredients).toEqual([
      { substanceCode: 'FX-AMOXICILLIN', strengthValue: '500', strengthUnit: 'mg' },
      { substanceCode: 'FX-CLAVULANIC_ACID', strengthValue: '125', strengthUnit: 'mg' }
    ]);
    expect(plan.generics[3]!.ingredients).toEqual([
      { substanceCode: 'FX-ZORBENOL', strengthValue: '0.75', strengthUnit: 'mg' }
    ]);
    expect(plan.generics[3]).toMatchObject({ releaseType: 'SR', nti: true, route: 'oral', source: 'TEST' });
    expect(plan.brands).toHaveLength(5);
    expect(plan.brands[0]).toEqual({
      code: 'FX-B-SAMPLEOL-500',
      genericCode: 'FX-G-PCM-500-TAB',
      brandName: 'Sampleol 500',
      manufacturer: 'Fixture Remedies (synthetic)',
      productClass: 'DRUG',
      packType: 'STRIP',
      unitsPerPack: 10,
      baseUnit: 'TAB',
      divisible: true,
      hsn: '30049099',
      gtins: ['89000000000017'],
      storage: 'ROOM',
      source: 'TEST'
    });
    expect(plan.brands[4]).toMatchObject({ genericCode: null, productClass: 'DEVICE', hsn: null });
  });

  it('is deterministic and independent of ingredient order and unit spelling', () => {
    const a = sample();
    const b = sample();
    b.generics[2]!.ingredients = [
      { substance: 'FX-AMOXICILLIN', strength: 500, unit: 'mg' },
      { substance: 'FX-CLAVULANIC_ACID', strength: 125_000, unit: 'mcg' }
    ];
    expect(planCatalogImport(b)).toEqual(planCatalogImport(a));
    expect(planCatalogImport(a)).toEqual(planCatalogImport(sample()));
  });

  it('refuses duplicate codes within the file', () => {
    const data = sample();
    data.substances.push({ ...data.substances[0]! });
    data.generics.push({ ...data.generics[1]! });
    data.brands.push({ ...data.brands[3]! });
    const problems = problemsOf(data);
    expect(problems).toContain('duplicate substance code FX-PARACETAMOL');
    expect(problems).toContain('duplicate generic code FX-G-PCM-125-SYP');
    expect(problems).toContain('duplicate brand code FX-B-ZORBENIX-SR');
  });

  it('refuses a generic that references an unknown substance', () => {
    const data = sample();
    data.generics[0]!.ingredients[0]!.substance = 'FX-NOPE';
    expect(problemsOf(data)).toEqual(['generic FX-G-PCM-500-TAB: unknown substance code FX-NOPE']);
  });

  it('refuses a brand that references an unknown generic', () => {
    const data = sample();
    data.brands[0]!.generic = 'FX-G-NOPE';
    expect(problemsOf(data)).toEqual(['brand FX-B-SAMPLEOL-500: unknown generic code FX-G-NOPE']);
  });

  it('allows references to codes already in the database', () => {
    const data = sample();
    data.substances = data.substances.filter((s) => s.code !== 'FX-PARACETAMOL');
    data.generics = data.generics.filter((g) => g.code !== 'FX-G-PCM-500-TAB');
    expect(externalReferences(data)).toEqual({
      substanceCodes: ['FX-PARACETAMOL'],
      genericCodes: ['FX-G-PCM-500-TAB']
    });
    expect(problemsOf(data)).toHaveLength(2);
    const plan = planCatalogImport(data, {
      substanceCodes: ['FX-PARACETAMOL'],
      genericCodes: new Set(['FX-G-PCM-500-TAB'])
    });
    expect(plan.generics[0]!.compositionKey).toBe('FX-PARACETAMOL:25mg_per_ml|syrup|IR');
    expect(plan.brands[0]!.genericCode).toBe('FX-G-PCM-500-TAB');
  });

  it('refuses two generics with the same composition', () => {
    const data = sample();
    data.generics.push({
      ...data.generics[0]!,
      code: 'FX-G-PCM-500-TAB-COPY',
      doseForm: 'Tab.',
      ingredients: [{ substance: 'FX-PARACETAMOL', strength: 0.5, unit: 'g' }]
    });
    expect(problemsOf(data)).toEqual([
      'generics FX-G-PCM-500-TAB and FX-G-PCM-500-TAB-COPY have the same composition FX-PARACETAMOL:500mg|tablet|IR'
    ]);
  });

  it('refuses a generic that lists the same substance twice', () => {
    const data = sample();
    data.generics[2]!.ingredients.push({ substance: 'FX-AMOXICILLIN', strength: 250, unit: 'mg' });
    expect(problemsOf(data)).toEqual(['generic FX-G-AMOX-CLAV-TAB: substance FX-AMOXICILLIN listed more than once']);
  });

  it('refuses a strength too small to store and a dose form with a key separator', () => {
    const data = sample();
    data.generics[0]!.ingredients[0] = { substance: 'FX-PARACETAMOL', strength: 0.5, unit: 'ng' };
    data.generics[1]!.doseForm = 'syrup|drops';
    const problems = problemsOf(data);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^generic FX-G-PCM-500-TAB: substance FX-PARACETAMOL: .*decimal places/);
    expect(problems[1]).toMatch(/^generic FX-G-PCM-125-SYP: doseForm must not contain/);
  });

  it('refuses a GTIN listed on two brands, or twice on one brand', () => {
    const data = sample();
    data.brands[2]!.gtins = ['89000000000017'];
    data.brands[3]!.gtins = ['89000000000024', '89000000000024'];
    expect(problemsOf(data)).toEqual([
      'GTIN 89000000000017 is listed on brands FX-B-SAMPLEOL-500 and FX-B-FIXTURAMOX-CV',
      'brand FX-B-ZORBENIX-SR: GTIN 89000000000024 listed more than once'
    ]);
  });

  it('reports every problem at once in the error message', () => {
    const data = sample();
    data.generics[0]!.ingredients[0]!.substance = 'FX-NOPE';
    data.brands[0]!.generic = 'FX-G-NOPE';
    expect(() => planCatalogImport(data)).toThrow(
      /invalid file \(2 problems\):\n {2}generic FX-G-PCM-500-TAB: unknown substance code FX-NOPE\n {2}brand FX-B-SAMPLEOL-500/
    );
  });
});

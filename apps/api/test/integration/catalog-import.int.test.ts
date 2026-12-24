import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import pg from 'pg';
import { newId } from '@chemist/domain';
import type { CatalogImport } from '@chemist/contracts';
import { CatalogImportError, parseCatalogImport } from '../../src/modules/catalog/catalog-import.js';
import { describeReclassification, runCatalogImport } from '../../src/modules/catalog/catalog-import-db.js';
import { ownerClient } from './fixtures.js';

const sample = (): CatalogImport =>
  parseCatalogImport(
    JSON.parse(readFileSync(join(import.meta.dirname, '..', 'fixtures', 'catalog-sample.json'), 'utf8'))
  );

let owner: pg.Client;
let app: pg.Client;

/** Ids of the synthetic (FX-) rows, by code, per table. */
async function snapshot() {
  const ids = async (table: string) =>
    Object.fromEntries(
      (
        await owner.query<{ code: string; id: string }>(
          `SELECT code, id FROM catalog.${table} WHERE code LIKE 'FX-%' ORDER BY code`
        )
      ).rows.map((r) => [r.code, r.id])
    );
  const ingredients = await owner.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM catalog.generic_ingredient i
     JOIN catalog.generic_product g ON g.id = i.generic_product_id WHERE g.code LIKE 'FX-%'`
  );
  return {
    substances: await ids('substance'),
    generics: await ids('generic_product'),
    brands: await ids('brand_product'),
    ingredients: ingredients.rows[0]!.n
  };
}

beforeAll(async () => {
  owner = await ownerClient();
  app = new pg.Client({ connectionString: inject('appUrl') });
  await app.connect();
});

afterAll(async () => {
  await owner?.end();
  await app?.end();
});

describe('catalog import (schema owner)', () => {
  let first: Awaited<ReturnType<typeof snapshot>>;

  it('a dry run reports the counts and writes nothing', async () => {
    const { counts, dryRun } = await runCatalogImport(owner, sample(), { dryRun: true });
    expect(dryRun).toBe(true);
    expect(counts.substances).toEqual({ inserted: 4, updated: 0, unchanged: 0 });
    expect(counts.brands).toEqual({ inserted: 5, updated: 0, unchanged: 0 });
    const after = await snapshot();
    expect(after).toEqual({ substances: {}, generics: {}, brands: {}, ingredients: 0 });
  });

  it('imports the sample file', async () => {
    const { counts } = await runCatalogImport(owner, sample());
    expect(counts).toEqual({
      substances: { inserted: 4, updated: 0, unchanged: 0 },
      generics: { inserted: 4, updated: 0, unchanged: 0 },
      brands: { inserted: 5, updated: 0, unchanged: 0 },
      ingredients: 5,
      reclassified: []
    });
    first = await snapshot();
    expect(Object.keys(first.substances)).toHaveLength(4);
    expect(Object.keys(first.generics)).toHaveLength(4);
    expect(Object.keys(first.brands)).toHaveLength(5);
    expect(first.ingredients).toBe(5);

    const combo = await owner.query(
      `SELECT g.composition_key, g.dose_form, g.source::text, s.code, i.strength_value, i.strength_unit
       FROM catalog.generic_product g
       JOIN catalog.generic_ingredient i ON i.generic_product_id = g.id
       JOIN catalog.substance s ON s.id = i.substance_id
       WHERE g.code = 'FX-G-AMOX-CLAV-TAB' ORDER BY s.code`
    );
    expect(combo.rows).toEqual([
      {
        composition_key: 'FX-AMOXICILLIN:500mg+FX-CLAVULANIC_ACID:125mg|tablet|IR',
        dose_form: 'tablet',
        source: 'TEST',
        code: 'FX-AMOXICILLIN',
        strength_value: '500',
        strength_unit: 'mg'
      },
      {
        composition_key: 'FX-AMOXICILLIN:500mg+FX-CLAVULANIC_ACID:125mg|tablet|IR',
        dose_form: 'tablet',
        source: 'TEST',
        code: 'FX-CLAVULANIC_ACID',
        strength_value: '125',
        strength_unit: 'mg'
      }
    ]);

    const brand = await owner.query(
      `SELECT b.generic_product_id, b.hsn, b.gtins, b.divisible, b.status::text, b.storage::text
       FROM catalog.brand_product b WHERE b.code = 'FX-B-SAMPLEOL-500'`
    );
    expect(brand.rows[0]).toEqual({
      generic_product_id: first.generics['FX-G-PCM-500-TAB'],
      hsn: '30049099',
      gtins: ['89000000000017'],
      divisible: true,
      status: 'ACTIVE',
      storage: 'ROOM'
    });
    const device = await owner.query(
      `SELECT generic_product_id FROM catalog.brand_product WHERE code = 'FX-B-DEMOTHERM'`
    );
    expect(device.rows[0]).toEqual({ generic_product_id: null });
  });

  it('is idempotent: importing the same file again changes nothing and keeps every id', async () => {
    const { counts } = await runCatalogImport(owner, sample());
    expect(counts).toEqual({
      substances: { inserted: 0, updated: 0, unchanged: 4 },
      generics: { inserted: 0, updated: 0, unchanged: 4 },
      brands: { inserted: 0, updated: 0, unchanged: 5 },
      ingredients: 5,
      reclassified: []
    });
    expect(await snapshot()).toEqual(first);
  });

  it('updates a changed brand in place', async () => {
    const data = sample();
    data.brands[2]!.brandName = 'Fixturamox CV 625 Duo';
    const { counts } = await runCatalogImport(owner, data);
    expect(counts.brands).toEqual({ inserted: 0, updated: 1, unchanged: 4 });
    expect(await snapshot()).toEqual(first);
    const res = await owner.query(`SELECT id, brand_name FROM catalog.brand_product WHERE code = 'FX-B-FIXTURAMOX-CV'`);
    expect(res.rows[0]).toEqual({ id: first.brands['FX-B-FIXTURAMOX-CV'], brand_name: 'Fixturamox CV 625 Duo' });
  });

  it('lets a later file reference substances and generics imported earlier', async () => {
    const data: CatalogImport = {
      source: 'TEST',
      substances: [],
      generics: [
        {
          code: 'FX-G-PCM-650-TAB',
          doseForm: 'tab',
          releaseType: 'IR',
          route: 'oral',
          nti: false,
          ingredients: [{ substance: 'FX-PARACETAMOL', strength: 650, unit: 'mg' }]
        }
      ],
      brands: [
        {
          ...sample().brands[0]!,
          code: 'FX-B-SAMPLEOL-500-15',
          unitsPerPack: 15,
          gtins: []
        }
      ]
    };
    const { counts } = await runCatalogImport(owner, data);
    expect(counts.generics.inserted).toBe(1);
    expect(counts.brands.inserted).toBe(1);
    const res = await owner.query(
      `SELECT generic_product_id FROM catalog.brand_product WHERE code = 'FX-B-SAMPLEOL-500-15'`
    );
    expect(res.rows[0]).toEqual({ generic_product_id: first.generics['FX-G-PCM-500-TAB'] });
  });

  it('refuses a reference that is neither in the file nor in the database', async () => {
    const data = sample();
    data.brands[0]!.generic = 'FX-G-MISSING';
    await expect(runCatalogImport(owner, data)).rejects.toThrow(/brand FX-B-SAMPLEOL-500: unknown generic code/);
  });

  it('refuses a new generic whose composition already belongs to another code, and rolls everything back', async () => {
    const data = sample();
    data.substances.push({ code: 'FX-ROLLBACK-PROBE', innName: 'Rollback probe', synonyms: [], ndpsClass: 'NONE' });
    data.generics.push({
      ...data.generics[0]!,
      code: 'FX-G-PCM-500-TAB-NEW'
    });
    data.generics.splice(0, 1);
    data.brands = data.brands.filter((b) => b.generic !== 'FX-G-PCM-500-TAB');
    const run = runCatalogImport(owner, data);
    await expect(run).rejects.toBeInstanceOf(CatalogImportError);
    await expect(run).rejects.toThrow(
      /generic FX-G-PCM-500-TAB-NEW: composition FX-PARACETAMOL:500mg\|tablet\|IR already belongs to existing generic FX-G-PCM-500-TAB/
    );
    const probe = await owner.query(`SELECT 1 FROM catalog.substance WHERE code = 'FX-ROLLBACK-PROBE'`);
    expect(probe.rowCount).toBe(0);
  });
});

describe('catalog import: changes of legal classification', () => {
  const assignmentIds: string[] = [];

  const idOf = async (table: 'brand_product' | 'generic_product', code: string) =>
    (await owner.query<{ id: string }>(`SELECT id FROM catalog.${table} WHERE code = $1`, [code])).rows[0]!.id;
  const linkOf = async (brandCode: string) =>
    (
      await owner.query<{ code: string | null }>(
        `SELECT g.code FROM catalog.brand_product b LEFT JOIN catalog.generic_product g ON g.id = b.generic_product_id
         WHERE b.code = $1`,
        [brandCode]
      )
    ).rows[0]!.code;
  /** A schedule assignment set by the system (no proposer), as a migration would; removed after these tests. */
  const assign = async (targetType: 'BRAND' | 'GENERIC', targetId: string, state: 'APPROVED' | 'PROPOSED') => {
    const id = newId();
    assignmentIds.push(id);
    await owner.query(
      `INSERT INTO catalog.schedule_assignment (id, target_type, target_id, class, effective_from, notification_ref,
         state, decided_at)
       VALUES ($1, $2, $3, 'H', '2026-01-01', 'TEST notification', $4::regulatory.change_state,
         CASE WHEN $4::text = 'APPROVED' THEN now() END)`,
      [id, targetType, targetId, state]
    );
  };
  /** The sample with Zorbenix re-linked to an earlier generic and the thermometer linked to a generic. */
  const relinked = () => {
    const data = sample();
    data.brands[3]!.generic = 'FX-G-PCM-650-TAB';
    data.brands[4]!.generic = 'FX-G-PCM-500-TAB';
    return data;
  };
  /** The sample with the Zorbenol capsule at 1 mg instead of 750 mcg. */
  const reformulated = () => {
    const data = sample();
    data.generics[3]!.ingredients[0] = { substance: 'FX-ZORBENOL', strength: 1, unit: 'mg' };
    return data;
  };

  afterAll(async () => {
    if (assignmentIds.length > 0) {
      await owner.query('DELETE FROM catalog.schedule_assignment WHERE id = ANY($1::uuid[])', [assignmentIds]);
    }
  });

  it('refuses to re-link existing brands by default and lists them', async () => {
    const run = runCatalogImport(owner, relinked());
    await expect(run).rejects.toBeInstanceOf(CatalogImportError);
    await expect(run).rejects.toThrow(
      /brand FX-B-ZORBENIX-SR: generic link FX-G-ZORB-SR-CAP -> FX-G-PCM-650-TAB: changes legal classification; rerun with --allow-reclassify/
    );
    await expect(run).rejects.toThrow(/brand FX-B-DEMOTHERM: generic link \(none\) -> FX-G-PCM-500-TAB/);
    expect(await linkOf('FX-B-ZORBENIX-SR')).toBe('FX-G-ZORB-SR-CAP');
    expect(await linkOf('FX-B-DEMOTHERM')).toBeNull();
  });

  it('re-links them when allowed and reports every change', async () => {
    const { counts } = await runCatalogImport(owner, relinked(), { allowReclassify: true });
    expect(counts.reclassified).toEqual([
      { kind: 'BRAND_GENERIC', code: 'FX-B-ZORBENIX-SR', from: 'FX-G-ZORB-SR-CAP', to: 'FX-G-PCM-650-TAB' },
      { kind: 'BRAND_GENERIC', code: 'FX-B-DEMOTHERM', from: null, to: 'FX-G-PCM-500-TAB' }
    ]);
    expect(counts.reclassified.map(describeReclassification)).toEqual([
      'brand FX-B-ZORBENIX-SR: generic link FX-G-ZORB-SR-CAP -> FX-G-PCM-650-TAB',
      'brand FX-B-DEMOTHERM: generic link (none) -> FX-G-PCM-500-TAB'
    ]);
    expect(await linkOf('FX-B-ZORBENIX-SR')).toBe('FX-G-PCM-650-TAB');
    expect(await linkOf('FX-B-DEMOTHERM')).toBe('FX-G-PCM-500-TAB');

    const back = await runCatalogImport(owner, sample(), { allowReclassify: true });
    expect(back.counts.reclassified.map((r) => r.code)).toEqual(['FX-B-ZORBENIX-SR', 'FX-B-DEMOTHERM']);
    expect(await linkOf('FX-B-DEMOTHERM')).toBeNull();
  });

  it('refuses to change the composition of an existing generic by default, allows it with the option', async () => {
    await expect(runCatalogImport(owner, reformulated())).rejects.toThrow(
      /generic FX-G-ZORB-SR-CAP: composition FX-ZORBENOL:0\.75mg\|capsule\|SR -> FX-ZORBENOL:1mg\|capsule\|SR: changes legal classification/
    );
    const genericId = await idOf('generic_product', 'FX-G-ZORB-SR-CAP');
    const { counts } = await runCatalogImport(owner, reformulated(), { allowReclassify: true });
    expect(counts.reclassified).toEqual([
      {
        kind: 'GENERIC_COMPOSITION',
        code: 'FX-G-ZORB-SR-CAP',
        from: 'FX-ZORBENOL:0.75mg|capsule|SR',
        to: 'FX-ZORBENOL:1mg|capsule|SR'
      }
    ]);
    const row = await owner.query(
      `SELECT g.id, i.strength_value FROM catalog.generic_product g
       JOIN catalog.generic_ingredient i ON i.generic_product_id = g.id WHERE g.code = 'FX-G-ZORB-SR-CAP'`
    );
    expect(row.rows).toEqual([{ id: genericId, strength_value: '1' }]);
    await runCatalogImport(owner, sample(), { allowReclassify: true });
  });

  it('refuses, even when allowed, to touch items with approved schedule assignments', async () => {
    await assign('GENERIC', await idOf('generic_product', 'FX-G-ZORB-SR-CAP'), 'APPROVED');
    await assign('BRAND', await idOf('brand_product', 'FX-B-TESTAMOL-SYP'), 'APPROVED');

    await expect(runCatalogImport(owner, reformulated(), { allowReclassify: true })).rejects.toThrow(
      /generic FX-G-ZORB-SR-CAP: composition .*: the generic has approved schedule assignments; reclassify it through the ops maker-checker API first/
    );
    // Re-linking a brand away from a generic with approved assignments.
    await expect(runCatalogImport(owner, relinked(), { allowReclassify: true })).rejects.toThrow(
      /brand FX-B-ZORBENIX-SR: generic link .*: the brand or its old or new generic has approved schedule assignments/
    );
    // Re-linking a brand that has approved assignments of its own.
    const own = sample();
    own.brands[1]!.generic = 'FX-G-PCM-500-TAB';
    await expect(runCatalogImport(owner, own, { allowReclassify: true })).rejects.toThrow(
      /brand FX-B-TESTAMOL-SYP: .*ops maker-checker API first/
    );
    expect(await linkOf('FX-B-ZORBENIX-SR')).toBe('FX-G-ZORB-SR-CAP');
    expect(await linkOf('FX-B-TESTAMOL-SYP')).toBe('FX-G-PCM-125-SYP');
  });

  it('is not blocked by assignments that are only proposed', async () => {
    await assign('GENERIC', await idOf('generic_product', 'FX-G-PCM-650-TAB'), 'PROPOSED');
    const data = sample();
    data.brands[0]!.generic = 'FX-G-PCM-650-TAB';
    const { counts } = await runCatalogImport(owner, data, { allowReclassify: true });
    expect(counts.reclassified.map((r) => r.code)).toEqual(['FX-B-SAMPLEOL-500']);
    await runCatalogImport(owner, sample(), { allowReclassify: true });
    expect(await linkOf('FX-B-SAMPLEOL-500')).toBe('FX-G-PCM-500-TAB');
  });
});

describe('catalog import: GTINs', () => {
  it('refuses a GTIN that already belongs to a brand not in the file', async () => {
    const data = sample();
    data.brands = [{ ...data.brands[1]!, gtins: ['89000000000017'] }];
    await expect(runCatalogImport(owner, data)).rejects.toThrow(
      /brand FX-B-TESTAMOL-SYP: GTIN 89000000000017 already belongs to existing brand FX-B-SAMPLEOL-500/
    );
  });

  it('refuses a GTIN listed on two brands in the file', async () => {
    const data = sample();
    data.brands[1]!.gtins = ['89000000000017'];
    await expect(runCatalogImport(owner, data)).rejects.toThrow(
      /GTIN 89000000000017 is listed on brands FX-B-SAMPLEOL-500 and FX-B-TESTAMOL-SYP/
    );
  });

  it('lets a GTIN move between two brands of the same file', async () => {
    const data = sample();
    data.brands[0]!.gtins = [];
    data.brands[1]!.gtins = ['89000000000017'];
    const { counts } = await runCatalogImport(owner, data);
    expect(counts.brands.updated).toBe(2);
    const res = await owner.query(`SELECT gtins FROM catalog.brand_product WHERE code = 'FX-B-TESTAMOL-SYP'`);
    expect(res.rows[0]).toEqual({ gtins: ['89000000000017'] });
    expect((await runCatalogImport(owner, sample())).counts.brands.updated).toBe(2);
  });
});

describe('catalog write protection', () => {
  it('the API role can read the catalog but cannot insert into it', async () => {
    const read = await app.query(`SELECT count(*)::int AS n FROM catalog.brand_product WHERE code LIKE 'FX-%'`);
    expect(read.rows[0]).toEqual({ n: 6 });
    await expect(
      app.query(
        `INSERT INTO catalog.brand_product (id, code, brand_name, manufacturer, pack_type, units_per_pack, base_unit,
           source, updated_at)
         VALUES ($1, 'FX-B-INTRUDER', 'Intruder', 'Nobody (synthetic)', 'UNIT', 1, 'UNIT', 'TEST', now())`,
        ['019b4f6a-0000-7000-8000-000000000001']
      )
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('the API role cannot run the importer either', async () => {
    const data = sample();
    data.brands[0]!.brandName = 'Changed by the app role';
    await expect(runCatalogImport(app, data)).rejects.toMatchObject({ code: '42501' });
  });
});

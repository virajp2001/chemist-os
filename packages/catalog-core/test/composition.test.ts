import { describe, expect, it } from 'vitest';
import {
  COMPOSITION_KEY_VERSION,
  compositionKey,
  normalizeDoseForm,
  normalizeStrength,
  type CompositionInput,
  type StrengthUnit
} from '../src/index.js';

describe('normalizeStrength', () => {
  it.each<[number, StrengthUnit, string, string]>([
    [500, 'mg', '500', 'mg'],
    [0.5, 'g', '500', 'mg'],
    [0.1, 'g', '100', 'mg'],
    [1, 'g', '1000', 'mg'],
    [1.25, 'g', '1250', 'mg'],
    [0.001, 'g', '1', 'mg'],
    [500, 'mcg', '0.5', 'mg'],
    [0.1, 'mcg', '0.0001', 'mg'],
    [2.5, 'mcg', '0.0025', 'mg'],
    [1, 'ng', '0.000001', 'mg'],
    [250, 'ng', '0.00025', 'mg'],
    [125, 'mg_per_5ml', '25', 'mg_per_ml'],
    [250, 'mg_per_5ml', '50', 'mg_per_ml'],
    [1, 'mg_per_5ml', '0.2', 'mg_per_ml'],
    [0.3, 'mg_per_5ml', '0.06', 'mg_per_ml'],
    [100, 'ml', '100', 'ml'],
    [0.3, 'ml', '0.3', 'ml'],
    [40000, 'IU', '40000', 'IU'],
    [1e21, 'IU', '1000000000000000000000', 'IU'],
    [0.1, 'percent', '0.1', 'percent'],
    [2, 'percent', '2', 'percent'],
    [10, 'mg_per_ml', '10', 'mg_per_ml'],
    [0.7, 'mg', '0.7', 'mg'],
    [0.3, 'g', '300', 'mg'],
    [1.1, 'g', '1100', 'mg'],
    [0.000001, 'mg', '0.000001', 'mg'],
    [1e-7, 'g', '0.0001', 'mg']
  ])('%s %s → %s %s', (value, unit, expected, expectedUnit) => {
    expect(normalizeStrength(value, unit)).toEqual({ value: expected, unit: expectedUnit });
  });

  it('never emits float noise, exponents or trailing zeros', () => {
    const units: StrengthUnit[] = ['mg', 'g', 'mcg', 'ml', 'mg_per_5ml'];
    for (const unit of units) {
      for (let i = 1; i <= 200; i++) {
        const { value } = normalizeStrength(i / 10, unit);
        expect(value).toMatch(/^(0|[1-9]\d*)(\.\d*[1-9])?$/);
        expect(value.split('.')[1]?.length ?? 0).toBeLessThanOrEqual(6);
      }
    }
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])('rejects %s', (value) => {
    expect(() => normalizeStrength(value, 'mg')).toThrow(RangeError);
  });

  it('rejects a non-number', () => {
    expect(() => normalizeStrength('5' as unknown as number, 'mg')).toThrow(RangeError);
  });

  it('rejects more than 6 decimal places after conversion', () => {
    // A float-noise input (0.1 + 0.2) is not silently rounded into a different strength.
    expect(() => normalizeStrength(0.1 + 0.2, 'mg')).toThrow(RangeError);
    expect(() => normalizeStrength(0.0000001, 'mg')).toThrow(RangeError);
    expect(() => normalizeStrength(0.5, 'ng')).toThrow(RangeError);
    expect(() => normalizeStrength(0.1234567, 'ml')).toThrow(RangeError);
    expect(() => normalizeStrength(0.000001, 'mg_per_5ml')).toThrow(RangeError);
    expect(normalizeStrength(0.000005, 'mg_per_5ml')).toEqual({ value: '0.000001', unit: 'mg_per_ml' });
  });

  it('rejects an unknown unit', () => {
    expect(() => normalizeStrength(1, 'kg' as StrengthUnit)).toThrow(TypeError);
    expect(() => normalizeStrength(1, 'toString' as StrengthUnit)).toThrow(TypeError);
  });
});

describe('normalizeDoseForm', () => {
  it.each([
    ['Tab', 'tablet'],
    ['TAB.', 'tablet'],
    [' tablets ', 'tablet'],
    ['tablet', 'tablet'],
    ['Cap', 'capsule'],
    ['Capsules', 'capsule'],
    ['SYP', 'syrup'],
    ['inj', 'injection'],
    ['Susp.', 'suspension'],
    ['oint', 'ointment'],
    ['soln', 'solution'],
    ['Oral   Suspension', 'oral suspension'],
    ['Film\tCoated  Tablet', 'film coated tablet'],
    ['Eye Drops', 'eye drops'],
    ['Gel', 'gel']
  ])('%j → %j', (input, expected) => {
    expect(normalizeDoseForm(input)).toBe(expected);
  });

  it.each(['', '   ', '.', 'tab|let', 'a+b', 'x:y', 'x'.repeat(61)])('rejects %j', (input) => {
    expect(() => normalizeDoseForm(input)).toThrow(TypeError);
  });

  it('does not treat object prototype keys as synonyms', () => {
    expect(normalizeDoseForm('constructor')).toBe('constructor');
    expect(normalizeDoseForm('toString')).toBe('tostring');
  });

  it('rejects a non-string', () => {
    expect(() => normalizeDoseForm(5 as unknown as string)).toThrow(TypeError);
  });
});

describe('compositionKey', () => {
  it('is version 1', () => {
    expect(COMPOSITION_KEY_VERSION).toBe(1);
  });

  // Golden strings: these are stored in a UNIQUE column and must never change for version 1.
  it.each<[string, CompositionInput, string]>([
    [
      'paracetamol 500 mg tablet',
      {
        ingredients: [{ substanceCode: 'PARACETAMOL', strength: 500, unit: 'mg' }],
        doseForm: 'tablet',
        releaseType: 'IR'
      },
      'PARACETAMOL:500mg|tablet|IR'
    ],
    [
      'amoxicillin + clavulanic acid, written out of order',
      {
        ingredients: [
          { substanceCode: 'CLAVULANIC_ACID', strength: 125, unit: 'mg' },
          { substanceCode: 'AMOXICILLIN', strength: 250, unit: 'mg' }
        ],
        doseForm: 'Tab',
        releaseType: 'IR'
      },
      'AMOXICILLIN:250mg+CLAVULANIC_ACID:125mg|tablet|IR'
    ],
    [
      'paracetamol syrup per 5 ml',
      {
        ingredients: [{ substanceCode: 'PARACETAMOL', strength: 125, unit: 'mg_per_5ml' }],
        doseForm: 'Syp',
        releaseType: 'IR'
      },
      'PARACETAMOL:25mg_per_ml|syrup|IR'
    ],
    [
      'levothyroxine 25 mcg',
      {
        ingredients: [{ substanceCode: 'LEVOTHYROXINE', strength: 25, unit: 'mcg' }],
        doseForm: 'tablet',
        releaseType: 'IR'
      },
      'LEVOTHYROXINE:0.025mg|tablet|IR'
    ],
    [
      'metformin 1 g SR',
      { ingredients: [{ substanceCode: 'METFORMIN', strength: 1, unit: 'g' }], doseForm: 'tablets', releaseType: 'SR' },
      'METFORMIN:1000mg|tablet|SR'
    ],
    [
      'vitamin D3 60000 IU capsule',
      {
        ingredients: [{ substanceCode: 'CHOLECALCIFEROL', strength: 60000, unit: 'IU' }],
        doseForm: 'Cap',
        releaseType: 'IR'
      },
      'CHOLECALCIFEROL:60000IU|capsule|IR'
    ],
    [
      'clotrimazole 1% cream',
      {
        ingredients: [{ substanceCode: 'CLOTRIMAZOLE', strength: 1, unit: 'percent' }],
        doseForm: 'Cream',
        releaseType: 'IR'
      },
      'CLOTRIMAZOLE:1percent|cream|IR'
    ],
    [
      'codes with digits, dots and dashes sort by code units',
      {
        ingredients: [
          { substanceCode: 'B_12', strength: 500, unit: 'mcg' },
          { substanceCode: 'B-6', strength: 10, unit: 'mg' },
          { substanceCode: 'B.1', strength: 10, unit: 'mg' },
          { substanceCode: 'A1', strength: 1, unit: 'mg' }
        ],
        doseForm: 'tablet',
        releaseType: 'MR'
      },
      'A1:1mg+B-6:10mg+B.1:10mg+B_12:0.5mg|tablet|MR'
    ]
  ])('%s', (_name, input, golden) => {
    expect(compositionKey(input)).toBe(golden);
  });

  const para = (
    strength: number,
    unit: StrengthUnit,
    doseForm = 'tablet',
    releaseType: CompositionInput['releaseType'] = 'IR'
  ) => compositionKey({ ingredients: [{ substanceCode: 'PARACETAMOL', strength, unit }], doseForm, releaseType });

  it('0.5 g and 500 mg give the same key', () => {
    expect(para(0.5, 'g')).toBe(para(500, 'mg'));
    expect(para(500000, 'mcg')).toBe(para(500, 'mg'));
  });

  it("'Tab' and 'tablet' give the same key", () => {
    expect(para(500, 'mg', 'Tab')).toBe(para(500, 'mg', 'tablet'));
  });

  it('ingredient order does not matter', () => {
    const a = compositionKey({
      ingredients: [
        { substanceCode: 'X1', strength: 1, unit: 'mg' },
        { substanceCode: 'X2', strength: 2, unit: 'mg' }
      ],
      doseForm: 'tablet',
      releaseType: 'IR'
    });
    const b = compositionKey({
      ingredients: [
        { substanceCode: 'X2', strength: 2, unit: 'mg' },
        { substanceCode: 'X1', strength: 1, unit: 'mg' }
      ],
      doseForm: 'tablet',
      releaseType: 'IR'
    });
    expect(a).toBe(b);
  });

  it('different release type, dose form or strength give different keys', () => {
    const keys = new Set([
      para(500, 'mg'),
      para(500, 'mg', 'tablet', 'SR'),
      para(500, 'mg', 'tablet', 'ER'),
      para(500, 'mg', 'capsule'),
      para(650, 'mg'),
      para(500, 'ml')
    ]);
    expect(keys.size).toBe(6);
  });

  it('does not mutate the input', () => {
    const ingredients = [
      { substanceCode: 'Z', strength: 1, unit: 'mg' as const },
      { substanceCode: 'A', strength: 1, unit: 'mg' as const }
    ];
    compositionKey({ ingredients, doseForm: 'tablet', releaseType: 'IR' });
    expect(ingredients.map((i) => i.substanceCode)).toEqual(['Z', 'A']);
  });

  it.each<[string, CompositionInput, ErrorConstructor]>([
    ['no ingredients', { ingredients: [], doseForm: 'tablet', releaseType: 'IR' }, TypeError],
    [
      'too many ingredients',
      {
        ingredients: Array.from({ length: 13 }, (_, i) => ({
          substanceCode: `S${i}`,
          strength: 1,
          unit: 'mg' as const
        })),
        doseForm: 'tablet',
        releaseType: 'IR'
      },
      TypeError
    ],
    [
      'duplicate substance',
      {
        ingredients: [
          { substanceCode: 'PARACETAMOL', strength: 500, unit: 'mg' },
          { substanceCode: 'PARACETAMOL', strength: 0.5, unit: 'g' }
        ],
        doseForm: 'tablet',
        releaseType: 'IR'
      },
      TypeError
    ],
    [
      'lower-case code',
      {
        ingredients: [{ substanceCode: 'paracetamol', strength: 1, unit: 'mg' }],
        doseForm: 'tablet',
        releaseType: 'IR'
      },
      TypeError
    ],
    [
      'code with spaces',
      { ingredients: [{ substanceCode: ' PARA', strength: 1, unit: 'mg' }], doseForm: 'tablet', releaseType: 'IR' },
      TypeError
    ],
    [
      'code too long',
      {
        ingredients: [{ substanceCode: 'A'.repeat(41), strength: 1, unit: 'mg' }],
        doseForm: 'tablet',
        releaseType: 'IR'
      },
      TypeError
    ],
    [
      'unknown release type',
      {
        ingredients: [{ substanceCode: 'A', strength: 1, unit: 'mg' }],
        doseForm: 'tablet',
        releaseType: 'XR' as CompositionInput['releaseType']
      },
      TypeError
    ],
    [
      'bad dose form',
      { ingredients: [{ substanceCode: 'A', strength: 1, unit: 'mg' }], doseForm: ' ', releaseType: 'IR' },
      TypeError
    ],
    [
      'bad strength',
      { ingredients: [{ substanceCode: 'A', strength: 0, unit: 'mg' }], doseForm: 'tablet', releaseType: 'IR' },
      RangeError
    ]
  ])('rejects %s', (_name, input, error) => {
    expect(() => compositionKey(input)).toThrow(error);
  });

  it('rejects a non-array ingredient list', () => {
    expect(() => compositionKey({ ingredients: null as unknown as [], doseForm: 'tablet', releaseType: 'IR' })).toThrow(
      TypeError
    );
  });
});

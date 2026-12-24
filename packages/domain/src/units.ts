/**
 * Stock is counted in integer BASE units (tablet, capsule, ml, piece).
 * A pack (strip, bottle, box) holds `unitsPerPack` base units.
 * Selling 1 strip of 10 and 3 loose tablets = 13 base units.
 */
export interface PackQuantity {
  packs: number;
  loose: number;
}

function assertWhole(value: number, label: string, allowZero = true): void {
  if (!Number.isSafeInteger(value) || value < 0 || (!allowZero && value === 0)) {
    throw new RangeError(`${label} must be a ${allowZero ? 'non-negative' : 'positive'} whole number, got ${value}`);
  }
}

export function toBaseUnits({ packs, loose }: PackQuantity, unitsPerPack: number): number {
  assertWhole(unitsPerPack, 'unitsPerPack', false);
  assertWhole(packs, 'packs');
  assertWhole(loose, 'loose');
  return packs * unitsPerPack + loose;
}

/** Inverse of toBaseUnits: 13 base units with 10 per pack -> 1 pack + 3 loose. */
export function splitBaseUnits(baseUnits: number, unitsPerPack: number): PackQuantity {
  assertWhole(unitsPerPack, 'unitsPerPack', false);
  assertWhole(baseUnits, 'baseUnits');
  return { packs: Math.trunc(baseUnits / unitsPerPack), loose: baseUnits % unitsPerPack };
}

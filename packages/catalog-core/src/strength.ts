import type { strengthUnitSchema } from '@chemist/contracts';

/** Units a strength may be written in (from the shared contract). */
export type StrengthUnit = (typeof strengthUnitSchema)['options'][number];

/** Canonical units after normalisation: mass becomes mg, per-5 ml becomes per ml. */
export type CanonicalStrengthUnit = 'mg' | 'ml' | 'IU' | 'percent' | 'mg_per_ml';

/** A normalised strength. `value` is an exact decimal string: no exponent, no trailing zeros, at most 6 decimals. */
export interface NormalizedStrength {
  value: string;
  unit: CanonicalStrengthUnit;
}

/** Most decimal places a canonical strength may carry (1 ng = 0.000001 mg). */
export const MAX_STRENGTH_DECIMALS = 6;

/** Exact decimal: `mantissa × 10^-scale`. */
interface Decimal {
  mantissa: bigint;
  scale: number;
}

/**
 * How each input unit converts to its canonical unit, as exact operations on a decimal:
 * multiply the mantissa, then shift the decimal point left by `shift` places.
 */
const CONVERSIONS: Record<StrengthUnit, { unit: CanonicalStrengthUnit; multiply: bigint; shift: number }> = {
  mg: { unit: 'mg', multiply: 1n, shift: 0 },
  g: { unit: 'mg', multiply: 1000n, shift: 0 },
  mcg: { unit: 'mg', multiply: 1n, shift: 3 },
  ng: { unit: 'mg', multiply: 1n, shift: 6 },
  ml: { unit: 'ml', multiply: 1n, shift: 0 },
  IU: { unit: 'IU', multiply: 1n, shift: 0 },
  percent: { unit: 'percent', multiply: 1n, shift: 0 },
  mg_per_ml: { unit: 'mg_per_ml', multiply: 1n, shift: 0 },
  // ÷ 5 is exactly × 2 ÷ 10.
  mg_per_5ml: { unit: 'mg_per_ml', multiply: 2n, shift: 1 }
};

const NUMBER_TEXT = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/;

/** Reads the shortest round-trip decimal text of a JS number (what a person typed), never its binary expansion. */
function toDecimal(value: number): Decimal {
  const match = NUMBER_TEXT.exec(String(value));
  if (match === null) throw new RangeError('strength must be a positive finite number');
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  const exponent = Number(match[3] ?? '0');
  return { mantissa: BigInt(whole + fraction), scale: fraction.length - exponent };
}

/** Removes trailing zeros; a negative scale is folded into the mantissa so the result has scale >= 0. */
function normalise(d: Decimal): Decimal {
  let { mantissa, scale } = d;
  if (scale < 0) {
    mantissa *= 10n ** BigInt(-scale);
    scale = 0;
  }
  while (scale > 0 && mantissa % 10n === 0n) {
    mantissa /= 10n;
    scale -= 1;
  }
  return { mantissa, scale };
}

function format(d: Decimal): string {
  const digits = d.mantissa.toString();
  if (d.scale === 0) return digits;
  const padded = digits.padStart(d.scale + 1, '0');
  return `${padded.slice(0, padded.length - d.scale)}.${padded.slice(padded.length - d.scale)}`;
}

/**
 * Converts a strength to its canonical unit with exact decimal arithmetic (no float noise):
 * g → mg ×1000, mcg → mg ÷1000, ng → mg ÷1e6, mg_per_5ml → mg_per_ml ÷5; ml, IU, percent, mg, mg_per_ml unchanged.
 *
 * @throws RangeError for a non-finite or non-positive value, or more than 6 decimal places after conversion.
 * @throws TypeError for an unknown unit.
 */
export function normalizeStrength(value: number, unit: StrengthUnit): NormalizedStrength {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new RangeError('strength must be a positive finite number');
  }
  const conversion = Object.hasOwn(CONVERSIONS, unit) ? CONVERSIONS[unit] : undefined;
  if (conversion === undefined) throw new TypeError(`unknown strength unit: ${String(unit)}`);
  const input = toDecimal(value);
  const converted = normalise({
    mantissa: input.mantissa * conversion.multiply,
    scale: input.scale + conversion.shift
  });
  if (converted.scale > MAX_STRENGTH_DECIMALS) {
    throw new RangeError(`strength has more than ${MAX_STRENGTH_DECIMALS} decimal places after conversion`);
  }
  return { value: format(converted), unit: conversion.unit };
}

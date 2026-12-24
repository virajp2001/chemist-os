import { z } from 'zod';

/**
 * Control characters (C0 except tab/newline/carriage return, plus DEL). PostgreSQL cannot store NUL in text,
 * and none of these belong in names, addresses or ids, so free text refuses them at the edge.
 */
// eslint-disable-next-line no-control-regex
export const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export const hasControlChars = (value: string): boolean => CONTROL_CHARS.test(value);

/** Trimmed, non-empty free text with a length cap and no control characters. */
export const plainText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((v) => !hasControlChars(v), 'must not contain control characters');

/**
 * Classifying database errors by SQLSTATE. Prisma (with the pg driver adapter) nests the PostgreSQL code
 * somewhere under the thrown error, so these helpers search the error graph for it.
 */

/** Every `code`-like string found in an error and its causes (bounded walk). */
function errorCodes(err: unknown): string[] {
  const codes: string[] = [];
  const seen = new Set<unknown>();
  const queue: [unknown, number][] = [[err, 0]];
  while (queue.length > 0) {
    const [node, depth] = queue.shift()!;
    if (node === null || typeof node !== 'object' || seen.has(node) || depth > 5) continue;
    seen.add(node);
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string' && /^(code|originalCode|sqlState)$/.test(key)) codes.push(value);
      else if (typeof value === 'object') queue.push([value, depth + 1]);
    }
    if ('cause' in node) queue.push([(node as { cause: unknown }).cause, depth + 1]);
  }
  return codes;
}

/** True if the error carries this SQLSTATE (e.g. 23P01 exclusion violation, 23505 unique violation). */
export const hasSqlState = (err: unknown, sqlState: string): boolean => errorCodes(err).includes(sqlState);

/** Prisma errors that mean "this data can never be stored", as opposed to a temporary failure. */
const PERMANENT_PRISMA_CODES = new Set([
  'P2000',
  'P2002',
  'P2003',
  'P2004',
  'P2005',
  'P2006',
  'P2007',
  'P2011',
  'P2012',
  'P2019',
  'P2020',
  'P2023'
]);

/**
 * True when a database error is about the data itself (SQLSTATE class 22 data exception or 23 integrity
 * violation, or the Prisma equivalents): retrying cannot help, so the op is rejected instead of blocking the queue.
 * Everything else (connection loss, timeouts, deadlocks, bugs) stays retryable.
 */
export function isPermanentDataError(err: unknown): boolean {
  return errorCodes(err).some((code) => /^2[23][0-9A-Z]{3}$/.test(code) || PERMANENT_PRISMA_CODES.has(code));
}

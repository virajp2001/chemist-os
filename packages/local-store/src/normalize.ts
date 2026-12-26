/**
 * Search text normalisation, shared by the catalogue cache and shop items, so the stored keys and the typed query
 * are folded the same way: Unicode compatibility form, accents dropped, lower case, and everything that is not a
 * letter or a digit removed (spaces, punctuation, symbols). "Dolo-650 Tab" and "dolo650tab" give the same key.
 */
export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Split a query into normalised words ("para 650" -> ["para", "650"]), dropping empty ones. */
export function searchTokens(text: string): string[] {
  return text
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .map(normalizeSearchText)
    .filter((token) => token.length > 0);
}

/**
 * Smallest string greater than every string that starts with `prefix`, for an index range scan
 * (`key >= prefix AND key < upper`). U+10FFFF is the largest code point, so it sorts after any key character.
 */
export function prefixUpperBound(prefix: string): string {
  return `${prefix}\u{10FFFF}`;
}

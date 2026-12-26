export type LocalStoreErrorCode =
  /** Input to a helper does not match the sync command contract. */
  | 'INVALID_INPUT'
  /** The row the helper needs is not on this device. */
  | 'NOT_FOUND'
  /** The brand pack is not in the offline catalogue cache (refresh it first). */
  | 'NOT_IN_CATALOG'
  /** The database was written by a newer app version; this app cannot use it. */
  | 'SCHEMA_TOO_NEW'
  /** A catalogue page broke the contract. */
  | 'CATALOG_INVALID_PAGE'
  /** The catalogue kept changing while it was being downloaded. */
  | 'CATALOG_UNSTABLE';

export class LocalStoreError extends Error {
  override readonly name = 'LocalStoreError';
  constructor(
    readonly code: LocalStoreErrorCode,
    message: string
  ) {
    super(message);
  }
}

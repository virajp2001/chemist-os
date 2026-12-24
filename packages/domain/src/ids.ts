import { uuidv7 } from 'uuidv7';

/**
 * New entity ID: UUIDv7 (time-ordered, so B-tree indexes stay compact).
 * Generated on the device or server, never by the database, so rows can be created offline.
 */
export function newId(): string {
  return uuidv7();
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

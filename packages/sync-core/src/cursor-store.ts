/**
 * Where the device keeps the opaque pull cursor, one per shop.
 * A cursor must only be written after the changes it covers have been applied (see the engine).
 */
export interface CursorStore {
  get(shopId: string): Promise<string | undefined>;
  set(shopId: string, cursor: string): Promise<void>;
  /** Forget the cursor, so the next pull starts from the beginning (server said INVALID_CURSOR). */
  clear(shopId: string): Promise<void>;
}

/** In-memory store for tests and the web build. Not durable. */
export class MemoryCursorStore implements CursorStore {
  readonly #cursors = new Map<string, string>();

  async get(shopId: string): Promise<string | undefined> {
    return this.#cursors.get(shopId);
  }

  async set(shopId: string, cursor: string): Promise<void> {
    this.#cursors.set(shopId, cursor);
  }

  async clear(shopId: string): Promise<void> {
    this.#cursors.delete(shopId);
  }
}

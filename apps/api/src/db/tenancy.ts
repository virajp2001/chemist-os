import { isUuid } from '@chemist/domain';
import { type Db, type Tx } from './client.js';

export interface WithShopOptions {
  /** Abort the transaction if it runs longer than this. */
  timeoutMs?: number;
}

/**
 * Run `fn` in a transaction scoped to one shop. Every query on a shop-owned table inside it is
 * filtered by Postgres Row Level Security to `shopId`, and writes for any other shop are rejected.
 *
 * The setting is transaction-local (`set_config(..., true)`), so it can never leak to another
 * request that later reuses the same pooled connection. Outside withShop, tenant tables return no rows.
 */
export async function withShop<T>(
  db: Db,
  shopId: string,
  fn: (tx: Tx) => Promise<T>,
  options: WithShopOptions = {}
): Promise<T> {
  if (!isUuid(shopId)) {
    throw new TypeError('withShop: shopId must be a UUID');
  }
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.shop_id', ${shopId}, true)`;
      return fn(tx);
    },
    { timeout: options.timeoutMs ?? 10_000 }
  );
}

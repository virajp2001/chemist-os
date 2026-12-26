import { isUuid } from '@chemist/domain';
import { type Db, type Tx } from './client.js';
import { forbidden } from '../shared/errors.js';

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

/**
 * Run `fn` in a transaction that knows who is logged in but is NOT scoped to a shop.
 * RLS then allows only reading the person's own active memberships and those shops
 * (policy member_self_read). Every write to shop data still needs withShop.
 */
export async function withPerson<T>(
  db: Db,
  personId: string,
  fn: (tx: Tx) => Promise<T>,
  options: WithShopOptions = {}
): Promise<T> {
  if (!isUuid(personId)) {
    throw new TypeError('withPerson: personId must be a UUID');
  }
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.person_id', ${personId}, true)`;
      return fn(tx);
    },
    { timeout: options.timeoutMs ?? 10_000 }
  );
}

/**
 * Run `fn` as an ops person acting on one shop's data: both the tenant context (writes, the shop's audit chain and
 * change feed) and the ops person (decision guards and ops policies, which re-check the role grant in the database).
 * Only for /ops routes, after the role has been checked and the target row was located through the ops queue.
 */
export async function withOpsInShop<T>(
  db: Db,
  shopId: string,
  opsPersonId: string,
  fn: (tx: Tx) => Promise<T>,
  options: WithShopOptions = {}
): Promise<T> {
  if (!isUuid(shopId)) throw new TypeError('withOpsInShop: shopId must be a UUID');
  if (!isUuid(opsPersonId)) throw new TypeError('withOpsInShop: opsPersonId must be a UUID');
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.shop_id', ${shopId}, true), set_config('app.ops_person_id', ${opsPersonId}, true)`;
      // Tenant context plus an ops identity is powerful: refuse it outright unless the person holds an active ops
      // role right now (checked in the same transaction, so a revoked grant stops the work).
      const [check] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT platform.is_ops() AS ok`;
      if (!check?.ok) throw forbidden('This needs an active ops role');
      return fn(tx);
    },
    { timeout: options.timeoutMs ?? 10_000 }
  );
}

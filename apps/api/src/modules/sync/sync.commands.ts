import { type z } from 'zod';
import { type SyncCommandType, updateShopBodySchema } from '@chemist/contracts';
import { type Tx } from '../../db/client.js';
import { type ShopAccess } from '../identity/auth.guard.js';
import { type Permission } from '../identity/permissions.js';
import { type ShopService } from '../shop/shop.service.js';

export interface CommandContext {
  access: ShopAccess;
  personId: string;
  deviceId: string;
  opId: string;
}

/**
 * One offline command. `apply` runs inside the same shop transaction that records the op, so the
 * effect and the idempotency record commit together or not at all. Throw AppError to reject the op.
 */
export interface CommandHandler<S extends z.ZodType = z.ZodType> {
  permission: Permission;
  schema: S;
  apply(tx: Tx, ctx: CommandContext, payload: z.infer<S>): Promise<Record<string, unknown>>;
}

const define = <S extends z.ZodType>(h: CommandHandler<S>): CommandHandler => h as unknown as CommandHandler;

/** Every command type in the contract must have a handler here (checked by the type below). */
export function createCommandRegistry(deps: { shops: ShopService }): Record<SyncCommandType, CommandHandler> {
  return {
    'shop.updateProfile': define({
      permission: 'shop.manage',
      schema: updateShopBodySchema,
      async apply(tx, ctx, payload) {
        await deps.shops.updateInTx(tx, ctx.access, ctx.personId, payload);
        return { shopId: ctx.access.shopId };
      }
    })
  };
}

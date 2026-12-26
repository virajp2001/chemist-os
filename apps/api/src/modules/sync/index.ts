import { type FastifyInstance } from 'fastify';
import { type Db } from '../../db/client.js';
import { type AuthGuards } from '../identity/auth.guard.js';
import { type InventoryService } from '../inventory/inventory.service.js';
import { type ShopService } from '../shop/shop.service.js';
import { createCommandRegistry } from './sync.commands.js';
import { syncRoutes } from './sync.routes.js';
import { createSyncService } from './sync.service.js';

export interface SyncModuleDeps {
  db: Db;
  guards: AuthGuards;
  shops: ShopService;
  inventory: InventoryService;
}

/** Offline sync: idempotent command push and the change-feed pull (ADR-007). */
export async function registerSync(app: FastifyInstance, deps: SyncModuleDeps): Promise<void> {
  const sync = createSyncService({
    db: deps.db,
    commands: createCommandRegistry({ shops: deps.shops, inventory: deps.inventory }),
    log: app.log
  });
  await app.register(syncRoutes, { sync, guards: deps.guards });
}

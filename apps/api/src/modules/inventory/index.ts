import { type FastifyInstance } from 'fastify';
import { type Db } from '../../db/client.js';
import { type CatalogService } from '../catalog/catalog.service.js';
import { type AuthGuards } from '../identity/auth.guard.js';
import { type OpsRole } from '../ops/verification.service.js';
import { curationRoutes } from './curation.routes.js';
import { createCurationService } from './curation.service.js';
import { createInventoryService } from './inventory.service.js';

export interface InventoryModuleDeps {
  db: Db;
  catalog: CatalogService;
  guards: AuthGuards;
}

/** Shop items (written through sync commands) and the catalogue team's curation queue for local items (R1-S1). */
export async function registerInventory(app: FastifyInstance, deps: InventoryModuleDeps) {
  const inventory = createInventoryService();
  const rolesOf = async (personId: string): Promise<OpsRole[]> =>
    (await deps.db.opsRoleGrant.findMany({ where: { personId, revokedAt: null }, select: { role: true } })).map(
      (g) => g.role
    );
  const curation = createCurationService({ db: deps.db, catalog: deps.catalog, rolesOf });
  await app.register(curationRoutes, { curation, guards: deps.guards });
  return { inventory };
}

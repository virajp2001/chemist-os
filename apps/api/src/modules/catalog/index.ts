import { type FastifyInstance } from 'fastify';
import { type Db } from '../../db/client.js';
import { type Cache } from '../../infra/redis.js';
import { type AuthGuards } from '../identity/auth.guard.js';
import { type OpsRole } from '../ops/verification.service.js';
import { catalogRoutes } from './catalog.routes.js';
import { createCatalogService } from './catalog.service.js';
import { createRegulatoryService } from './regulatory.service.js';

export interface CatalogModuleDeps {
  db: Db;
  redis: Cache;
  guards: AuthGuards;
}

/** Medicine catalog (read), the regulatory snapshot, and ops maker-checker for legal data (ADR-015, ADR-016). */
export async function registerCatalog(app: FastifyInstance, deps: CatalogModuleDeps) {
  const catalog = createCatalogService({ db: deps.db, redis: deps.redis, log: app.log });
  const rolesOf = async (personId: string): Promise<OpsRole[]> =>
    (await deps.db.opsRoleGrant.findMany({ where: { personId, revokedAt: null }, select: { role: true } })).map(
      (g) => g.role
    );
  const regulatory = createRegulatoryService({ db: deps.db, catalog, rolesOf });
  await app.register(catalogRoutes, { catalog, regulatory, guards: deps.guards });
  return { catalog };
}

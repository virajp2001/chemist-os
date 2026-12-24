import { type FastifyInstance } from 'fastify';
import { type Db } from '../../db/client.js';
import { type Cache } from '../../infra/redis.js';
import { type PiiCrypto } from '../../shared/pii-crypto.js';
import { type AuthGuards } from '../identity/auth.guard.js';
import { createVerificationService } from '../ops/verification.service.js';
import { shopRoutes } from './shop.routes.js';
import { createShopService } from './shop.service.js';

export interface ShopModuleDeps {
  db: Db;
  redis: Cache;
  crypto: PiiCrypto;
  guards: AuthGuards;
}

/** Shop onboarding, reference data and the ops verification queue. */
export async function registerShop(app: FastifyInstance, deps: ShopModuleDeps) {
  const shops = createShopService({ ...deps, log: app.log });
  const verification = createVerificationService({ db: deps.db, shops, guards: deps.guards });
  await app.register(shopRoutes, { shops, verification, guards: deps.guards });
  return { shops };
}

import { type FastifyInstance } from 'fastify';
import { type Config } from '../../config.js';
import { type Db } from '../../db/client.js';
import { type Cache } from '../../infra/redis.js';
import { createPiiCrypto } from '../../shared/pii-crypto.js';
import { createAuthGuards } from './auth.guard.js';
import { identityRoutes } from './identity.routes.js';
import { createOtpService } from './otp.service.js';
import { type OtpSender } from './otp.sender.js';
import { createSessionService } from './session.service.js';
import { createStaffService } from './staff.service.js';
import { createTokenService } from './tokens.js';

export interface IdentityDeps {
  db: Db;
  redis: Cache;
  otpSender: OtpSender;
}

/** Wire the identity module: OTP login, sessions, /me, staff and PINs. Returns the guards for other modules. */
export async function registerIdentity(app: FastifyInstance, config: Config, deps: IdentityDeps) {
  // Declared once at the root so every module sees the same request shape.
  app.decorateRequest('auth', null);
  app.decorateRequest('shopAccess', null);

  const crypto = createPiiCrypto({ blindIndexKey: config.PHONE_HASH_KEY, encryptionKey: config.PII_ENCRYPTION_KEY });
  const tokens = createTokenService(config.AUTH_TOKEN_SECRET);
  const sessions = createSessionService({ db: deps.db, redis: deps.redis, crypto, tokens, log: app.log });
  const guards = createAuthGuards({ db: deps.db, redis: deps.redis, tokens, sessions, log: app.log });
  const otp = createOtpService({
    redis: deps.redis,
    crypto,
    sender: deps.otpSender,
    secret: config.PHONE_HASH_KEY,
    echoCodes: config.OTP_DEV_ECHO
  });
  const staff = createStaffService({ db: deps.db, redis: deps.redis, crypto, guards, log: app.log });

  await app.register(identityRoutes, {
    otp,
    sessions,
    staff,
    guards,
    otpIpLimitPerHour: config.OTP_IP_LIMIT_PER_HOUR,
    otpVerifyIpLimitPer15Min: config.OTP_VERIFY_IP_LIMIT_PER_15_MIN
  });
  return { guards, tokens, sessions, crypto };
}

export { DevOtpSender, type OtpSender } from './otp.sender.js';

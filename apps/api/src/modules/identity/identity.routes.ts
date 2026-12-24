import { type FastifyInstance } from 'fastify';
import {
  addStaffBodySchema,
  otpRequestBodySchema,
  otpVerifyBodySchema,
  pinBodySchema,
  refreshBodySchema,
  updateMeBodySchema,
  updateStaffBodySchema
} from '@chemist/contracts';
import { isUuid } from '@chemist/domain';
import { notFound } from '../../shared/errors.js';
import { validate } from '../../shared/validation.js';
import { authOf, shopAccessOf, type AuthGuards } from './auth.guard.js';
import { type OtpService } from './otp.service.js';
import { type SessionService } from './session.service.js';
import { type StaffService } from './staff.service.js';

export interface IdentityRoutesOptions {
  otp: OtpService;
  sessions: SessionService;
  staff: StaffService;
  guards: AuthGuards;
  otpIpLimitPerHour: number;
  otpVerifyIpLimitPer15Min: number;
}

export async function identityRoutes(app: FastifyInstance, opts: IdentityRoutesOptions): Promise<void> {
  const { otp, sessions, staff, guards } = opts;
  const authenticated = { preHandler: [guards.authenticate] };

  // ── Login ──
  app.post(
    '/auth/otp/request',
    { config: { rateLimit: { max: opts.otpIpLimitPerHour, timeWindow: '1 hour' } } },
    async (req) => {
      const body = validate(otpRequestBodySchema, req.body);
      return otp.request(body.phone);
    }
  );

  app.post(
    '/auth/otp/verify',
    { config: { rateLimit: { max: opts.otpVerifyIpLimitPer15Min, timeWindow: '15 minutes' } } },
    async (req) => {
      const body = validate(otpVerifyBodySchema, req.body);
      const phone = await otp.verify(body.phone, body.code);
      return sessions.login(phone, {
        deviceId: body.deviceId,
        deviceName: body.deviceName,
        userAgent: req.headers['user-agent']
      });
    }
  );

  app.post('/auth/refresh', async (req) => {
    const body = validate(refreshBodySchema, req.body);
    return sessions.refresh(body.refreshToken, body.deviceId);
  });

  app.post('/auth/logout', authenticated, async (req, reply) => {
    await sessions.logout(authOf(req).sessionId);
    return reply.code(204).send();
  });

  app.post('/auth/logout-all', authenticated, async (req, reply) => {
    await sessions.logoutAll(authOf(req).personId);
    return reply.code(204).send();
  });

  // ── Me ──
  app.get('/me', authenticated, async (req) => staff.me(authOf(req).personId));

  app.patch('/me', authenticated, async (req) => {
    const body = validate(updateMeBodySchema, req.body);
    const { personId } = authOf(req);
    await staff.updateMe(personId, body);
    return staff.me(personId);
  });

  // ── Staff (owner) ──
  const manageStaff = { preHandler: [guards.authenticate, guards.requireShop('staff.manage')] };

  app.get('/shops/:shopId/staff', manageStaff, async (req) => staff.list(shopAccessOf(req)));

  app.post('/shops/:shopId/staff', manageStaff, async (req, reply) => {
    const body = validate(addStaffBodySchema, req.body);
    const member = await staff.add(shopAccessOf(req), authOf(req).personId, body);
    return reply.code(201).send(member);
  });

  app.patch('/shops/:shopId/staff/:membershipId', manageStaff, async (req) => {
    const { membershipId } = req.params as { membershipId: string };
    if (!isUuid(membershipId)) throw notFound('Staff member not found');
    const body = validate(updateStaffBodySchema, req.body);
    return staff.update(shopAccessOf(req), authOf(req).personId, membershipId, body);
  });

  // ── Own PIN in a shop (any member) ──
  const member = { preHandler: [guards.authenticate, guards.requireShop()] };

  app.put('/shops/:shopId/me/pin', member, async (req, reply) => {
    const { pin } = validate(pinBodySchema, req.body);
    await staff.setPin(shopAccessOf(req), authOf(req).personId, pin);
    return reply.code(204).send();
  });

  app.post(
    '/shops/:shopId/me/pin/verify',
    { ...member, config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } },
    async (req) => {
      const { pin } = validate(pinBodySchema, req.body);
      await staff.verifyPin(shopAccessOf(req), pin);
      return { verified: true };
    }
  );
}

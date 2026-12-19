import type { FastifyInstance } from 'fastify';
import { validate } from '@/shared/validation';
import { unauthorized } from '@/shared/errors';
import { loginSchema } from './auth.schema';
import * as authService from './auth.service';

export async function authRoutes(app: FastifyInstance) {
  app.post('/login', async (req) => {
    const input = validate(loginSchema, req.body);
    return authService.login(input);
  });

  app.get('/me', async (req) => {
    const userId = req.authUser?.sub;
    if (!userId) throw unauthorized();
    return authService.getCurrentUser(userId);
  });
}

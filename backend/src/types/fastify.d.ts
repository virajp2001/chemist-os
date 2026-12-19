import 'fastify';
import type { JwtAuthPayload } from '@/shared/jwt';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: JwtAuthPayload;
  }
}

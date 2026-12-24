import { type FastifyInstance } from 'fastify';
import { type LivenessResponse, type ReadinessResponse } from '@chemist/contracts';

/** A named dependency check. It must resolve when the dependency is usable and reject otherwise. */
export type ReadinessCheck = () => Promise<unknown>;

export interface HealthOptions {
  version: string;
  checks: Record<string, ReadinessCheck>;
  /** A check that takes longer than this counts as down. */
  timeoutMs?: number;
}

const withTimeout = (check: ReadinessCheck, ms: number) =>
  Promise.race([
    check(),
    new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms).unref())
  ]);

export async function healthRoutes(app: FastifyInstance, opts: HealthOptions): Promise<void> {
  const timeoutMs = opts.timeoutMs ?? 2_000;

  // Liveness: the process is up. Never touches dependencies.
  app.get('/', { config: { rateLimit: false } }, async (): Promise<LivenessResponse> => ({
    status: 'ok',
    version: opts.version,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  }));

  // Readiness: every dependency is reachable. Load balancers stop routing traffic on 503.
  app.get('/ready', { config: { rateLimit: false } }, async (req, reply) => {
    const names = Object.keys(opts.checks);
    const results = await Promise.allSettled(names.map((n) => withTimeout(opts.checks[n]!, timeoutMs)));
    const checks: ReadinessResponse['checks'] = {};
    results.forEach((r, i) => {
      const name = names[i]!;
      checks[name] = r.status === 'fulfilled' ? 'up' : 'down';
      if (r.status === 'rejected') req.log.warn({ check: name, err: r.reason }, 'readiness check failed');
    });
    const ready = Object.values(checks).every((s) => s === 'up');
    const response: ReadinessResponse = { status: ready ? 'ready' : 'unavailable', checks };
    return reply.code(ready ? 200 : 503).send(response);
  });
}

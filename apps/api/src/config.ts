import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((v) => v === 'true' || v === '1');

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'DATABASE_URL must be a postgres:// URL' }),
  /** Comma-separated browser origins allowed by CORS. Empty = no cross-origin browser access. */
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean)
    ),
  /** Requests per minute per client IP, across all routes. */
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  /** Set true behind a load balancer so client IPs come from X-Forwarded-For. */
  TRUST_PROXY: booleanString,
  APP_VERSION: z.string().default('dev')
});

export type Config = z.infer<typeof configSchema>;

/**
 * Validate configuration once at startup. Fails fast with every problem listed,
 * instead of crashing later on the first request that needs a missing value.
 */
export function parseConfig(source: Record<string, string | undefined>): Config {
  const result = configSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  - ${i.path.join('.') || 'config'}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${issues}`);
  }
  if (result.data.NODE_ENV === 'production' && result.data.CORS_ORIGINS.includes('*')) {
    throw new Error('Invalid configuration:\n  - CORS_ORIGINS: "*" is not allowed in production');
  }
  return result.data;
}
